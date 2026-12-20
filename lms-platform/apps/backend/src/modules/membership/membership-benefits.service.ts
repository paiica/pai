import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditLogService } from "../audit-log/audit-log.service";

@Injectable()
export class MembershipBenefitsService {
  constructor(private prisma: PrismaService, private auditLog: AuditLogService) {}

  async list() {
    return this.prisma.membershipBenefit.findMany({ orderBy: { sort_order: "asc" } });
  }

  async create(dto: { title: string; description?: string; icon?: string; category?: string; is_active?: boolean }, actorId: string) {
    if (!dto.title?.trim()) throw new BadRequestException("Benefit title is required");
    const maxSort = await this.prisma.membershipBenefit.aggregate({ _max: { sort_order: true } });
    const benefit = await this.prisma.membershipBenefit.create({
      data: {
        title: dto.title.trim(),
        description: dto.description,
        icon: dto.icon,
        category: dto.category,
        is_active: dto.is_active ?? true,
        sort_order: (maxSort._max.sort_order ?? -1) + 1,
      },
    });
    await this.auditLog.log({ userId: actorId, action: "membership_benefit.created", entityType: "MembershipBenefit", entityId: benefit.id, newValue: { title: benefit.title } });
    return benefit;
  }

  async update(id: string, dto: Partial<{ title: string; description: string | null; icon: string | null; category: string | null; is_active: boolean }>, actorId: string) {
    const existing = await this.prisma.membershipBenefit.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Benefit not found");
    const benefit = await this.prisma.membershipBenefit.update({ where: { id }, data: dto });
    await this.auditLog.log({ userId: actorId, action: "membership_benefit.updated", entityType: "MembershipBenefit", entityId: id });
    return benefit;
  }

  async delete(id: string, actorId: string) {
    await this.prisma.membershipBenefit.delete({ where: { id } });
    await this.auditLog.log({ userId: actorId, action: "membership_benefit.deleted", entityType: "MembershipBenefit", entityId: id });
    return { success: true };
  }

  // Full reorder — admin drags/reorders the whole list client-side, sends
  // back the complete ordered id array.
  async reorder(orderedIds: string[], actorId: string) {
    await this.prisma.$transaction(
      orderedIds.map((id, i) => this.prisma.membershipBenefit.update({ where: { id }, data: { sort_order: i } })),
    );
    await this.auditLog.log({ userId: actorId, action: "membership_benefit.reordered", entityType: "MembershipBenefit", entityId: "bulk" });
    return { success: true };
  }

  async assignToPlan(planId: string, benefitIds: string[], actorId: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    await this.prisma.$transaction([
      this.prisma.membershipPlanBenefit.deleteMany({ where: { plan_id: planId } }),
      this.prisma.membershipPlanBenefit.createMany({ data: benefitIds.map((benefit_id) => ({ plan_id: planId, benefit_id })) }),
    ]);
    await this.auditLog.log({ userId: actorId, action: "membership_plan.benefits_assigned", entityType: "MembershipPlan", entityId: planId, newValue: { benefit_ids: benefitIds } });
    return this.prisma.membershipPlanBenefit.findMany({ where: { plan_id: planId }, include: { benefit: true } });
  }
}
