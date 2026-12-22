import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { AuditLogService } from "../audit-log/audit-log.service";

@Injectable()
export class DataSubjectRequestsService {
  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private auditLog: AuditLogService,
  ) {}

  // Public submission — anyone can file a rights request without an
  // account, consistent with Data Classification & Privacy Rights Policy §5.
  // Notifies PAII's support inbox immediately so a request is never only
  // sitting unseen in the admin panel until someone happens to check.
  async create(dto: { requester_email: string; requester_name?: string; request_type: string; details?: string }) {
    const created = await this.prisma.dataSubjectRequest.create({
      data: {
        requester_email: dto.requester_email.toLowerCase().trim(),
        requester_name: dto.requester_name?.trim() ?? "",
        request_type: dto.request_type,
        details: dto.details?.trim() ?? "",
      },
    });
    await this.mail.sendSupportRequest({
      name: dto.requester_name?.trim() || dto.requester_email,
      email: dto.requester_email,
      subject: `Privacy request — ${dto.request_type}`,
      message: dto.details?.trim() || "(No additional details provided.)",
    }).catch(() => {});
    return created;
  }

  getAll(status?: string) {
    return this.prisma.dataSubjectRequest.findMany({
      where: status ? { status } : undefined,
      orderBy: { created_at: "desc" },
    });
  }

  async update(id: string, resolvedByUserId: string, dto: { status?: string; internal_notes?: string }) {
    const before = await this.prisma.dataSubjectRequest.findUnique({ where: { id } });
    const isResolving = dto.status === "completed" || dto.status === "rejected";
    const updated = await this.prisma.dataSubjectRequest.update({
      where: { id },
      data: {
        ...dto,
        ...(isResolving ? { resolved_by_user_id: resolvedByUserId, resolved_at: new Date() } : {}),
      },
    });
    await this.auditLog.log({
      userId: resolvedByUserId,
      action: "data_subject_request.updated",
      entityType: "DataSubjectRequest",
      entityId: id,
      oldValue: { status: before?.status },
      newValue: { status: updated.status },
    });
    return updated;
  }
}
