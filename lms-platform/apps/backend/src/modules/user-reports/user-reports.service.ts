import { Injectable } from "@nestjs/common";
import { randomBytes } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { UsersService } from "../users/users.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { UploadsService } from "../uploads/uploads.service";
import { renderUserReportPdf } from "./user-report-pdf";

export const ALL_REPORT_SECTIONS = [
  "personal", "applications", "courses", "behaviour", "certificates",
  "payments", "membership", "communications", "admin_history", "summary",
];

@Injectable()
export class UserReportsService {
  constructor(
    private prisma: PrismaService,
    private users: UsersService,
    private auditLog: AuditLogService,
    private uploads: UploadsService,
  ) {}

  // Generates the PDF and streams it back in the same request (the natural
  // "click, get a file" flow) while still recording who generated it and
  // when, satisfying the audit requirement without a two-step
  // generate-then-fetch dance. sections defaults to the full report.
  async generate(subjectUserId: string, actorUserId: string, sections?: string[]) {
    const studentDetail = await this.users.adminGetStudentDetail(subjectUserId);
    const actor = await this.prisma.user.findUnique({ where: { id: actorUserId }, include: { profile: true } });
    const actorName = actor?.profile ? `${actor.profile.first_name ?? ""} ${actor.profile.last_name ?? ""}`.trim() || actor.email : (actor?.email ?? "Unknown admin");

    const { items: auditEntries } = await this.auditLog.adminList({ userId: subjectUserId, limit: "100" });

    const referenceId = `PAII-RPT-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
    const resolvedSections = sections?.length ? sections.filter((s) => ALL_REPORT_SECTIONS.includes(s)) : ALL_REPORT_SECTIONS;

    const pdfBuffer = await renderUserReportPdf({
      sections: resolvedSections,
      referenceId,
      generatedByName: actorName,
      generatedAt: new Date(),
      user: studentDetail,
      auditEntries,
    });

    const fullName = studentDetail.profile ? `${studentDetail.profile.first_name ?? ""}-${studentDetail.profile.last_name ?? ""}`.replace(/^-|-$/g, "") || studentDetail.email : studentDetail.email;
    const filename = `paii-user-report-${fullName}-${new Date().toISOString().split("T")[0]}.pdf`.replace(/[^a-zA-Z0-9.\-]/g, "_");

    // Best-effort — this is a storage copy for later re-download, not the
    // primary deliverable (the buffer below is streamed directly to the
    // requesting admin either way), so a storage-layer issue must not turn
    // a successful report generation into a failed request.
    const fileUrl = await this.uploads
      .uploadBufferServerSide(pdfBuffer, filename, "application/pdf", "admin-user-reports")
      .catch(() => null);
    const exportRow = await this.prisma.userReportExport.create({
      data: {
        subject_user_id: subjectUserId, generated_by: actorUserId,
        sections: resolvedSections, file_url: fileUrl,
      },
    });

    return { buffer: pdfBuffer, filename, exportId: exportRow.id, referenceId };
  }

  async listExports(subjectUserId: string) {
    return this.prisma.userReportExport.findMany({
      where: { subject_user_id: subjectUserId },
      include: { generated_by_user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
      orderBy: { generated_at: "desc" },
    });
  }
}
