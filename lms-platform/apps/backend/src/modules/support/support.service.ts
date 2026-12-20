import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";

@Injectable()
export class SupportService {
  constructor(private prisma: PrismaService, private mail: MailService) {}

  // Fed by both the anonymous marketing-site contact form (userId
  // undefined) and the logged-in student Help & Support page (userId from
  // the JWT via @OptionalAuth) — same ticket row either way, just with or
  // without an account attached. The email notification is best-effort and
  // must never block ticket creation, which is the actual record of truth.
  async createTicket(dto: { name: string; email: string; subject: string; message: string }, userId?: string) {
    const ticket = await this.prisma.supportTicket.create({
      data: { user_id: userId ?? null, name: dto.name, email: dto.email, subject: dto.subject, message: dto.message },
    });
    await this.mail.sendSupportRequest(dto).catch(() => {});
    return ticket;
  }

  async adminList(query: { status?: string; userId?: string; page?: string; limit?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Number(query.limit) || 30);
    const where = {
      ...(query.status ? { status: query.status as any } : {}),
      ...(query.userId ? { user_id: query.userId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        include: {
          user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
          resolved_by_user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
        },
        orderBy: { created_at: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.supportTicket.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async listForUser(userId: string) {
    return this.prisma.supportTicket.findMany({
      where: { user_id: userId },
      orderBy: { created_at: "desc" },
    });
  }

  async adminUpdateStatus(id: string, status: "open" | "resolved", resolvedByUserId: string) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException("Support ticket not found");
    if (status !== "open" && status !== "resolved") throw new BadRequestException("Invalid status");
    return this.prisma.supportTicket.update({
      where: { id },
      data: status === "resolved"
        ? { status, resolved_at: new Date(), resolved_by: resolvedByUserId }
        : { status, resolved_at: null, resolved_by: null },
    });
  }
}
