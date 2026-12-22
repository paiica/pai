import { Injectable, Inject, forwardRef, NotFoundException, BadRequestException, ConflictException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { MailService } from "../mail/mail.service";
import { InstitutionsService } from "../institutions/institutions.service";
import { toCsv } from "../../common/utils/csv";
import type { MembershipCredentialData } from "./membership-credential-pdf";

@Injectable()
export class MembershipsService {
  constructor(
    private prisma: PrismaService,
    private auditLog: AuditLogService,
    private mail: MailService,
    @Inject(forwardRef(() => InstitutionsService)) private institutions: InstitutionsService,
  ) {}

  // Same convention as Certificate.certificate_number — no collision-retry
  // loop, matching that exact existing precedent (negligible collision risk
  // at this scale: 36^6 combinations).
  private generateMembershipNumber(): string {
    return `PAII-MEM-${new Date().getFullYear()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  }

  private computeExpiresAt(plan: { billing_frequency: string; duration_days: number | null }, from: Date): Date | null {
    const d = new Date(from);
    switch (plan.billing_frequency) {
      case "monthly": d.setMonth(d.getMonth() + 1); return d;
      case "annual": d.setFullYear(d.getFullYear() + 1); return d;
      case "lifetime": return null;
      case "one_time": return null;
      case "custom": {
        if (!plan.duration_days) return null;
        d.setDate(d.getDate() + plan.duration_days);
        return d;
      }
      default: return null;
    }
  }

  // The single source of truth for "is this membership currently usable" —
  // every entitlement check (free courses, discounts, Member Resources
  // access) goes through this, never through the stored `status` column
  // alone, since that column is only refreshed by the daily cron and must
  // never be the thing a real-time purchase decision silently trusts if it
  // happens to be stale for a few hours.
  private isEffectivelyActive(m: { status: string; expires_at: Date | null }): boolean {
    if (m.status !== "active") return false;
    if (m.expires_at && m.expires_at <= new Date()) return false;
    return true;
  }

  async getMyMembership(userId: string) {
    const membership = await this.prisma.userMembership.findFirst({
      where: { user_id: userId, status: { in: ["active", "pending"] } },
      include: { plan: { include: { benefits: { include: { benefit: true } }, free_courses: true, free_certifications: true, discount_rules: true } } },
      orderBy: { created_at: "desc" },
    });
    if (!membership) return null;
    return { ...membership, is_effectively_active: this.isEffectivelyActive(membership) };
  }

  // ── Entitlement helpers — called from payments.service.ts checkout flows ──

  async getActiveMembershipForUser(userId: string) {
    const membership = await this.prisma.userMembership.findFirst({
      where: { user_id: userId, status: "active" },
      include: { plan: { include: { free_courses: true, free_certifications: true, discount_rules: true } } },
    });
    if (!membership || !this.isEffectivelyActive(membership)) return null;
    return membership;
  }

  async getFreeCourseEligibility(userId: string, courseId: string, courseCategory?: string | null): Promise<{ eligible: boolean; membershipId?: string }> {
    const membership = await this.getActiveMembershipForUser(userId);
    if (!membership) return { eligible: false };
    const matches = membership.plan.free_courses.some(
      (fc) => fc.course_id === courseId || (fc.category && courseCategory && fc.category === courseCategory),
    );
    return matches ? { eligible: true, membershipId: membership.id } : { eligible: false };
  }

  async getFreeCertificationEligibility(userId: string, certificationId: string): Promise<{ eligible: boolean; membershipId?: string }> {
    const membership = await this.getActiveMembershipForUser(userId);
    if (!membership) return { eligible: false };
    const matches = membership.plan.free_certifications.some((fc) => fc.certification_id === certificationId);
    return matches ? { eligible: true, membershipId: membership.id } : { eligible: false };
  }

  async getDiscountForCourse(userId: string, courseId: string, courseCategory?: string | null): Promise<{ discount_type: string; discount_value: number } | null> {
    const membership = await this.getActiveMembershipForUser(userId);
    if (!membership) return null;
    const rule = membership.plan.discount_rules.find((r) =>
      r.scope === "all_courses" ||
      (r.scope === "specific_course" && r.course_id === courseId) ||
      (r.scope === "category" && r.category && courseCategory && r.category === courseCategory),
    );
    return rule ? { discount_type: rule.discount_type, discount_value: Number(rule.discount_value) } : null;
  }

  async getDiscountForCertification(
    userId: string,
    certificationId: string,
    context: "purchase" | "renewal" = "purchase",
  ): Promise<{ discount_type: string; discount_value: number } | null> {
    const membership = await this.getActiveMembershipForUser(userId);
    if (!membership) return null;
    const rule = membership.plan.discount_rules.find((r) =>
      (r.scope === "all_certifications" || (r.scope === "specific_certification" && r.certification_id === certificationId))
      && (r.applies_to === "both" || r.applies_to === context),
    );
    return rule ? { discount_type: rule.discount_type, discount_value: Number(rule.discount_value) } : null;
  }

  // ── Public verification ─────────────────────────────────────────────────

  async verify(membershipNumber: string) {
    const membership = await this.prisma.userMembership.findUnique({
      where: { membership_number: membershipNumber },
      include: { user: { select: { profile: { select: { first_name: true, last_name: true } }, email: true } }, plan: { select: { name: true } } },
    });
    if (!membership || !membership.verification_enabled) throw new NotFoundException("Membership not found");

    const effectivelyExpired = membership.status === "active" && membership.expires_at && membership.expires_at <= new Date();
    const publicStatus = effectivelyExpired ? "expired" : membership.status;

    return {
      valid: publicStatus === "active",
      name: membership.user.profile ? `${membership.user.profile.first_name ?? ""} ${membership.user.profile.last_name ?? ""}`.trim() || membership.user.email : membership.user.email,
      membership_number: membership.membership_number,
      tier: membership.plan.name,
      issue_date: membership.started_at?.toISOString().split("T")[0] ?? null,
      expiry_date: membership.expires_at?.toISOString().split("T")[0] ?? null,
      status: publicStatus,
    };
  }

  async generateCredentialPdf(userId: string): Promise<{ buffer: Buffer; filename: string }> {
    const membership = await this.prisma.userMembership.findFirst({
      where: { user_id: userId, status: "active" },
      include: { plan: { select: { name: true } }, user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
    });
    if (!membership) throw new NotFoundException("No active membership found");

    const memberName = membership.user.profile
      ? `${membership.user.profile.first_name ?? ""} ${membership.user.profile.last_name ?? ""}`.trim() || membership.user.email
      : membership.user.email;
    const frontendUrl = process.env.MARKETING_URL || "https://www.paii.ca";

    // Lazy/dynamic import — @react-pdf/renderer ships ESM-only and breaks
    // Jest's CJS transform if pulled in via a static top-level import, the
    // same way user-report-pdf.ts's consumer never hit this (it has no
    // spec file). Deferring the import to here, inside the one method that
    // actually needs it, means nothing touches that import chain unless
    // this method is actually called.
    const { renderMembershipCredentialPdf } = await import("./membership-credential-pdf");
    const buffer = await renderMembershipCredentialPdf({
      memberName,
      membershipNumber: membership.membership_number,
      planName: membership.plan.name,
      status: membership.status,
      issueDate: membership.started_at?.toISOString().split("T")[0] ?? null,
      expiryDate: membership.expires_at?.toISOString().split("T")[0] ?? null,
      verificationUrl: `${frontendUrl}/verify-membership/${membership.membership_number}`,
    });
    return { buffer, filename: `${membership.membership_number}.pdf` };
  }

  // ── Admin: individual grant / lifecycle actions ─────────────────────────

  async adminGrantIndividual(userId: string, dto: {
    plan_id: string; complimentary?: boolean; reason?: string;
    started_at?: string; expires_at?: string;
  }, actorId: string) {
    const existing = await this.prisma.userMembership.findFirst({ where: { user_id: userId, status: "active" } });
    if (existing) throw new ConflictException("This student already has an active membership. Revoke or let it expire before granting a new one.");

    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: dto.plan_id } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    if (dto.complimentary && !dto.reason?.trim()) throw new BadRequestException("A reason is required when granting a complimentary membership");

    const startedAt = dto.started_at ? new Date(dto.started_at) : new Date();
    const expiresAt = dto.expires_at ? new Date(dto.expires_at) : this.computeExpiresAt(plan, startedAt);

    const membership = await this.prisma.userMembership.create({
      data: {
        membership_number: this.generateMembershipNumber(),
        user_id: userId,
        plan_id: dto.plan_id,
        status: "active",
        payment_status: dto.complimentary ? "complimentary" : "paid",
        assignment_source: "admin_individual",
        started_at: startedAt,
        expires_at: expiresAt,
        granted_by: actorId,
        grant_reason: dto.reason,
        amount_paid: dto.complimentary ? 0 : plan.price,
        currency: plan.currency,
      },
      include: { plan: true, user: { select: { email: true, profile: { select: { first_name: true } } } } },
    });

    await this.auditLog.log({
      userId: actorId, action: dto.complimentary ? "membership.granted_complimentary" : "membership.granted",
      entityType: "User", entityId: userId,
      newValue: { membership_id: membership.id, plan_name: plan.name, reason: dto.reason },
    });

    await this.mail.sendMembershipComplimentaryGranted({ to: membership.user.email, firstName: membership.user.profile?.first_name ?? "", planName: plan.name, membershipNumber: membership.membership_number }).catch(() => {});
    return membership;
  }

  async adminExtend(membershipId: string, newExpiresAt: string, actorId: string) {
    const membership = await this.prisma.userMembership.findUnique({ where: { id: membershipId } });
    if (!membership) throw new NotFoundException("Membership not found");
    const updated = await this.prisma.userMembership.update({ where: { id: membershipId }, data: { expires_at: new Date(newExpiresAt) } });
    await this.auditLog.log({ userId: actorId, action: "membership.extended", entityType: "User", entityId: membership.user_id, oldValue: { expires_at: membership.expires_at }, newValue: { expires_at: updated.expires_at } });
    return updated;
  }

  async adminSuspend(membershipId: string, reason: string, actorId: string) {
    if (!reason?.trim()) throw new BadRequestException("A reason is required to suspend a membership");
    const membership = await this.prisma.userMembership.findUnique({ where: { id: membershipId } });
    if (!membership) throw new NotFoundException("Membership not found");
    const updated = await this.prisma.userMembership.update({ where: { id: membershipId }, data: { status: "suspended" } });
    await this.auditLog.log({ userId: actorId, action: "membership.suspended", entityType: "User", entityId: membership.user_id, newValue: { reason } });
    return updated;
  }

  async adminReactivate(membershipId: string, actorId: string) {
    const membership = await this.prisma.userMembership.findUnique({ where: { id: membershipId } });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.status !== "suspended") throw new BadRequestException("Only a suspended membership can be reactivated");
    const updated = await this.prisma.userMembership.update({ where: { id: membershipId }, data: { status: "active" } });
    await this.auditLog.log({ userId: actorId, action: "membership.reactivated", entityType: "User", entityId: membership.user_id });
    return updated;
  }

  async adminRevoke(membershipId: string, reason: string, actorId: string) {
    if (!reason?.trim()) throw new BadRequestException("A reason is required to revoke a membership");
    const membership = await this.prisma.userMembership.findUnique({ where: { id: membershipId } });
    if (!membership) throw new NotFoundException("Membership not found");
    const updated = await this.prisma.userMembership.update({ where: { id: membershipId }, data: { status: "cancelled", expires_at: new Date() } });
    await this.auditLog.log({ userId: actorId, action: "membership.revoked", entityType: "User", entityId: membership.user_id, newValue: { reason } });
    return updated;
  }

  async adminUpgrade(membershipId: string, newPlanId: string, actorId: string) {
    const membership = await this.prisma.userMembership.findUnique({ where: { id: membershipId }, include: { plan: true, user: { select: { email: true, profile: { select: { first_name: true } } } } } });
    if (!membership) throw new NotFoundException("Membership not found");
    const newPlan = await this.prisma.membershipPlan.findUnique({ where: { id: newPlanId } });
    if (!newPlan) throw new NotFoundException("Target membership plan not found");
    const expiresAt = this.computeExpiresAt(newPlan, membership.started_at ?? new Date());
    const updated = await this.prisma.userMembership.update({
      where: { id: membershipId },
      data: { plan_id: newPlanId, expires_at: expiresAt },
    });
    await this.auditLog.log({ userId: actorId, action: "membership.upgraded", entityType: "User", entityId: membership.user_id, oldValue: { plan_name: membership.plan.name }, newValue: { plan_name: newPlan.name } });
    await this.mail.sendMembershipUpgrade({ to: membership.user.email, firstName: membership.user.profile?.first_name ?? "", oldPlanName: membership.plan.name, newPlanName: newPlan.name }).catch(() => {});
    return updated;
  }

  // ── Admin: bulk assign ───────────────────────────────────────────────────

  async adminBulkPreview(emails: string[], planId: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException("Membership plan not found");

    const normalized = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
    const results: { email: string; status: "ok" | "not_found" | "already_member" | "invalid" }[] = [];
    for (const email of normalized) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { results.push({ email, status: "invalid" }); continue; }
      const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (!user) { results.push({ email, status: "not_found" }); continue; }
      const active = await this.prisma.userMembership.findFirst({ where: { user_id: user.id, status: "active" } });
      results.push({ email, status: active ? "already_member" : "ok" });
    }
    return { plan_name: plan.name, results };
  }

  async adminBulkAssign(emails: string[], planId: string, dto: { complimentary?: boolean; reason?: string; started_at?: string; expires_at?: string; send_emails?: boolean }, actorId: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    if (dto.complimentary && !dto.reason?.trim()) throw new BadRequestException("A reason is required for a bulk complimentary assignment");

    const normalized = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
    const succeeded: string[] = [];
    const notFound: string[] = [];
    const alreadyMember: string[] = [];
    const invalid: string[] = [];
    const failed: { email: string; error: string }[] = [];

    for (const email of normalized) {
      try {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { invalid.push(email); continue; }
        const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, email: true, profile: { select: { first_name: true } } } });
        if (!user) { notFound.push(email); continue; }
        const activeExisting = await this.prisma.userMembership.findFirst({ where: { user_id: user.id, status: "active" } });
        if (activeExisting) { alreadyMember.push(email); continue; }

        const startedAt = dto.started_at ? new Date(dto.started_at) : new Date();
        const expiresAt = dto.expires_at ? new Date(dto.expires_at) : this.computeExpiresAt(plan, startedAt);
        const membership = await this.prisma.userMembership.create({
          data: {
            membership_number: this.generateMembershipNumber(),
            user_id: user.id,
            plan_id: planId,
            status: "active",
            payment_status: dto.complimentary ? "complimentary" : "paid",
            assignment_source: "admin_bulk",
            started_at: startedAt,
            expires_at: expiresAt,
            granted_by: actorId,
            grant_reason: dto.reason,
            amount_paid: dto.complimentary ? 0 : plan.price,
            currency: plan.currency,
          },
        });
        succeeded.push(email);
        if (dto.send_emails !== false) {
          await this.mail.sendMembershipComplimentaryGranted({ to: user.email, firstName: user.profile?.first_name ?? "", planName: plan.name, membershipNumber: membership.membership_number }).catch(() => {});
        }
      } catch (err: any) {
        failed.push({ email, error: err?.message ?? "Unknown error" });
      }
    }

    await this.auditLog.log({ userId: actorId, action: "membership.bulk_assigned", entityType: "MembershipPlan", entityId: planId, newValue: { succeeded: succeeded.length, not_found: notFound.length, already_member: alreadyMember.length, invalid: invalid.length, failed: failed.length } });

    return { succeeded, not_found: notFound, already_member: alreadyMember, invalid, failed };
  }

  // ── Admin: bulk assign by email domain ──────────────────────────────────
  // Same mechanics as the email-list bulk assign above, but the recipient
  // list is derived from every existing student account whose email ends in
  // the given domain, instead of a pasted/uploaded list. Optionally also
  // affiliates each matched student with an institution (a real
  // InstitutionMembership row, reusing InstitutionsService.inviteStudent's
  // "existing account" branch exactly) or an organization (a real
  // OrganizationMembership row — same "standalone affiliation, independent
  // of any course enrollment" shape as InstitutionMembership).

  private async findStudentsByDomain(domain: string) {
    const normalized = domain.trim().toLowerCase().replace(/^@/, "");
    if (!normalized || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) {
      throw new BadRequestException("Enter a valid domain, e.g. acme.com");
    }
    const users = await this.prisma.user.findMany({
      where: { role: "student", email: { endsWith: `@${normalized}`, mode: "insensitive" } },
      select: { id: true, email: true, profile: { select: { first_name: true } } },
    });
    return { domain: normalized, users };
  }

  async adminBulkPreviewByDomain(domain: string, planId: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    const { users } = await this.findStudentsByDomain(domain);

    const results: { email: string; status: "ok" | "already_member" }[] = [];
    for (const user of users) {
      const active = await this.prisma.userMembership.findFirst({ where: { user_id: user.id, status: "active" } });
      results.push({ email: user.email, status: active ? "already_member" : "ok" });
    }
    return { plan_name: plan.name, domain: domain.trim().toLowerCase().replace(/^@/, ""), results };
  }

  async adminBulkAssignByDomain(domain: string, planId: string, dto: {
    complimentary?: boolean; reason?: string; started_at?: string; expires_at?: string; send_emails?: boolean;
    institution_id?: string; organization_id?: string;
  }, actorId: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    if (dto.complimentary && !dto.reason?.trim()) throw new BadRequestException("A reason is required for a bulk complimentary assignment");
    const { users } = await this.findStudentsByDomain(domain);

    const succeeded: string[] = [];
    const alreadyMember: string[] = [];
    const failed: { email: string; error: string }[] = [];
    let affiliated = 0;

    for (const user of users) {
      try {
        const activeExisting = await this.prisma.userMembership.findFirst({ where: { user_id: user.id, status: "active" } });
        if (activeExisting) { alreadyMember.push(user.email); continue; }

        const startedAt = dto.started_at ? new Date(dto.started_at) : new Date();
        const expiresAt = dto.expires_at ? new Date(dto.expires_at) : this.computeExpiresAt(plan, startedAt);
        const membership = await this.prisma.userMembership.create({
          data: {
            membership_number: this.generateMembershipNumber(),
            user_id: user.id,
            plan_id: planId,
            status: "active",
            payment_status: dto.complimentary ? "complimentary" : "paid",
            assignment_source: "admin_bulk",
            started_at: startedAt,
            expires_at: expiresAt,
            granted_by: actorId,
            grant_reason: dto.reason,
            amount_paid: dto.complimentary ? 0 : plan.price,
            currency: plan.currency,
            // Forward-compat field for corporate/bulk-seat reporting —
            // ties this specific membership grant to the org, distinct
            // from the OrganizationMembership affiliation row below (which
            // drives the "currently affiliated" badge elsewhere).
            organization_id: dto.organization_id,
          },
        });
        succeeded.push(user.email);

        if (dto.institution_id) {
          await this.institutions.inviteStudent(dto.institution_id, actorId, { email: user.email }).catch(() => {});
          affiliated++;
        } else if (dto.organization_id) {
          await this.prisma.organizationMembership.upsert({
            where: { user_id_organization_id: { user_id: user.id, organization_id: dto.organization_id } },
            create: { user_id: user.id, organization_id: dto.organization_id },
            update: {},
          });
          affiliated++;
        }

        if (dto.send_emails !== false) {
          await this.mail.sendMembershipComplimentaryGranted({ to: user.email, firstName: user.profile?.first_name ?? "", planName: plan.name, membershipNumber: membership.membership_number }).catch(() => {});
        }
      } catch (err: any) {
        failed.push({ email: user.email, error: err?.message ?? "Unknown error" });
      }
    }

    await this.auditLog.log({
      userId: actorId, action: "membership.bulk_assigned_by_domain", entityType: "MembershipPlan", entityId: planId,
      newValue: { domain, succeeded: succeeded.length, already_member: alreadyMember.length, failed: failed.length, affiliated },
    });

    return { succeeded, already_member: alreadyMember, failed, affiliated };
  }

  // ── Admin: members list ──────────────────────────────────────────────────

  async adminListMembers(query: { q?: string; status?: string; plan_id?: string; payment_status?: string; page?: string; limit?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Number(query.limit) || 30);
    const where: any = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.plan_id ? { plan_id: query.plan_id } : {}),
      ...(query.payment_status ? { payment_status: query.payment_status } : {}),
      ...(query.q ? { user: { OR: [{ email: { contains: query.q, mode: "insensitive" } }, { profile: { first_name: { contains: query.q, mode: "insensitive" } } }, { profile: { last_name: { contains: query.q, mode: "insensitive" } } }] } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.userMembership.findMany({
        where,
        include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } }, plan: { select: { id: true, name: true } } },
        orderBy: { created_at: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.userMembership.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async adminExportMembersCsv(query: { q?: string; status?: string; plan_id?: string }) {
    const { items } = await this.adminListMembers({ ...query, limit: "10000" });
    const rows = items.map((m) => [
      m.membership_number, `${m.user.profile?.first_name ?? ""} ${m.user.profile?.last_name ?? ""}`.trim(), m.user.email,
      m.plan.name, m.started_at?.toISOString().split("T")[0] ?? "", m.expires_at?.toISOString().split("T")[0] ?? "",
      m.status, m.payment_status, m.amount_paid?.toString() ?? "0", m.currency, m.assignment_source, m.created_at.toISOString().split("T")[0],
    ]);
    return toCsv(["Membership ID", "Name", "Email", "Plan", "Start Date", "Expiry Date", "Status", "Payment Status", "Amount Paid", "Currency", "Source", "Registered"], rows);
  }

  // ── Admin: overview stats ────────────────────────────────────────────────

  async adminOverview() {
    const [total, active, expired, suspended, paid, complimentary, byPlan, revenueRows] = await Promise.all([
      this.prisma.userMembership.count(),
      this.prisma.userMembership.count({ where: { status: "active" } }),
      this.prisma.userMembership.count({ where: { status: "expired" } }),
      this.prisma.userMembership.count({ where: { status: "suspended" } }),
      this.prisma.userMembership.count({ where: { payment_status: "paid" } }),
      this.prisma.userMembership.count({ where: { payment_status: "complimentary" } }),
      this.prisma.userMembership.groupBy({ by: ["plan_id"], _count: true }),
      // Complimentary memberships are explicitly excluded from every revenue sum.
      this.prisma.userMembership.findMany({ where: { payment_status: "paid" }, select: { amount_paid: true, currency: true, created_at: true } }),
    ]);

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const yearStart = new Date(now.getFullYear(), 0, 1);
    const monthlyRevenue = revenueRows.filter((r) => r.created_at >= monthStart).reduce((s, r) => s + Number(r.amount_paid ?? 0), 0);
    const annualRevenue = revenueRows.filter((r) => r.created_at >= yearStart).reduce((s, r) => s + Number(r.amount_paid ?? 0), 0);

    const upcomingExpirations = await this.prisma.userMembership.count({
      where: { status: "active", expires_at: { gte: now, lte: new Date(now.getTime() + 30 * 86400000) } },
    });

    const plans = await this.prisma.membershipPlan.findMany({ where: { id: { in: byPlan.map((b) => b.plan_id) } }, select: { id: true, name: true } });
    const planDistribution = byPlan.map((b) => ({ plan_id: b.plan_id, plan_name: plans.find((p) => p.id === b.plan_id)?.name ?? "Unknown", count: b._count }));

    return {
      total_members: total, active_members: active, expired_memberships: expired, suspended_memberships: suspended,
      paid_memberships: paid, complimentary_memberships: complimentary,
      monthly_revenue: monthlyRevenue, annual_revenue: annualRevenue,
      upcoming_expirations: upcomingExpirations,
      plan_distribution: planDistribution,
    };
  }

  // ── Expiration lifecycle (called by the daily cron in payments.service.ts) ──

  async expireLapsedMemberships() {
    const lapsed = await this.prisma.userMembership.findMany({
      where: { status: "active", expires_at: { lte: new Date() } },
      include: { user: { select: { email: true, profile: { select: { first_name: true } } } }, plan: { select: { name: true } } },
    });
    for (const m of lapsed) {
      await this.prisma.userMembership.update({ where: { id: m.id }, data: { status: "expired" } });
      await this.mail.sendMembershipExpired({ to: m.user.email, firstName: m.user.profile?.first_name ?? "", planName: m.plan.name }).catch(() => {});
    }
    return lapsed.length;
  }

  async notifyExpiringSoon() {
    const soon = await this.prisma.userMembership.findMany({
      where: { status: "active", cancel_at_period_end: false, expires_at: { gte: new Date(), lte: new Date(Date.now() + 7 * 86400000) } },
      include: { user: { select: { email: true, profile: { select: { first_name: true } } } }, plan: { select: { name: true } } },
    });
    for (const m of soon) {
      await this.mail.sendMembershipExpirationReminder({ to: m.user.email, firstName: m.user.profile?.first_name ?? "", planName: m.plan.name, expiresAt: m.expires_at!.toISOString().split("T")[0] }).catch(() => {});
    }
    return soon.length;
  }
}
