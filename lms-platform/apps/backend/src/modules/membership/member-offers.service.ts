import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditLogService } from "../audit-log/audit-log.service";

@Injectable()
export class MemberOffersService {
  constructor(private prisma: PrismaService, private auditLog: AuditLogService) {}

  // Member-facing — never returns an offer that's inactive, not yet
  // started, or expired, regardless of what's stored, so a stale "active"
  // flag an admin forgot to flip can never surface a dead offer as live.
  async listForMember(planId: string) {
    const now = new Date();
    const offers = await this.prisma.memberOffer.findMany({
      where: { is_active: true, OR: [{ starts_at: null }, { starts_at: { lte: now } }] },
      orderBy: { created_at: "desc" },
    });
    return offers.filter((o) => (!o.expires_at || o.expires_at > now) && (o.eligible_plan_ids.length === 0 || o.eligible_plan_ids.includes(planId)));
  }

  async adminList() {
    return this.prisma.memberOffer.findMany({ orderBy: { created_at: "desc" } });
  }

  async create(dto: {
    title: string; description?: string; partner_name: string; partner_logo_url?: string;
    discount_type?: "percentage" | "fixed"; discount_value?: number; promo_code?: string; destination_url: string;
    starts_at?: string; expires_at?: string; eligible_plan_ids?: string[]; is_active?: boolean; terms?: string;
  }, actorId: string) {
    if (!dto.title?.trim()) throw new BadRequestException("Title is required");
    if (!dto.partner_name?.trim()) throw new BadRequestException("Partner name is required");
    if (!dto.destination_url?.trim()) throw new BadRequestException("Destination URL is required");
    const offer = await this.prisma.memberOffer.create({
      data: {
        ...dto,
        starts_at: dto.starts_at ? new Date(dto.starts_at) : undefined,
        expires_at: dto.expires_at ? new Date(dto.expires_at) : undefined,
        eligible_plan_ids: dto.eligible_plan_ids ?? [],
      },
    });
    await this.auditLog.log({ userId: actorId, action: "member_offer.created", entityType: "MemberOffer", entityId: offer.id, newValue: { title: offer.title } });
    return offer;
  }

  async update(id: string, dto: Partial<{
    title: string; description: string | null; partner_name: string; partner_logo_url: string | null;
    discount_type: string | null; discount_value: number | null; promo_code: string | null; destination_url: string;
    starts_at: string | null; expires_at: string | null; eligible_plan_ids: string[]; is_active: boolean; terms: string | null;
  }>, actorId: string) {
    const existing = await this.prisma.memberOffer.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Offer not found");
    const { starts_at, expires_at, ...rest } = dto;
    const offer = await this.prisma.memberOffer.update({
      where: { id },
      data: { ...rest, ...(starts_at !== undefined ? { starts_at: starts_at ? new Date(starts_at) : null } : {}), ...(expires_at !== undefined ? { expires_at: expires_at ? new Date(expires_at) : null } : {}) },
    });
    await this.auditLog.log({ userId: actorId, action: "member_offer.updated", entityType: "MemberOffer", entityId: id });
    return offer;
  }

  async delete(id: string, actorId: string) {
    await this.prisma.memberOffer.delete({ where: { id } });
    await this.auditLog.log({ userId: actorId, action: "member_offer.deleted", entityType: "MemberOffer", entityId: id });
    return { success: true };
  }
}
