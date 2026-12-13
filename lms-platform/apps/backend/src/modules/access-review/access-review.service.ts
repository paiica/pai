import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AccessReviewService {
  constructor(private prisma: PrismaService) {}

  // Everything a quarterly reviewer needs in one call: PAII staff with
  // elevated roles (and their admin tabs/last login), plus every
  // institution's current owner/admin roster — see Access Control Policy
  // §3a for the procedure this view supports.
  async getOverview() {
    const staff = await this.prisma.user.findMany({
      where: { role: { in: ["admin", "super_admin"] } },
      select: { id: true, email: true, role: true, is_active: true, last_login_at: true, created_at: true },
      orderBy: { created_at: "asc" },
    });

    const staffIds = staff.map((s) => s.id);
    const permissions = staffIds.length
      ? await this.prisma.$queryRawUnsafe<{ user_id: string; tabs: string[] }[]>(
          `SELECT user_id, tabs FROM lms.admin_permissions WHERE user_id = ANY($1)`,
          staffIds,
        )
      : [];
    const tabsByUserId = new Map(permissions.map((p) => [p.user_id, p.tabs]));

    const institutions = await this.prisma.institution.findMany({
      select: {
        id: true,
        name: true,
        status: true,
        memberships: {
          where: { role: { in: ["owner", "admin"] } },
          select: { id: true, role: true, status: true, created_at: true, user: { select: { email: true } } },
        },
      },
      orderBy: { name: "asc" },
    });

    return {
      staff: staff.map((s) => ({ ...s, admin_tabs: s.role === "super_admin" ? "all" : tabsByUserId.get(s.id) ?? [] })),
      institutions: institutions.map((i) => ({ id: i.id, name: i.name, status: i.status, owners_admins: i.memberships })),
    };
  }

  getHistory() {
    return this.prisma.accessReviewLog.findMany({ orderBy: { created_at: "desc" }, take: 50 });
  }

  async logReview(reviewedByUserId: string, notes: string) {
    return this.prisma.accessReviewLog.create({ data: { reviewed_by_user_id: reviewedByUserId, notes } });
  }
}
