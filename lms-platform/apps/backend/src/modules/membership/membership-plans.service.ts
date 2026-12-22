import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditLogService } from "../audit-log/audit-log.service";

@Injectable()
export class MembershipPlansService {
  constructor(private prisma: PrismaService, private auditLog: AuditLogService) {}

  // Public — marketing site + student "Become a Member" page. Only
  // active + public plans, each plan's full benefit/free-course/discount
  // shape so neither consumer needs a second round-trip.
  async publicList() {
    return this.prisma.membershipPlan.findMany({
      where: { status: "active", visibility: "public" },
      include: {
        benefits: { include: { benefit: true } },
        free_courses: { include: { course: { select: { id: true, title: true, slug: true } } } },
        free_certifications: { include: { certification: { select: { id: true, title: true, acronym: true, slug: true } } } },
        discount_rules: true,
      },
      orderBy: { sort_order: "asc" },
    });
  }

  async adminList() {
    return this.prisma.membershipPlan.findMany({
      include: {
        benefits: { include: { benefit: true } },
        free_courses: true,
        free_certifications: true,
        discount_rules: true,
        _count: { select: { memberships: true } },
      },
      orderBy: { sort_order: "asc" },
    });
  }

  async adminGetOne(id: string) {
    const plan = await this.prisma.membershipPlan.findUnique({
      where: { id },
      include: {
        benefits: { include: { benefit: true } },
        free_courses: { include: { course: { select: { id: true, title: true, slug: true } } } },
        free_certifications: { include: { certification: { select: { id: true, title: true, acronym: true } } } },
        discount_rules: { include: { course: { select: { id: true, title: true } }, certification: { select: { id: true, title: true, acronym: true } } } },
      },
    });
    if (!plan) throw new NotFoundException("Membership plan not found");
    return plan;
  }

  private async generateSlug(name: string): Promise<string> {
    const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "plan";
    for (let i = 0; ; i++) {
      const candidate = i === 0 ? base : `${base}-${i}`;
      const existing = await this.prisma.membershipPlan.findUnique({ where: { slug: candidate } });
      if (!existing) return candidate;
    }
  }

  async adminCreate(dto: {
    name: string; description?: string; price: number; currency?: string;
    billing_frequency: "monthly" | "annual" | "lifetime" | "one_time" | "custom";
    duration_days?: number; promotional_price?: number; is_recommended?: boolean;
    visibility?: "public" | "hidden"; status?: "active" | "inactive"; terms_and_conditions?: string;
  }, actorId: string) {
    if (!dto.name?.trim()) throw new BadRequestException("Plan name is required");
    if (dto.price == null || dto.price < 0) throw new BadRequestException("A valid price is required");
    const slug = await this.generateSlug(dto.name);
    const plan = await this.prisma.membershipPlan.create({
      data: {
        name: dto.name.trim(),
        slug,
        description: dto.description,
        price: dto.price,
        currency: dto.currency ?? "USD",
        billing_frequency: dto.billing_frequency,
        duration_days: dto.billing_frequency === "custom" ? dto.duration_days : null,
        promotional_price: dto.promotional_price,
        is_recommended: dto.is_recommended ?? false,
        visibility: dto.visibility ?? "public",
        status: dto.status ?? "active",
        terms_and_conditions: dto.terms_and_conditions,
      },
    });
    await this.auditLog.log({ userId: actorId, action: "membership_plan.created", entityType: "MembershipPlan", entityId: plan.id, newValue: { name: plan.name, price: plan.price.toString() } });
    return plan;
  }

  async adminUpdate(id: string, dto: Partial<{
    name: string; description: string | null; price: number; currency: string;
    billing_frequency: "monthly" | "annual" | "lifetime" | "one_time" | "custom";
    duration_days: number | null; promotional_price: number | null; is_recommended: boolean;
    visibility: "public" | "hidden"; status: "active" | "inactive"; terms_and_conditions: string | null;
    sort_order: number;
  }>, actorId: string) {
    const existing = await this.prisma.membershipPlan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Membership plan not found");
    const plan = await this.prisma.membershipPlan.update({ where: { id }, data: dto as any });
    await this.auditLog.log({ userId: actorId, action: "membership_plan.updated", entityType: "MembershipPlan", entityId: id, oldValue: { price: existing.price.toString(), status: existing.status }, newValue: { price: plan.price.toString(), status: plan.status } });
    return plan;
  }

