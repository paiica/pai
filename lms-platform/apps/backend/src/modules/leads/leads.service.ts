import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CaptureLeadDto } from "./dto/capture-lead.dto";
import { toCsv } from "../../common/utils/csv";

type LeadFilters = { q?: string; source?: string; unreadOnly?: boolean };

function buildWhere({ q, source, unreadOnly }: LeadFilters): Prisma.LeadWhereInput {
  return {
    ...(q ? { email: { contains: q, mode: "insensitive" as const } } : {}),
    ...(source ? { source } : {}),
    ...(unreadOnly ? { is_read: false } : {}),
  };
}

@Injectable()
export class LeadsService {
  constructor(private prisma: PrismaService) {}

  // A plain create, not an upsert — a second submission from the same email
  // (e.g. someone filling both the Employers and Corporate inquiry forms, or
  // just the lead-magnet popup twice) is a second genuine signal, not a
  // duplicate to collapse. Upserting-by-email used to silently overwrite and
  // destroy an earlier submission's message/organization.
  capture(dto: CaptureLeadDto) {
    const email = dto.email.trim().toLowerCase();
    return this.prisma.lead.create({
      data: {
        email,
        name: dto.name ?? "",
        interest: dto.interest ?? "",
        source: dto.source ?? "",
        page_url: dto.page_url ?? "",
        organization: dto.organization ?? "",
        message: dto.message ?? "",
      },
    });
  }

  async adminList(page: number, limit: number, filters: LeadFilters) {
    const where = buildWhere(filters);
    const [data, total, unreadCount] = await Promise.all([
      this.prisma.lead.findMany({ where, orderBy: { created_at: "desc" }, skip: (page - 1) * limit, take: limit }),
      this.prisma.lead.count({ where }),
      this.prisma.lead.count({ where: { ...where, is_read: false } }),
    ]);
    return { data, total, totalPages: Math.max(1, Math.ceil(total / limit)), unreadCount };
  }

  adminDelete(id: string) {
    return this.prisma.lead.delete({ where: { id } });
  }

  markRead(id: string, isRead: boolean) {
    return this.prisma.lead.update({ where: { id }, data: { is_read: isRead } });
  }

  async markAllRead(filters: LeadFilters) {
    const { count } = await this.prisma.lead.updateMany({
      where: { ...buildWhere(filters), is_read: false },
      data: { is_read: true },
    });
    return { count };
  }

  async exportCsv(filters: LeadFilters) {
    const leads = await this.prisma.lead.findMany({ where: buildWhere(filters), orderBy: { created_at: "desc" } });
    const headers = ["Name", "Organization", "Email", "Interest", "Source", "Message", "Page URL", "Read", "Captured"];
    const rows = leads.map((l) => [
      l.name, l.organization, l.email, l.interest, l.source, l.message, l.page_url,
      l.is_read ? "Yes" : "No",
      l.created_at.toISOString(),
    ]);
    return toCsv(headers, rows);
  }
}