  async adminDuplicate(id: string, actorId: string) {
    const source = await this.adminGetOne(id);
    const slug = await this.generateSlug(`${source.name} copy`);
    const duplicate = await this.prisma.membershipPlan.create({
      data: {
        name: `${source.name} (Copy)`,
        slug,
        description: source.description,
        price: source.price,
        currency: source.currency,
        billing_frequency: source.billing_frequency,
        duration_days: source.duration_days,
        promotional_price: source.promotional_price,
        is_recommended: false,
        visibility: "hidden",
        status: "inactive",
        terms_and_conditions: source.terms_and_conditions,
        benefits: { create: source.benefits.map((b) => ({ benefit_id: b.benefit_id, limitation_text: b.limitation_text })) },
        free_courses: { create: source.free_courses.map((fc) => ({ course_id: fc.course_id, category: fc.category })) },
        free_certifications: { create: source.free_certifications.map((fc) => ({ certification_id: fc.certification_id })) },
        discount_rules: { create: source.discount_rules.map((d) => ({ scope: d.scope, course_id: d.course_id, certification_id: d.certification_id, category: d.category, discount_type: d.discount_type, discount_value: d.discount_value, applies_to: d.applies_to })) },
      },
    });
    await this.auditLog.log({ userId: actorId, action: "membership_plan.duplicated", entityType: "MembershipPlan", entityId: duplicate.id, oldValue: { source_plan_id: id } });
    return duplicate;
  }

  async adminDelete(id: string, actorId: string) {
    const count = await this.prisma.userMembership.count({ where: { plan_id: id } });
    if (count > 0) throw new BadRequestException(`Cannot delete — ${count} membership(s) reference this plan. Deactivate it instead.`);
    await this.prisma.membershipPlan.delete({ where: { id } });
    await this.auditLog.log({ userId: actorId, action: "membership_plan.deleted", entityType: "MembershipPlan", entityId: id });
    return { success: true };
  }

  // ── Free courses ──────────────────────────────────────────────────────────

  async setFreeCourses(planId: string, courseIds: string[], actorId: string) {
    await this.prisma.$transaction([
      this.prisma.membershipFreeCourse.deleteMany({ where: { plan_id: planId, course_id: { not: null } } }),
      this.prisma.membershipFreeCourse.createMany({ data: courseIds.map((course_id) => ({ plan_id: planId, course_id })) }),
    ]);
    await this.auditLog.log({ userId: actorId, action: "membership_plan.free_courses_updated", entityType: "MembershipPlan", entityId: planId, newValue: { course_ids: courseIds } });
    return this.adminGetOne(planId);
  }

  // ── Free certifications ─────────────────────────────────────────────────
  // Distinct from a discount rule: these certifications cost $0 outright for
  // a member, same as a free course. The student still has to meet the
  // certification's own academic/assessment requirements — membership only
  // waives the fee, matching the discount-rule comment above it.

  async setFreeCertifications(planId: string, certificationIds: string[], actorId: string) {
    await this.prisma.$transaction([
      this.prisma.membershipFreeCertification.deleteMany({ where: { plan_id: planId } }),
      this.prisma.membershipFreeCertification.createMany({ data: certificationIds.map((certification_id) => ({ plan_id: planId, certification_id })) }),
    ]);
    await this.auditLog.log({ userId: actorId, action: "membership_plan.free_certifications_updated", entityType: "MembershipPlan", entityId: planId, newValue: { certification_ids: certificationIds } });
    return this.adminGetOne(planId);
  }

  // ── Discount rules ───────────────────────────────────────────────────────

  async setDiscountRules(planId: string, rules: {
    scope: "all_courses" | "all_certifications" | "specific_course" | "specific_certification" | "category";
    course_id?: string; certification_id?: string; category?: string;
    discount_type: "percentage" | "fixed"; discount_value: number;
    applies_to?: "purchase" | "renewal" | "both";
  }[], actorId: string) {
    await this.prisma.$transaction([
      this.prisma.membershipDiscountRule.deleteMany({ where: { plan_id: planId } }),
      this.prisma.membershipDiscountRule.createMany({ data: rules.map((r) => ({ plan_id: planId, ...r })) }),
    ]);
    await this.auditLog.log({ userId: actorId, action: "membership_plan.discount_rules_updated", entityType: "MembershipPlan", entityId: planId, newValue: { rule_count: rules.length } });
    return this.adminGetOne(planId);
  }
}
