import { Injectable, NotFoundException, BadRequestException, ConflictException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Role, InstitutionRole, InstitutionMembershipStatus, PaymentType, Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { resolveTxt } from "dns/promises";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { UsersService } from "../users/users.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { CertificatesService } from "../certificates/certificates.service";
import { SiteSettingsService } from "../site-settings/site-settings.service";
import { UploadsService, verifySniffedMimeType } from "../uploads/uploads.service";
import { toCsv } from "../../common/utils/csv";

// Internal control-flow signal for consumeSeatIfAvailable's transaction —
// never escapes the method, just distinguishes "no seats left" from a real
// failure so the transaction can roll back cleanly either way.
class SeatUnavailableError extends Error {}

@Injectable()
export class InstitutionsService {
  // Institution staff (owner/admin/professor) sign in at academia.paii.ca,
  // a separate app from the student frontend UsersService.requirePasswordReset
  // defaults to — only student invites should use that default.
  private readonly academiaUrl: string;

  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private users: UsersService,
    private auditLog: AuditLogService,
    private certificates: CertificatesService,
    private config: ConfigService,
    private settings: SiteSettingsService,
    private uploads: UploadsService,
  ) {
    this.academiaUrl = this.config.get<string>("ACADEMIA_URL", "https://academia.paii.ca");
  }

  // ── Institution billing (academia app) ─────────────────────────────────────

  async getUsageCounts(institutionId: string) {
    const [studentCount, staffCount, courseCount] = await Promise.all([
      this.prisma.institutionMembership.count({ where: { institution_id: institutionId, role: InstitutionRole.student, status: "active" } }),
      // professor_limit counts only `professor` — owner/admin are
      // institutional overhead (account management), not teaching seats,
      // same convention as e.g. workspace owners not counting against a
      // per-seat limit in most SaaS per-seat models.
      this.prisma.institutionMembership.count({ where: { institution_id: institutionId, role: InstitutionRole.professor, status: { in: ["active", "invited"] } } }),
      this.prisma.course.count({ where: { institution_id: institutionId } }),
    ]);
    return { student_count: studentCount, staff_count: staffCount, course_count: courseCount };
  }

  // Payment rows for an institution's seat purchases, attributed to whoever
  // was the institution's owner at the time each invoice was paid — there's
  // no institution_id column on Payment, same "attribute to the billing
  // contact" convention Organization seat purchases already use. Looking up
  // by the CURRENT owner misses history from a prior owner, but ownership
  // changing hands is rare enough that this matches the existing tradeoff
  // rather than introducing a new one.
  async getInvoices(institutionId: string) {
    const ownerMembership = await this.prisma.institutionMembership.findFirst({
      where: { institution_id: institutionId, role: InstitutionRole.owner },
      orderBy: { created_at: "asc" },
    });
    if (!ownerMembership) return [];

    return this.prisma.payment.findMany({
      where: { user_id: ownerMembership.user_id, type: PaymentType.institution_seats },
      orderBy: { created_at: "desc" },
      select: {
        id: true, amount: true, currency: true, description: true, status: true,
        stripe_receipt_url: true, succeeded_at: true, created_at: true,
      },
    });
  }

  // ── PAII staff (admin app) — provisioning ──────────────────────────────────

  async adminList() {
    return this.prisma.institution.findMany({
      include: {
        domains: true,
        _count: { select: { memberships: true, courses: true } },
      },
      orderBy: { created_at: "desc" },
    });
  }

  // Same collision-avoidance pattern as Course slugs (profCreateCourse in
  // prep-courses.service.ts) — lowercase/hyphenate, then append -1, -2, ...
  // on collision.
  private async generateSlug(name: string): Promise<string> {
    const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    let slug = base || "institution";
    for (let i = 0; ; i++) {
      const candidate = i === 0 ? slug : `${slug}-${i}`;
      const existing = await this.prisma.institution.findUnique({ where: { slug: candidate } });
      if (!existing) { slug = candidate; break; }
    }
    return slug;
  }

  async adminCreate(dto: { name: string; code: string; contact_email?: string; website?: string; description?: string; has_access_pass?: boolean }, actorUserId?: string) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.institution.findUnique({ where: { code } });
    if (existing) throw new ConflictException("An institution with this code already exists");

    const slug = await this.generateSlug(dto.name);
    const institution = await this.prisma.institution.create({
      data: {
        name: dto.name.trim(),
        code,
        slug,
        contact_email: dto.contact_email?.trim() || null,
        website: dto.website?.trim() || null,
        description: dto.description?.trim() || null,
        has_access_pass: dto.has_access_pass ?? true,
      },
    });
    await this.prisma.institutionSeatLicense.upsert({ where: { institution_id: institution.id }, create: { institution_id: institution.id }, update: {} });
    await this.auditLog.log({ userId: actorUserId, action: "institution.created", entityType: "Institution", entityId: institution.id, newValue: { name: institution.name, code: institution.code } });
    return institution;
  }

  async adminGetDetail(id: string) {
    const institution = await this.prisma.institution.findUnique({
      where: { id },
      include: {
        domains: true,
        memberships: { include: { user: { select: { id: true, email: true } } }, orderBy: { created_at: "desc" } },
      },
    });
    if (!institution) throw new NotFoundException("Institution not found");
    return institution;
  }

  async adminUpdate(id: string, dto: Partial<{ name: string; status: "active" | "suspended"; logo_url: string | null; description: string | null; website: string | null; contact_email: string | null }>) {
    await this.prisma.institution.findUniqueOrThrow({ where: { id } }).catch(() => { throw new NotFoundException("Institution not found"); });
    return this.prisma.institution.update({ where: { id }, data: dto });
  }

  // Deleting cascades to memberships, domains, SSO config, and
  // certification deals — losing those is fine for an institution being
  // decommissioned.
  async adminDeleteInstitution(id: string, actorUserId?: string) {
    const institution = await this.prisma.institution.findUnique({
      where: { id },
      include: { _count: { select: { memberships: true } } },
    });
    if (!institution) throw new NotFoundException("Institution not found");

    await this.prisma.institution.delete({ where: { id } });
    await this.auditLog.log({
      userId: actorUserId, action: "institution.deleted", entityType: "Institution", entityId: id,
      oldValue: { name: institution.name, code: institution.code, members: institution._count.memberships },
    });
    return { deleted: true };
  }

  // ── PAII staff (admin app) — exports ────────────────────────────────────────
  // Admin-side equivalent of exportProfessorsCsv/exportStudentsCsv combined
  // (every role in one file, not split) — PAII staff reviewing or backing up
  // an institution's roster doesn't have an institution membership of their
  // own, so the institution-scoped /institutions/:id/... export routes
  // (InstitutionRoleGuard) aren't reachable from the admin app.
  async adminExportMembersCsv(institutionId: string) {
    const memberships = await this.prisma.institutionMembership.findMany({
      where: { institution_id: institutionId },
      include: { user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
      orderBy: { created_at: "desc" },
    });
    const headers = ["Email", "First Name", "Last Name", "Role", "Status", "Joined"];
    const rows = memberships.map((m) => [
      m.user.email, m.user.profile?.first_name ?? "", m.user.profile?.last_name ?? "",
      m.role, m.status, new Date(m.created_at).toISOString().split("T")[0],
    ]);
    return toCsv(headers, rows);
  }

  // ── PAII staff (admin app) — certification partnership deals ───────────────
  // Negotiated business terms (discount + whether the exam is waived
  // entirely), one row per (institution, certification) pair — PAII-staff-
  // only to set up, same trust boundary as adminAddDomain above. Which
  // specific students actually completed the university's program is a
  // separate, institution-side decision (see confirmCompletion below).

  async adminListCertificationDeals(institutionId: string) {
    return this.prisma.institutionCertificationDeal.findMany({
      where: { institution_id: institutionId },
      include: { certification: { select: { id: true, title: true, acronym: true, price: true } } },
      orderBy: { created_at: "desc" },
    });
  }

  async adminCreateCertificationDeal(
    institutionId: string,
    dto: { certification_id: string; discount_type: "percentage" | "fixed"; discount_value: number; exam_exempt?: boolean },
    actorUserId?: string,
  ) {
    await this.prisma.institution.findUniqueOrThrow({ where: { id: institutionId } }).catch(() => { throw new NotFoundException("Institution not found"); });
    const cert = await this.prisma.certification.findUnique({ where: { id: dto.certification_id } });
    if (!cert) throw new NotFoundException("Certification not found");
    if (dto.discount_value < 0) throw new BadRequestException("Discount value can't be negative");
    if (dto.discount_type === "percentage" && dto.discount_value > 100) throw new BadRequestException("A percentage discount can't exceed 100");

    const existing = await this.prisma.institutionCertificationDeal.findUnique({
      where: { institution_id_certification_id: { institution_id: institutionId, certification_id: dto.certification_id } },
    });
    if (existing) throw new ConflictException("A deal already exists for this institution and certification — edit it instead");

    const deal = await this.prisma.institutionCertificationDeal.create({
      data: {
        institution_id: institutionId,
        certification_id: dto.certification_id,
        discount_type: dto.discount_type,
        discount_value: dto.discount_value,
        exam_exempt: dto.exam_exempt ?? true,
      },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.certification_deal_created", entityType: "Institution", entityId: institutionId, newValue: dto });
    return deal;
  }

  async adminUpdateCertificationDeal(
    institutionId: string,
    dealId: string,
    dto: Partial<{ discount_type: "percentage" | "fixed"; discount_value: number; exam_exempt: boolean; is_active: boolean }>,
    actorUserId?: string,
  ) {
    const before = await this.prisma.institutionCertificationDeal.findFirst({ where: { id: dealId, institution_id: institutionId } });
    if (!before) throw new NotFoundException("Deal not found");
    if (dto.discount_value != null) {
      if (dto.discount_value < 0) throw new BadRequestException("Discount value can't be negative");
      const type = dto.discount_type ?? before.discount_type;
      if (type === "percentage" && dto.discount_value > 100) throw new BadRequestException("A percentage discount can't exceed 100");
    }
    const updated = await this.prisma.institutionCertificationDeal.update({ where: { id: dealId }, data: dto });
    await this.auditLog.log({
      userId: actorUserId,
      action: "institution.certification_deal_updated",
      entityType: "Institution",
      entityId: institutionId,
      oldValue: { discount_type: before.discount_type, discount_value: before.discount_value.toString(), exam_exempt: before.exam_exempt, is_active: before.is_active },
      newValue: dto,
    });
    return updated;
  }

  async adminDeleteCertificationDeal(institutionId: string, dealId: string, actorUserId?: string) {
    const deal = await this.prisma.institutionCertificationDeal.findFirst({ where: { id: dealId, institution_id: institutionId } });
    if (!deal) throw new NotFoundException("Deal not found");
    await this.prisma.institutionCertificationDeal.delete({ where: { id: dealId } });
    await this.auditLog.log({ userId: actorUserId, action: "institution.certification_deal_deleted", entityType: "Institution", entityId: institutionId, oldValue: { certification_id: deal.certification_id } });
    return { deleted: true };
  }

  // Called from PaymentsService at certification checkout — finds the best
  // active deal (if any) across every institution this user belongs to for
  // this certification. "Best" = largest discount, never stacked with a
  // promo code, same rule as Certification.member_discount_percentage.
  async findApplicableCertificationDeal(userId: string, certificationId: string) {
    const deals = await this.prisma.institutionCertificationDeal.findMany({
      where: {
        certification_id: certificationId,
        is_active: true,
        institution: { memberships: { some: { user_id: userId, status: "active" } } },
      },
    });
    if (deals.length === 0) return null;

    const cert = await this.prisma.certification.findUnique({ where: { id: certificationId }, select: { price: true } });
    const basePrice = Number(cert?.price ?? 0);
    const discountAmount = (deal: typeof deals[number]) =>
      deal.discount_type === "percentage" ? basePrice * (Number(deal.discount_value) / 100) : Number(deal.discount_value);

    return deals.reduce((best, d) => (discountAmount(d) > discountAmount(best) ? d : best), deals[0]);
  }

  // Manual admin verification only in Phase 1 — DNS/SSO verification methods
  // are future work (see InstitutionDomain.verification_method). Adding a
  // domain here is a trust decision, so it's deliberately PAII-staff-only,
  // never self-service — an institution admin adding e.g. "gmail.com" would
  // otherwise grant free institutional access to the entire public.
  async adminAddDomain(institutionId: string, domain: string, actorUserId?: string) {
    const normalized = domain.trim().toLowerCase().replace(/^@/, "");
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) throw new BadRequestException("Enter a valid domain, e.g. unfc.ca");

    await this.prisma.institution.findUniqueOrThrow({ where: { id: institutionId } }).catch(() => { throw new NotFoundException("Institution not found"); });
    const existing = await this.prisma.institutionDomain.findUnique({ where: { domain: normalized } });
    if (existing) throw new ConflictException("This domain is already registered to an institution");

    const created = await this.prisma.institutionDomain.create({
      data: { institution_id: institutionId, domain: normalized, verified_at: new Date() },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.domain_added", entityType: "Institution", entityId: institutionId, newValue: { domain: normalized } });
    return created;
  }

  async adminRemoveDomain(institutionId: string, domainId: string, actorUserId?: string) {
    const domain = await this.prisma.institutionDomain.findFirst({ where: { id: domainId, institution_id: institutionId } });
    if (!domain) throw new NotFoundException("Domain not found");
    await this.prisma.institutionDomain.delete({ where: { id: domainId } });
    await this.auditLog.log({ userId: actorUserId, action: "institution.domain_removed", entityType: "Institution", entityId: institutionId, oldValue: { domain: domain.domain } });
    return { removed: true };
  }

  // ── Institution admin (academia app) — self-service DNS domain verification ──
  // adminAddDomain is staff-only because trusting a domain sight-unseen (e.g.
  // an admin claiming "gmail.com") grants free institutional access to the
  // public. Self-service sidesteps that risk entirely by requiring the
  // institution to prove DNS control first — nothing is trusted (verified_at
  // stays null) until requestDomainVerification's token is found published
  // as a TXT record, the same ownership proof any registrar/host relies on.
  async requestDomainVerification(institutionId: string, domain: string, actorUserId?: string) {
    const normalized = domain.trim().toLowerCase().replace(/^@/, "");
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) throw new BadRequestException("Enter a valid domain, e.g. unfc.ca");

    const existing = await this.prisma.institutionDomain.findUnique({ where: { domain: normalized } });
    if (existing) throw new ConflictException("This domain is already registered to an institution");

    const token = randomBytes(16).toString("hex");
    const created = await this.prisma.institutionDomain.create({
      data: { institution_id: institutionId, domain: normalized, verification_method: "dns", verification_token: token },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.domain_verification_requested", entityType: "Institution", entityId: institutionId, newValue: { domain: normalized } });
    return { ...created, dns_record: { type: "TXT", name: `_paii-verify.${normalized}`, value: token } };
  }

  async verifyDomainDns(institutionId: string, domainId: string, actorUserId?: string) {
    const domain = await this.prisma.institutionDomain.findFirst({ where: { id: domainId, institution_id: institutionId } });
    if (!domain) throw new NotFoundException("Domain not found");
    if (domain.verified_at) return domain;
    if (domain.verification_method !== "dns" || !domain.verification_token) {
      throw new BadRequestException("This domain isn't set up for self-service verification — contact PAII staff.");
    }

    let records: string[][];
    try {
      records = await resolveTxt(`_paii-verify.${domain.domain}`);
    } catch {
      throw new BadRequestException(`Couldn't find a TXT record at _paii-verify.${domain.domain} yet. DNS changes can take a few minutes to propagate — try again shortly.`);
    }
    const found = records.some((chunks) => chunks.join("") === domain.verification_token);
    if (!found) throw new BadRequestException(`The TXT record at _paii-verify.${domain.domain} doesn't match the expected value yet.`);

    const updated = await this.prisma.institutionDomain.update({ where: { id: domainId }, data: { verified_at: new Date() } });
    await this.auditLog.log({ userId: actorUserId, action: "institution.domain_verified", entityType: "Institution", entityId: institutionId, newValue: { domain: domain.domain } });
    return updated;
  }

  async removeDomainSelfService(institutionId: string, domainId: string, actorUserId?: string) {
    const domain = await this.prisma.institutionDomain.findFirst({ where: { id: domainId, institution_id: institutionId } });
    if (!domain) throw new NotFoundException("Domain not found");
    await this.prisma.institutionDomain.delete({ where: { id: domainId } });
    await this.auditLog.log({ userId: actorUserId, action: "institution.domain_removed", entityType: "Institution", entityId: institutionId, oldValue: { domain: domain.domain } });
    return { removed: true };
  }

  // Provisions the first owner account for a newly-created institution —
  // mirrors OrganizationsService.adminProvisionAdmin exactly (same
  // existing-account-vs-new-account branching, same requirePasswordReset
  // email flow), just targeting InstitutionMembership instead of
  // OrganizationAdmin.
  async adminProvisionOwner(institutionId: string, dto: { email: string; first_name: string; last_name: string }, actorUserId?: string) {
    const normalized = dto.email.toLowerCase().trim();
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundException("Institution not found");

    const existing = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (existing) {
      const existingMembership = await this.prisma.institutionMembership.findUnique({
        where: { user_id_institution_id: { user_id: existing.id, institution_id: institutionId } },
      });
      if (existingMembership) throw new ConflictException("This user already has a membership at this institution.");
      await this.prisma.institutionMembership.create({
        data: { user_id: existing.id, institution_id: institutionId, role: InstitutionRole.owner, status: InstitutionMembershipStatus.active },
      });
      await this.auditLog.log({ userId: actorUserId, action: "institution.owner_provisioned", entityType: "Institution", entityId: institutionId, newValue: { email: existing.email } });
      return { id: existing.id, email: existing.email, message: "This email already had a PAII account — granted institution owner access directly. No email was sent since they already have a password." };
    }

    const tempPassword = randomBytes(16).toString("hex");
    const passwordHash = await bcrypt.hash(tempPassword, 12);
    const user = await this.prisma.user.create({
      data: {
        email: normalized,
        password_hash: passwordHash,
        role: Role.student,
        email_verified: true,
        profile: {
          create: { first_name: dto.first_name, last_name: dto.last_name, display_name: `${dto.first_name} ${dto.last_name}` },
        },
        institution_memberships: {
          create: { institution_id: institutionId, role: InstitutionRole.owner, status: InstitutionMembershipStatus.invited },
        },
      },
    });

    const reset = await this.users.requirePasswordReset(user.id, this.academiaUrl);
    await this.auditLog.log({ userId: actorUserId, action: "institution.owner_provisioned", entityType: "Institution", entityId: institutionId, newValue: { email: user.email } });
    return {
      id: user.id,
      email: user.email,
      email_sent: reset.sent,
      message: reset.sent ? "Institution owner invited — password setup email sent." : `Owner added, but the invite email failed to send: ${reset.reason}. Use "Resend invite" once the issue is fixed.`,
    };
  }

  // ── Public application (marketing site) ─────────────────────────────────────
  // Front door into the exact same adminCreate/adminProvisionOwner flow PAII
  // staff already use — nothing goes live (no tenant, no owner account, no
  // invite email) until a reviewer approves it below.
  async submitApplication(dto: {
    institution_name: string; institution_type?: string;
    contact_name: string; contact_title?: string; contact_email: string; contact_phone?: string;
    website?: string; domain?: string;
    address_line1?: string; city?: string; state_province?: string; postal_code?: string; country?: string;
    student_count?: number; programs_offered?: string;
    message?: string;
    partnership_category?: string; existing_ai_programs?: string; areas_of_interest?: string[];
    collaboration_description?: string; expected_timeline?: string; document_url?: string;
  }) {
    if (!dto.institution_name?.trim() || !dto.contact_name?.trim() || !dto.contact_email?.trim()) {
      throw new BadRequestException("Institution name, contact name, and contact email are required");
    }
    // Same shape as certificate numbers (certificates.service.ts) — a
    // human-readable tracking number distinct from the row's internal uuid.
    const referenceNumber = `PAII-APP-${new Date().getFullYear()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const application = await this.prisma.institutionApplication.create({
      data: {
        institution_name: dto.institution_name.trim(),
        institution_type: dto.institution_type?.trim() || null,
        contact_name: dto.contact_name.trim(),
        contact_title: dto.contact_title?.trim() || null,
        contact_email: dto.contact_email.trim().toLowerCase(),
        contact_phone: dto.contact_phone?.trim() || null,
        website: dto.website?.trim() || null,
        domain: dto.domain?.trim().toLowerCase().replace(/^@/, "") || null,
        address_line1: dto.address_line1?.trim() || null,
        city: dto.city?.trim() || null,
        state_province: dto.state_province?.trim() || null,
        postal_code: dto.postal_code?.trim() || null,
        country: dto.country?.trim() || null,
        student_count: dto.student_count != null && !isNaN(dto.student_count) ? Math.max(0, Math.trunc(dto.student_count)) : null,
        programs_offered: dto.programs_offered?.trim() || null,
        message: dto.message?.trim() || null,
        partnership_category: dto.partnership_category?.trim() || null,
        existing_ai_programs: dto.existing_ai_programs?.trim() || null,
        areas_of_interest: dto.areas_of_interest?.filter((a) => a?.trim()) ?? [],
        collaboration_description: dto.collaboration_description?.trim() || null,
        expected_timeline: dto.expected_timeline?.trim() || null,
        document_url: dto.document_url?.trim() || null,
        reference_number: referenceNumber,
      },
    });
    const firstName = application.contact_name.trim().split(/\s+/)[0];
    // Best-effort — the application is already saved above; an email
    // provider hiccup (or, as with any getAll() call, an unrelated
    // site_setting decryption issue) shouldn't turn a successful submission
    // into a 500 for the applicant.
    await this.mail.sendInstitutionApplicationReceived({
      to: application.contact_email, firstName, institutionName: application.institution_name, referenceNumber,
    }).catch(() => {});

    // Internal — let staff know a new application is waiting without
    // relying on someone proactively checking the admin dashboard.
    const notifyEmail = (await this.settings.getAll().catch(() => ({} as Record<string, string>))).institution_applications_notification_email || "info@paii.ca";
    await this.mail.sendInstitutionApplicationAdminNotification({
      to: notifyEmail, institutionName: application.institution_name, contactName: application.contact_name,
      contactEmail: application.contact_email, referenceNumber, partnershipCategory: application.partnership_category,
    }).catch(() => {}); // best-effort — a notification failure shouldn't fail the applicant's submission

    return { submitted: true, id: application.id, reference_number: referenceNumber };
  }

  // Public, unauthenticated upload for the institution-application form — the
  // generic /uploads/* controller requires a logged-in user, which an
  // anonymous applicant doesn't have. Mirrors uploads.controller.ts's
  // uploadDocument mime/size handling but scoped narrowly to this one form.
  async uploadApplicationDocument(buffer: Buffer, filename: string, mimetype: string): Promise<string> {
    const allowed = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "image/jpeg", "image/png",
    ];
    if (buffer.length > 15 * 1024 * 1024) throw new BadRequestException("File too large (max 15MB)");
    const sniffedType = await verifySniffedMimeType(buffer, allowed, mimetype);
    return this.uploads.uploadBufferServerSide(buffer, filename, sniffedType, "institution-application-documents");
  }

  async adminListApplications(status?: "pending" | "info_requested" | "approved" | "rejected") {
    return this.prisma.institutionApplication.findMany({
      where: status ? { status } : undefined,
      orderBy: { created_at: "desc" },
    });
  }

  async adminRequestMoreInfo(id: string, dto: { message: string }, actorUserId?: string) {
    if (!dto.message?.trim()) throw new BadRequestException("A message is required");
    const application = await this.prisma.institutionApplication.findUnique({ where: { id } });
    if (!application) throw new NotFoundException("Application not found");
    if (application.status !== "pending") throw new BadRequestException("This application has already been reviewed");

    await this.prisma.institutionApplication.update({
      where: { id },
      data: { status: "info_requested", info_request_message: dto.message.trim() },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.application_info_requested", entityType: "Institution", entityId: id, newValue: { message: dto.message.trim() } });

    const firstName = application.contact_name.trim().split(/\s+/)[0];
    await this.mail.sendInstitutionApplicationInfoRequested({
      to: application.contact_email, firstName, institutionName: application.institution_name,
      referenceNumber: application.reference_number ?? application.id, message: dto.message.trim(),
    });
    return { info_requested: true };
  }

  async adminApproveApplication(id: string, dto: { code: string }, actorUserId?: string) {
    const application = await this.prisma.institutionApplication.findUnique({ where: { id } });
    if (!application) throw new NotFoundException("Application not found");
    if (application.status !== "pending" && application.status !== "info_requested") {
      throw new BadRequestException("This application has already been reviewed");
    }

    const institution = await this.adminCreate(
      { name: application.institution_name, code: dto.code, contact_email: application.contact_email, website: application.website ?? undefined, has_access_pass: application.wants_access_pass },
      actorUserId,
    );

    if (application.domain) {
      // Best-effort — a domain collision shouldn't block approval, the
      // reviewer can add/retry it from the institution page afterward.
      await this.adminAddDomain(institution.id, application.domain, actorUserId).catch(() => {});
    }

    const [first_name, ...rest] = application.contact_name.trim().split(/\s+/);
    const ownerResult = await this.adminProvisionOwner(
      institution.id,
      { email: application.contact_email, first_name, last_name: rest.join(" ") || first_name },
      actorUserId,
    );

    await this.prisma.institutionApplication.update({
      where: { id },
      data: { status: "approved", reviewed_at: new Date(), resulting_institution_id: institution.id },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.application_approved", entityType: "Institution", entityId: institution.id, newValue: { application_id: id } });

    const firstName = application.contact_name.trim().split(/\s+/)[0];
    await this.mail.sendInstitutionApplicationApproved({
      to: application.contact_email, firstName, institutionName: application.institution_name,
      referenceNumber: application.reference_number ?? application.id,
    }).catch(() => {}); // best-effort — the owner-invite email above is the one that actually matters for onboarding

    return { institution, owner: ownerResult };
  }

  async adminRejectApplication(id: string, dto: { reason?: string }, actorUserId?: string) {
    const application = await this.prisma.institutionApplication.findUnique({ where: { id } });
    if (!application) throw new NotFoundException("Application not found");
    if (application.status !== "pending" && application.status !== "info_requested") {
      throw new BadRequestException("This application has already been reviewed");
    }

    await this.prisma.institutionApplication.update({
      where: { id },
      data: { status: "rejected", reviewed_at: new Date(), rejection_reason: dto.reason?.trim() || null },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.application_rejected", entityType: "Institution", entityId: id, oldValue: { institution_name: application.institution_name } });
    const firstName = application.contact_name.trim().split(/\s+/)[0];
    await this.mail.sendInstitutionApplicationRejected({ to: application.contact_email, firstName, institutionName: application.institution_name, reason: dto.reason?.trim() || null });
    return { rejected: true };
  }

  // ── Institution admin (academia app) ───────────────────────────────────────

  async getDashboard(institutionId: string) {
    const [staffCount, studentCount, pendingInviteCount, ssoConfig, recentActivity] = await Promise.all([
      this.prisma.institutionMembership.count({ where: { institution_id: institutionId, role: { in: [InstitutionRole.professor, InstitutionRole.owner, InstitutionRole.admin] }, status: "active" } }),
      this.prisma.institutionMembership.count({ where: { institution_id: institutionId, role: InstitutionRole.student, status: "active" } }),
      this.prisma.institutionMembership.count({ where: { institution_id: institutionId, status: "invited" } }),
      this.prisma.institutionSsoConfig.findUnique({ where: { institution_id: institutionId } }),
      this.prisma.auditLog.findMany({
        where: { entity_type: "Institution", entity_id: institutionId },
        include: { user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
        orderBy: { created_at: "desc" },
        take: 5,
      }),
    ]);
    const institution = await this.prisma.institution.findUniqueOrThrow({ where: { id: institutionId } });
    return {
      institution,
      staff_count: staffCount,
      student_count: studentCount,
      pending_invite_count: pendingInviteCount,
      onboarding: {
        has_staff: staffCount > 1, // >1 because the owner itself counts
        sso_enabled: !!ssoConfig?.is_enabled,
      },
      recent_activity: recentActivity,
    };
  }

  // Mirrors AuditLogService.adminList's exact shape, scoped to this
  // institution — every institution-scoped write already calls
  // auditLog.log({entityType: "Institution", entityId: institutionId, ...}),
  // so this is a read-only view over data that already exists.
  async getActivity(institutionId: string, query: { action?: string; page?: string; limit?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Number(query.limit) || 30);
    const where = {
      entity_type: "Institution",
      entity_id: institutionId,
      ...(query.action ? { action: { contains: query.action } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: { user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
        orderBy: { created_at: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async getSettings(institutionId: string) {
    return this.prisma.institution.findUniqueOrThrow({
      where: { id: institutionId },
      include: { domains: true },
    });
  }

  async updateSettings(institutionId: string, dto: Partial<{ name: string; logo_url: string | null; description: string | null; website: string | null }>) {
    // Explicit allowlist — this endpoint is callable by an institution's own
    // admin/owner, not PAII staff, so it must never let the request body
    // reach fields like `status`/`has_access_pass` even if the DTO's shape
    // were ever loosened later.
    const data = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.logo_url !== undefined && { logo_url: dto.logo_url }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.website !== undefined && { website: dto.website }),
    };
    return this.prisma.institution.update({ where: { id: institutionId }, data });
  }

  private professorsWhere(institutionId: string, search?: string) {
    return {
      institution_id: institutionId,
      role: { in: [InstitutionRole.professor, InstitutionRole.admin, InstitutionRole.owner] },
      ...(search ? {
        OR: [
          { user: { email: { contains: search, mode: "insensitive" as const } } },
          { user: { profile: { first_name: { contains: search, mode: "insensitive" as const } } } },
          { user: { profile: { last_name: { contains: search, mode: "insensitive" as const } } } },
        ],
      } : {}),
    };
  }

  private async shapeProfessors(memberships: Array<{ id: string; user_id: string; role: InstitutionRole; status: InstitutionMembershipStatus; created_at: Date; user: { email: string; profile: { first_name: string | null; last_name: string | null } | null } }>, institutionId: string) {
    const courseCounts = await this.prisma.course.groupBy({
      by: ["created_by"],
      where: { institution_id: institutionId, created_by: { in: memberships.map((m) => m.user_id) } },
      _count: true,
    });
    const countByUser = new Map(courseCounts.map((c) => [c.created_by, c._count]));
    return memberships.map((m) => ({
      membership_id: m.id,
      user_id: m.user_id,
      email: m.user.email,
      first_name: m.user.profile?.first_name ?? null,
      last_name: m.user.profile?.last_name ?? null,
      role: m.role,
      status: m.status,
      course_count: countByUser.get(m.user_id) ?? 0,
      joined_at: m.created_at,
    }));
  }

  async getProfessors(institutionId: string, query: { page?: string; limit?: string; search?: string } = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Number(query.limit) || 20);
    const where = this.professorsWhere(institutionId, query.search);
    const [memberships, total] = await Promise.all([
      this.prisma.institutionMembership.findMany({
        where,
        include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } } },
        orderBy: { created_at: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.institutionMembership.count({ where }),
    ]);
    const data = await this.shapeProfessors(memberships, institutionId);
    return { data, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
  }

  async exportProfessorsCsv(institutionId: string, search?: string) {
    const memberships = await this.prisma.institutionMembership.findMany({
      where: this.professorsWhere(institutionId, search),
      include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } } },
      orderBy: { created_at: "desc" },
    });
    const rows = await this.shapeProfessors(memberships, institutionId);
    const headers = ["Email", "First Name", "Last Name", "Role", "Status", "Courses", "Joined"];
    const csvRows = rows.map((r) => [
      r.email, r.first_name ?? "", r.last_name ?? "", r.role, r.status, String(r.course_count),
      new Date(r.joined_at).toISOString().split("T")[0],
    ]);
    return toCsv(headers, csvRows);
  }

  // Mirrors OrganizationsService.adminProvisionAdmin's branching (existing
  // account vs. brand-new account) — the one addition is auto-promoting a
  // plain `student` role to `professor` (never downgrading anyone with a
  // higher-privilege role already), since a professor invited here needs
  // the global `professor` role to log into the professors app at all.
  async inviteProfessor(institutionId: string, invitedByUserId: string, dto: { email: string; first_name?: string; last_name?: string; role?: "admin" | "professor" }) {
    const normalized = dto.email.toLowerCase().trim();
    const role = dto.role === "admin" ? InstitutionRole.admin : InstitutionRole.professor;
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundException("Institution not found");

    const existing = await this.prisma.user.findUnique({ where: { email: normalized }, include: { profile: true } });
    if (existing) {
      const existingMembership = await this.prisma.institutionMembership.findUnique({
        where: { user_id_institution_id: { user_id: existing.id, institution_id: institutionId } },
      });
      if (existingMembership) throw new ConflictException("This person already has a membership at this institution.");

      await this.prisma.institutionMembership.create({
        data: { user_id: existing.id, institution_id: institutionId, role, status: InstitutionMembershipStatus.active },
      });
      // Only a professor-role membership needs professors-app access —
      // admin is purely an academia-app (institution portal) role, gated by
      // InstitutionMembership.role alone, so the global Role never changes for it.
      if (role === InstitutionRole.professor && existing.role === Role.student) {
        await this.prisma.user.update({ where: { id: existing.id }, data: { role: Role.professor } });
      }
      await this.auditLog.log({ userId: invitedByUserId, action: "institution.member_invited", entityType: "Institution", entityId: institutionId, newValue: { email: existing.email, role } });
      return { id: existing.id, email: existing.email, message: "This email already had a PAII account — granted access directly. No email was sent since they already have a password." };
    }

    if (!dto.first_name || !dto.last_name) throw new BadRequestException("First and last name are required for a new account");

    const tempPassword = randomBytes(16).toString("hex");
    const passwordHash = await bcrypt.hash(tempPassword, 12);
    const user = await this.prisma.user.create({
      data: {
        email: normalized,
        password_hash: passwordHash,
        // Vetted by the institution admin directly — skip the normal
        // public professor-application review gate (is_active stays true),
        // unlike the self-serve /register professor path. An admin invite
        // keeps the default global `student` role since admin access is
        // gated entirely by InstitutionMembership.role, not the global Role.
        role: role === InstitutionRole.professor ? Role.professor : Role.student,
        is_active: true,
        email_verified: true,
        profile: {
          create: { first_name: dto.first_name, last_name: dto.last_name, display_name: `${dto.first_name} ${dto.last_name}` },
        },
        institution_memberships: {
          create: { institution_id: institutionId, role, status: InstitutionMembershipStatus.invited },
        },
      },
    });

    const reset = await this.users.requirePasswordReset(user.id, this.academiaUrl);
    await this.auditLog.log({ userId: invitedByUserId, action: "institution.member_invited", entityType: "Institution", entityId: institutionId, newValue: { email: user.email, role } });
    return {
      id: user.id,
      email: user.email,
      email_sent: reset.sent,
      message: reset.sent ? "Invited — password setup email sent." : `Added, but the invite email failed to send: ${reset.reason}. Use "Resend invite" once the issue is fixed.`,
    };
  }

  // Students today only ever join by registering with a verified email
  // domain (auto-join, see AuthService.register) — there was no way for an
  // institution to directly add a specific student, unlike professors.
  // Mirrors inviteProfessor's existing/new-user branching exactly, just
  // always role: student.
  async inviteStudent(institutionId: string, invitedByUserId: string, dto: { email: string; first_name?: string; last_name?: string }) {
    const normalized = dto.email.toLowerCase().trim();
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundException("Institution not found");

    const existing = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (existing) {
      const existingMembership = await this.prisma.institutionMembership.findUnique({
        where: { user_id_institution_id: { user_id: existing.id, institution_id: institutionId } },
      });
      if (existingMembership) throw new ConflictException("This person already has a membership at this institution.");

      await this.prisma.institutionMembership.create({
        data: { user_id: existing.id, institution_id: institutionId, role: InstitutionRole.student, status: InstitutionMembershipStatus.active },
      });
      await this.auditLog.log({ userId: invitedByUserId, action: "institution.member_invited", entityType: "Institution", entityId: institutionId, newValue: { email: existing.email, role: "student" } });
      return { id: existing.id, email: existing.email, message: "This email already had a PAII account — added directly. No email was sent since they already have a password." };
    }

    if (!dto.first_name || !dto.last_name) throw new BadRequestException("First and last name are required for a new account");

    const tempPassword = randomBytes(16).toString("hex");
    const passwordHash = await bcrypt.hash(tempPassword, 12);
    const user = await this.prisma.user.create({
      data: {
        email: normalized,
        password_hash: passwordHash,
        role: Role.student,
        is_active: true,
        email_verified: true,
        profile: { create: { first_name: dto.first_name, last_name: dto.last_name, display_name: `${dto.first_name} ${dto.last_name}` } },
        institution_memberships: { create: { institution_id: institutionId, role: InstitutionRole.student, status: InstitutionMembershipStatus.invited } },
      },
    });

    const reset = await this.users.requirePasswordReset(user.id);
    await this.auditLog.log({ userId: invitedByUserId, action: "institution.member_invited", entityType: "Institution", entityId: institutionId, newValue: { email: user.email, role: "student" } });
    return {
      id: user.id,
      email: user.email,
      email_sent: reset.sent,
      message: reset.sent ? "Invited — password setup email sent." : `Added, but the invite email failed to send: ${reset.reason}. Use "Resend invite" once the issue is fixed.`,
    };
  }

  // Shared by both the professor/admin and student resend-invite routes —
  // only students sign in at the student frontend; owner/admin/professor
  // all go to academia.paii.ca instead.
  async resendProfessorInvite(institutionId: string, membershipId: string, actorUserId?: string) {
    const membership = await this.prisma.institutionMembership.findFirst({
      where: { id: membershipId, institution_id: institutionId },
      include: { user: { select: { id: true, email: true } } },
    });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.status !== InstitutionMembershipStatus.invited) throw new BadRequestException("This person has already joined — nothing to resend.");

    const baseUrl = membership.role === InstitutionRole.student ? undefined : this.academiaUrl;
    const reset = await this.users.requirePasswordReset(membership.user.id, baseUrl);
    await this.auditLog.log({ userId: actorUserId, action: "institution.invite_resent", entityType: "Institution", entityId: institutionId, newValue: { email: membership.user.email } });
    return {
      email_sent: reset.sent,
      message: reset.sent ? "Invite email resent." : `Failed to resend the invite email: ${reset.reason}`,
    };
  }

  async updateMembershipRole(institutionId: string, membershipId: string, newRole: "admin" | "professor", actorUserId: string) {
    const membership = await this.prisma.institutionMembership.findFirst({
      where: { id: membershipId, institution_id: institutionId },
      include: { user: { select: { email: true } } },
    });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role === InstitutionRole.owner) throw new BadRequestException("Cannot change the institution owner's role");
    if (membership.user_id === actorUserId) throw new BadRequestException("You can't change your own role");

    const role = newRole === "admin" ? InstitutionRole.admin : InstitutionRole.professor;
    if (membership.role === role) return { role };

    await this.prisma.institutionMembership.update({ where: { id: membershipId }, data: { role } });
    await this.auditLog.log({
      userId: actorUserId, action: "institution.member_role_changed", entityType: "Institution", entityId: institutionId,
      oldValue: { email: membership.user.email, role: membership.role }, newValue: { email: membership.user.email, role },
    });
    return { role };
  }

  async removeProfessor(institutionId: string, membershipId: string, actorUserId?: string) {
    const membership = await this.prisma.institutionMembership.findFirst({ where: { id: membershipId, institution_id: institutionId }, include: { user: { select: { email: true } } } });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role === InstitutionRole.owner) throw new BadRequestException("Cannot remove the institution owner");
    await this.prisma.institutionMembership.update({ where: { id: membershipId }, data: { status: InstitutionMembershipStatus.suspended } });
    await this.auditLog.log({ userId: actorUserId, action: "institution.professor_suspended", entityType: "Institution", entityId: institutionId, oldValue: { email: membership.user.email } });
    return { suspended: true };
  }

  // Permanently removes the membership row itself — only the membership,
  // never the person's global PAII account, which may hold other roles or
  // memberships elsewhere. Blocked once they've actually authored a course
  // at this institution, since that content needs to be reassigned or
  // handled deliberately first; removeProfessor (suspend) above is the
  // right move for someone with real history. This is for "invited by
  // mistake, never did anything."
  async deleteProfessor(institutionId: string, membershipId: string, actorUserId?: string) {
    const membership = await this.prisma.institutionMembership.findFirst({ where: { id: membershipId, institution_id: institutionId }, include: { user: { select: { email: true } } } });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role === InstitutionRole.owner) throw new BadRequestException("Cannot remove the institution owner");

    const courseCount = await this.prisma.course.count({ where: { institution_id: institutionId, created_by: membership.user_id } });
    if (courseCount > 0) {
      throw new BadRequestException(
        `This person has authored ${courseCount} course(s) at your institution — deleting would orphan that content. Suspend them instead to revoke access while keeping their course history.`,
      );
    }

    await this.prisma.institutionMembership.delete({ where: { id: membershipId } });
    await this.auditLog.log({ userId: actorUserId, action: "institution.professor_deleted", entityType: "Institution", entityId: institutionId, oldValue: { email: membership.user.email } });
    return { deleted: true };
  }

  // Permanently removes the membership row itself — same "membership only,
  // never the global account" scope as deleteProfessor above. No
  // course-authorship-style block needed here: a student's enrollments,
  // certificates, and submissions all hang off their user_id directly, not
  // this membership row, so deleting it can't orphan any of their academic
  // history — it only removes them from this institution's roster.
  async deleteStudent(institutionId: string, membershipId: string, actorUserId?: string) {
    const membership = await this.prisma.institutionMembership.findFirst({
      where: { id: membershipId, institution_id: institutionId },
      include: { user: { select: { email: true, profile: { select: { first_name: true } } } }, institution: { select: { name: true } } },
    });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role !== InstitutionRole.student) throw new BadRequestException("This endpoint only removes student memberships");

    await this.prisma.institutionMembership.delete({ where: { id: membershipId } });
    await this.auditLog.log({ userId: actorUserId, action: "institution.student_deleted", entityType: "Institution", entityId: institutionId, oldValue: { email: membership.user.email } });

    this.mail.sendInstitutionMembershipRevoked({
      to: membership.user.email, firstName: membership.user.profile?.first_name ?? "there", institutionName: membership.institution.name,
    }).catch(() => {});

    return { deleted: true };
  }

  private studentsWhere(institutionId: string, search?: string) {
    return {
      institution_id: institutionId,
      role: InstitutionRole.student,
      ...(search ? {
        OR: [
          { user: { email: { contains: search, mode: "insensitive" as const } } },
          { user: { profile: { first_name: { contains: search, mode: "insensitive" as const } } } },
          { user: { profile: { last_name: { contains: search, mode: "insensitive" as const } } } },
        ],
      } : {}),
    };
  }

  private shapeStudents(memberships: Array<{ id: string; user_id: string; status: InstitutionMembershipStatus; created_at: Date; user: { email: string; profile: { first_name: string | null; last_name: string | null } | null } }>) {
    return memberships.map((m) => ({
      membership_id: m.id,
      user_id: m.user_id,
      email: m.user.email,
      first_name: m.user.profile?.first_name ?? null,
      last_name: m.user.profile?.last_name ?? null,
      status: m.status,
      joined_at: m.created_at,
    }));
  }

  async getStudents(institutionId: string, query: { page?: string; limit?: string; search?: string } = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Number(query.limit) || 20);
    const where = this.studentsWhere(institutionId, query.search);
    const [memberships, total] = await Promise.all([
      this.prisma.institutionMembership.findMany({
        where,
        include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } } },
        orderBy: { created_at: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.institutionMembership.count({ where }),
    ]);
    return { data: this.shapeStudents(memberships), total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
  }

  async exportStudentsCsv(institutionId: string, search?: string) {
    const memberships = await this.prisma.institutionMembership.findMany({
      where: this.studentsWhere(institutionId, search),
      include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } } },
      orderBy: { created_at: "desc" },
    });
    const rows = this.shapeStudents(memberships);
    const headers = ["Email", "First Name", "Last Name", "Status", "Joined"];
    const csvRows = rows.map((r) => [r.email, r.first_name ?? "", r.last_name ?? "", r.status, new Date(r.joined_at).toISOString().split("T")[0]]);
    return toCsv(headers, csvRows);
  }

  // ── Institution admin (academia app) — exam-exemption confirmation ─────────
  // PAII staff decide *that* a deal exists (above); only the institution's
  // own admin can confirm *which* specific students actually finished its
  // program. That confirmation is an attestation, not a grant, though — see
  // the PAII staff review queue further down, which is the other half of
  // this division of knowledge: PAII still checks the student's own PAII
  // course history before the certificate actually issues.

  async getPendingExemptions(institutionId: string) {
    return this.prisma.enrollment.findMany({
      where: {
        institution_deal: { institution_id: institutionId, exam_exempt: true },
        certificate: null,
        OR: [{ institution_completion: null }, { institution_completion: { status: "rejected" } }],
      },
      include: {
        user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
        certification: { select: { id: true, title: true, acronym: true } },
        institution_completion: { select: { status: true, rejection_reason: true, reviewed_at: true } },
      },
      orderBy: { enrolled_at: "desc" },
    });
  }

  async confirmCompletion(institutionId: string, enrollmentId: string, actorUserId: string, reason?: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, institution_deal: { institution_id: institutionId, exam_exempt: true } },
      include: { institution_completion: true, certificate: true },
    });
    if (!enrollment) throw new NotFoundException("Exempt enrollment not found for this institution");
    if (enrollment.certificate) throw new BadRequestException("A certificate has already been issued for this enrollment");
    // A rejected prior confirmation can be revised and resubmitted; anything
    // else (pending PAII review, or already approved) can't be re-confirmed.
    if (enrollment.institution_completion && enrollment.institution_completion.status !== "rejected") {
      throw new BadRequestException("Completion has already been confirmed for this enrollment");
    }

    await this.prisma.enrollmentInstitutionCompletion.upsert({
      where: { enrollment_id: enrollmentId },
      create: { enrollment_id: enrollmentId, confirmed_by: actorUserId, reason: reason || null },
      update: {
        confirmed_by: actorUserId, reason: reason || null, confirmed_at: new Date(),
        status: "pending_paii_review", reviewed_by: null, reviewed_at: null, rejection_reason: null,
      },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.completion_confirmed", entityType: "Enrollment", entityId: enrollmentId, newValue: { reason } });

    return { status: "pending_paii_review" as const };
  }

  // ── PAII staff (admin app) — exam-exemption review queue ───────────────────
  // The institution confirmed the student finished ITS program; PAII staff
  // separately check what the student actually did on PAII's own platform
  // (adminGetStudentCourseHistory below) before vouching for them too. Only
  // once approved here does certificates.issue() actually run.

  async adminListPendingCompletions(institutionId?: string) {
    return this.prisma.enrollmentInstitutionCompletion.findMany({
      where: {
        status: "pending_paii_review",
        ...(institutionId ? { enrollment: { institution_deal: { institution_id: institutionId } } } : {}),
      },
      include: {
        enrollment: {
          include: {
            user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
            certification: { select: { id: true, title: true, acronym: true } },
            institution_deal: { select: { institution: { select: { id: true, name: true } } } },
          },
        },
        confirmed_by_user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
      },
      orderBy: { confirmed_at: "asc" },
    });
  }

  async adminGetStudentCourseHistory(userId: string) {
    return this.prisma.$queryRawUnsafe<any[]>(
      `SELECT ce.id, ce.enrolled_at, ce.completed_at, ce.progress_percentage, c.title, c.slug
       FROM lms.course_enrollments ce
       JOIN lms.courses c ON c.id = ce.course_id
       WHERE ce.user_id = $1
       ORDER BY ce.enrolled_at DESC`, userId,
    );
  }

  async adminApproveCompletion(completionId: string, actorUserId: string) {
    const completion = await this.prisma.enrollmentInstitutionCompletion.findUnique({ where: { id: completionId } });
    if (!completion) throw new NotFoundException("Completion record not found");
    if (completion.status !== "pending_paii_review") throw new BadRequestException("This completion has already been reviewed");

    await this.prisma.enrollmentInstitutionCompletion.update({
      where: { id: completionId },
      data: { status: "approved", reviewed_by: actorUserId, reviewed_at: new Date() },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.completion_approved", entityType: "Enrollment", entityId: completion.enrollment_id });

    // This approval IS an exam exemption for eligibility-engine purposes —
    // EnrollmentInstitutionCompletion remains the system of record for the
    // institution-specific two-stage review itself, but Enrollment.exam_exempt
    // also needs to be set so getEligibility recognizes it (otherwise the
    // new engine would wrongly see "no exam passed, not exempt" and refuse
    // to issue). The certification fee still has to be independently
    // satisfied — tryAutoIssue (not issue) still gates on that.
    await this.prisma.enrollment.update({
      where: { id: completion.enrollment_id },
      data: {
        exam_exempt: true,
        exam_exempt_reason: "Institution-confirmed program completion, approved by PAII staff",
        exam_exempt_by: actorUserId,
        exam_exempt_at: new Date(),
      },
    });

    const certificate = await this.certificates.tryAutoIssue(completion.enrollment_id, null);
    if (!certificate) {
      const eligibility = await this.certificates.getEligibility(completion.enrollment_id);
      throw new BadRequestException(eligibility.blocking_reasons[0] ?? "This enrollment is not yet eligible for a certificate");
    }
    return certificate;
  }

  async adminRejectCompletion(completionId: string, actorUserId: string, reason: string) {
    const completion = await this.prisma.enrollmentInstitutionCompletion.findUnique({
      where: { id: completionId },
      include: {
        enrollment: {
          select: {
            user: { select: { email: true, profile: { select: { first_name: true } } } },
            certification: { select: { title: true, acronym: true } },
          },
        },
      },
    });
    if (!completion) throw new NotFoundException("Completion record not found");
    if (completion.status !== "pending_paii_review") throw new BadRequestException("This completion has already been reviewed");

    await this.prisma.enrollmentInstitutionCompletion.update({
      where: { id: completionId },
      data: { status: "rejected", reviewed_by: actorUserId, reviewed_at: new Date(), rejection_reason: reason },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.completion_rejected", entityType: "Enrollment", entityId: completion.enrollment_id, newValue: { reason } });

    this.mail.sendInstitutionCompletionRejected({
      to: completion.enrollment.user.email, firstName: completion.enrollment.user.profile?.first_name ?? "there",
      certTitle: completion.enrollment.certification.title, certAcronym: completion.enrollment.certification.acronym, reason,
    }).catch(() => {});

    return { status: "rejected" as const };
  }

  // ── Access Pass (seat licensing) ────────────────────────────────────────────
  // An institution buys a block of seats so its students get PAII's
  // existing catalog for free. Mirrors OrganizationsService's
  // seats_purchased/price_per_seat/invite_token shape closely, but price is
  // resolved from SeatPriceTier by volume, and a seat is only consumed via
  // an explicit SeatRedemption row.

  async adminListSeatPriceTiers() {
    return this.prisma.seatPriceTier.findMany({ orderBy: { sort_order: "asc" } });
  }

  async adminUpdateSeatPriceTier(id: string, dto: Partial<{ min_seats: number; max_seats: number | null; price_per_seat: number }>) {
    await this.prisma.seatPriceTier.findUniqueOrThrow({ where: { id } }).catch(() => { throw new NotFoundException("Price tier not found"); });
    return this.prisma.seatPriceTier.update({ where: { id }, data: dto });
  }

  // Tier is resolved against the CUMULATIVE total (existingSeats + this
  // purchase), not just the size of today's order — an institution topping
  // up from 80 to 110 seats should get the 101+ volume rate on those new
  // seats, the same rate they'd get buying 110 outright, rather than being
  // stuck at the 10-100 rate just because this particular top-up is small.
  // This only prices the NEW seats; it never retroactively reprices seats
  // already bought at a previous (possibly higher) rate. Throws if the
  // cumulative total falls below every configured tier's minimum (e.g. a
  // first purchase smaller than the smallest tier's floor), since there's
  // no price to charge in that case.
  async resolveSeatPrice(seatCount: number, existingSeats = 0): Promise<number> {
    const tiers = await this.prisma.seatPriceTier.findMany({ orderBy: { min_seats: "asc" } });
    const cumulative = existingSeats + seatCount;
    const match = tiers.find((t) => cumulative >= t.min_seats && (t.max_seats == null || cumulative <= t.max_seats));
    if (!match) throw new BadRequestException(`No pricing tier covers ${cumulative} seats — the minimum purchase is ${tiers[0]?.min_seats ?? "N/A"} seats.`);
    return Number(match.price_per_seat);
  }

  async adminSetInstitutionPaths(institutionId: string, dto: Partial<{ has_access_pass: boolean }>) {
    await this.prisma.institution.findUniqueOrThrow({ where: { id: institutionId } }).catch(() => { throw new NotFoundException("Institution not found"); });
    const updated = await this.prisma.institution.update({ where: { id: institutionId }, data: dto });
    if (dto.has_access_pass) {
      await this.prisma.institutionSeatLicense.upsert({
        where: { institution_id: institutionId },
        create: { institution_id: institutionId },
        update: {},
      });
    }
    return updated;
  }

  // PAII-staff manual seat grant — for a negotiated/invoiced deal with no
  // real Stripe charge behind it. Adds to whatever's already there rather
  // than replacing it, same "top-up" semantics as the Stripe webhook branch.
  async adminGrantSeats(institutionId: string, dto: { seat_count: number; expires_at?: string | null }, actorUserId?: string) {
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundException("Institution not found");
    if (!institution.has_access_pass) throw new BadRequestException("Access Pass isn't enabled for this institution");
    if (!Number.isInteger(dto.seat_count) || dto.seat_count < 1) throw new BadRequestException("Seat count must be a positive whole number");

    let expiresAt: Date | null | undefined = undefined;
    if (dto.expires_at !== undefined) {
      expiresAt = dto.expires_at ? new Date(dto.expires_at) : null;
      if (expiresAt && isNaN(expiresAt.getTime())) throw new BadRequestException("Invalid expiration date");
    }

    const license = await this.prisma.institutionSeatLicense.upsert({
      where: { institution_id: institutionId },
      create: { institution_id: institutionId, seats_purchased: dto.seat_count, expires_at: expiresAt ?? undefined },
      update: { seats_purchased: { increment: dto.seat_count }, ...(expiresAt !== undefined ? { expires_at: expiresAt } : {}) },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.access_pass_seats_granted", entityType: "Institution", entityId: institutionId, newValue: { seat_count: dto.seat_count, manual: true } });
    return license;
  }

  async getSeatLicense(institutionId: string) {
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { has_access_pass: true } });
    if (!institution) throw new NotFoundException("Institution not found");
    if (!institution.has_access_pass) return null;

    const license = await this.prisma.institutionSeatLicense.upsert({
      where: { institution_id: institutionId },
      create: { institution_id: institutionId },
      update: {},
    });
    const seatsUsed = await this.prisma.seatRedemption.count({ where: { seat_license_id: license.id } });
    const tiers = await this.adminListSeatPriceTiers();
    return {
      ...license,
      seats_used: seatsUsed,
      seats_available: Math.max(0, license.seats_purchased - seatsUsed),
      is_expired: !!license.expires_at && license.expires_at < new Date(),
      tiers,
    };
  }

  // Roster of who's actually consumed a seat, plus a per-method breakdown
  // — without this, seats_used on the main page is just a number with no
  // way to see who, or check whether a CSV import/invite link is actually
  // what's driving adoption versus manual adds.
  async getSeatRedemptions(institutionId: string) {
    const license = await this.prisma.institutionSeatLicense.findUnique({ where: { institution_id: institutionId } });
    if (!license) return { redemptions: [], by_method: {} };

    const redemptions = await this.prisma.seatRedemption.findMany({
      where: { seat_license_id: license.id },
      include: { user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
      orderBy: { redeemed_at: "desc" },
    });

    const by_method: Record<string, number> = {};
    for (const r of redemptions) by_method[r.added_via] = (by_method[r.added_via] ?? 0) + 1;

    return {
      redemptions: redemptions.map((r) => ({
        email: r.user.email,
        first_name: r.user.profile?.first_name ?? null,
        last_name: r.user.profile?.last_name ?? null,
        added_via: r.added_via,
        redeemed_at: r.redeemed_at,
      })),
      by_method,
    };
  }

  // Lazily generated, same convention as Organization.invite_token — the
  // first time an owner/admin opens the Access Pass page, they get one.
  // Lives on the marketing site (students aren't academia users).
  async getSeatInviteLink(institutionId: string) {
    const license = await this.prisma.institutionSeatLicense.upsert({
      where: { institution_id: institutionId },
      create: { institution_id: institutionId },
      update: {},
    });
    const token = license.invite_token ?? await this.assignSeatInviteToken(institutionId);
    return { token, url: this.seatInviteLinkUrl(token) };
  }

  async regenerateSeatInviteLink(institutionId: string) {
    const token = await this.assignSeatInviteToken(institutionId);
    return { token, url: this.seatInviteLinkUrl(token) };
  }

  private async assignSeatInviteToken(institutionId: string): Promise<string> {
    const token = randomBytes(16).toString("hex");
    await this.prisma.institutionSeatLicense.update({ where: { institution_id: institutionId }, data: { invite_token: token } });
    return token;
  }

  private seatInviteLinkUrl(token: string): string {
    const marketingUrl = this.config.get<string>("NEXT_PUBLIC_MARKETING_URL", "https://paii.ca");
    return `${marketingUrl.replace(/\/$/, "")}/access-pass/join/${token}`;
  }

  // Shared seat-consumption check — returns false (never throws) when
  // there's nothing to consume, so every caller (manual add, CSV import,
  // invite-link join, domain auto-join in AuthService) can call this
  // without needing its own capacity branch. A student already redeemed
  // under this license is a no-op success, not a double-charge.
  async consumeSeatIfAvailable(institutionId: string, userId: string, method: "domain" | "manual" | "csv" | "invite_link"): Promise<boolean> {
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { has_access_pass: true } });
    if (!institution?.has_access_pass) return false;

    const license = await this.prisma.institutionSeatLicense.upsert({
      where: { institution_id: institutionId }, create: { institution_id: institutionId }, update: {},
    });
    if (license.expires_at && license.expires_at < new Date()) return false;

    const existing = await this.prisma.seatRedemption.findUnique({
      where: { seat_license_id_user_id: { seat_license_id: license.id, user_id: userId } },
    });
    if (existing) return true;

    // Serializable so two concurrent redemption requests against the same
    // license can't both read "seats available" and both insert — Postgres
    // aborts the loser with a serialization failure instead of letting the
    // institution oversell its seat count.
    try {
      await this.prisma.$transaction(async (tx) => {
        const seatsUsed = await tx.seatRedemption.count({ where: { seat_license_id: license.id } });
        if (seatsUsed >= license.seats_purchased) throw new SeatUnavailableError();
        await tx.seatRedemption.create({ data: { seat_license_id: license.id, user_id: userId, added_via: method } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (err) {
      if (err instanceof SeatUnavailableError) return false;
      // P2034 = write conflict / serialization failure — another concurrent
      // request won the race for the last seat.
      if ((err as any)?.code === "P2034") return false;
      throw err;
    }

    const [user, institutionRow] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, profile: { select: { first_name: true } } } }),
      this.prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } }),
    ]);
    if (user) {
      this.mail.sendInstitutionSeatActivated({
        to: user.email, firstName: user.profile?.first_name ?? "there", institutionName: institutionRow?.name ?? "your institution",
      }).catch(() => {});
    }

    return true;
  }

  // Grants free access to PAII's own course catalog (payments.service.ts
  // createCourseCheckoutSession) — scoped to PAII-authored courses only
  // (never independent-professor courses, whose revenue share can't be
  // paid out on a $0 enrollment that bypasses Stripe entirely). Once a
  // seat is redeemed this stays true even if the license later expires or
  // runs out of seats, matching consumeSeatIfAvailable's "never revoke an
  // already-redeemed student" rule — a student shouldn't lose access to a
  // course they already started because their institution didn't renew.
  async hasActiveAccessPassSeat(userId: string): Promise<boolean> {
    const redemption = await this.prisma.seatRedemption.findFirst({
      where: { user_id: userId, seat_license: { institution: { has_access_pass: true } } },
    });
    return !!redemption;
  }

  // Pre-flight only — throws instead of silently no-op'ing like
  // consumeSeatIfAvailable, and runs before any account/membership is
  // touched. Checking capacity only *after* creating the membership (the
  // old order) meant a rejected add still left a real InstitutionMembership
  // behind, with no seat and no free catalog access to show for it — this
  // is what addAccessPassStudent below calls first to avoid that.
  private async assertSeatAvailable(institutionId: string, userId?: string) {
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { has_access_pass: true } });
    if (!institution?.has_access_pass) throw new BadRequestException("Access Pass isn't enabled for this institution");

    const license = await this.prisma.institutionSeatLicense.upsert({
      where: { institution_id: institutionId }, create: { institution_id: institutionId }, update: {},
    });
    if (license.expires_at && license.expires_at < new Date()) throw new BadRequestException("This institution's Access Pass has expired");

    if (userId) {
      const existing = await this.prisma.seatRedemption.findUnique({
        where: { seat_license_id_user_id: { seat_license_id: license.id, user_id: userId } },
      });
      if (existing) return; // already redeemed under this license — not a new seat
    }

    const seatsUsed = await this.prisma.seatRedemption.count({ where: { seat_license_id: license.id } });
    if (seatsUsed >= license.seats_purchased) throw new BadRequestException("No Access Pass seats available");
  }

  // Creates the account (or reuses an existing one) + institution student
  // membership + seat redemption. Deliberately separate from inviteStudent
  // above rather than a shared helper with a branch — seat capacity (not
  // inviteStudent's membership-only flow) is what gates access here.
  private async addAccessPassStudent(institutionId: string, dto: { email: string; first_name?: string; last_name?: string }, method: "manual" | "csv", actorUserId?: string) {
    const normalized = dto.email.toLowerCase().trim();
    let userId: string;
    let created = false;

    const existingUser = await this.prisma.user.findUnique({ where: { email: normalized } });
    await this.assertSeatAvailable(institutionId, existingUser?.id);

    if (existingUser) {
      userId = existingUser.id;
      await this.prisma.institutionMembership.upsert({
        where: { user_id_institution_id: { user_id: userId, institution_id: institutionId } },
        create: { user_id: userId, institution_id: institutionId, role: InstitutionRole.student, status: InstitutionMembershipStatus.active },
        update: {},
      });
    } else {
      if (!dto.first_name || !dto.last_name) throw new BadRequestException(`First and last name are required for a new account (${normalized})`);
      const tempPassword = randomBytes(16).toString("hex");
      const passwordHash = await bcrypt.hash(tempPassword, 12);
      const user = await this.prisma.user.create({
        data: {
          email: normalized, password_hash: passwordHash, role: Role.student, is_active: true, email_verified: true,
          profile: { create: { first_name: dto.first_name, last_name: dto.last_name, display_name: `${dto.first_name} ${dto.last_name}` } },
          institution_memberships: { create: { institution_id: institutionId, role: InstitutionRole.student, status: InstitutionMembershipStatus.invited } },
        },
      });
      userId = user.id;
      created = true;
      await this.users.requirePasswordReset(userId);
    }

    const seated = await this.consumeSeatIfAvailable(institutionId, userId, method);
    if (!seated) throw new BadRequestException(`No Access Pass seats available for ${normalized}`);
    await this.auditLog.log({ userId: actorUserId, action: "institution.access_pass_student_added", entityType: "Institution", entityId: institutionId, newValue: { email: normalized, via: method } });
    return { email: normalized, created };
  }

  async addAccessPassStudentManual(institutionId: string, dto: { email: string; first_name?: string; last_name?: string }, actorUserId?: string) {
    return this.addAccessPassStudent(institutionId, dto, "manual", actorUserId);
  }

  // Best-effort per row — one bad email in a 500-row CSV shouldn't fail
  // the other 499, so every row gets its own try/catch and a result line.
  async addAccessPassStudentsBulk(institutionId: string, rows: { email: string; first_name?: string; last_name?: string }[], actorUserId?: string) {
    const results: { email: string; ok: boolean; message?: string }[] = [];
    for (const row of rows) {
      try {
        await this.addAccessPassStudent(institutionId, row, "csv", actorUserId);
        results.push({ email: row.email, ok: true });
      } catch (err: any) {
        results.push({ email: row.email, ok: false, message: err.message ?? "Failed" });
      }
    }
    return { added: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  // ── Access Pass — public self-service join (marketing site) ────────────────

  async getSeatJoinInfo(token: string) {
    const license = await this.prisma.institutionSeatLicense.findUnique({
      where: { invite_token: token }, include: { institution: { select: { name: true } } },
    });
    if (!license) throw new NotFoundException("This invite link is invalid or has been deactivated.");
    const seatsUsed = await this.prisma.seatRedemption.count({ where: { seat_license_id: license.id } });
    return {
      institution_name: license.institution.name,
      is_expired: !!license.expires_at && license.expires_at < new Date(),
      seats_available: Math.max(0, license.seats_purchased - seatsUsed),
    };
  }

  async joinViaSeatLink(token: string, dto: { email: string; password: string; first_name: string; last_name: string }) {
    const license = await this.prisma.institutionSeatLicense.findUnique({ where: { invite_token: token } });
    if (!license) throw new NotFoundException("This invite link is invalid or has been deactivated.");
    if (license.expires_at && license.expires_at < new Date()) {
      throw new BadRequestException("This Access Pass has expired. Contact your institution.");
    }

    const normalized = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (existing) throw new ConflictException("An account with this email already exists. Sign in instead.");

    const seatsUsed = await this.prisma.seatRedemption.count({ where: { seat_license_id: license.id } });
    if (seatsUsed >= license.seats_purchased) throw new BadRequestException("No seats available. Contact your institution.");

    // Self-service signup via an unauthenticated link — unlike the admin-
    // driven add-student flows above (a trusted institution admin typed
    // the email), we can't assume the caller owns this address, so it goes
    // through the same verify-before-login gate as the public /register
    // flow (mirrors OrganizationsService.joinViaLink's identical reasoning).
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const verifyToken = randomBytes(32).toString("hex");
    const user = await this.prisma.user.create({
      data: {
        email: normalized, password_hash: passwordHash, role: Role.student, is_active: true, email_verified: false,
        email_verify_token: verifyToken, email_verify_token_expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000),
        profile: { create: { first_name: dto.first_name, last_name: dto.last_name, display_name: `${dto.first_name} ${dto.last_name}` } },
        institution_memberships: { create: { institution_id: license.institution_id, role: InstitutionRole.student, status: InstitutionMembershipStatus.active } },
      },
    });
    await this.prisma.seatRedemption.create({ data: { seat_license_id: license.id, user_id: user.id, added_via: "invite_link" } });
    await this.auditLog.log({ userId: user.id, action: "institution.access_pass_student_added", entityType: "Institution", entityId: license.institution_id, newValue: { email: normalized, via: "invite_link" } });
    await this.mail.sendVerificationEmail(user.email, dto.first_name, verifyToken);
    return { id: user.id, email: user.email };
  }

  // ── Public storefront (marketing-site) ──────────────────────────────────────
  // Anonymous, unauthenticated access — only ever exposes public-facing
  // profile fields (never domains, memberships, or private course data).

  async getPublicList() {
    const active = await this.prisma.institution.findMany({
      where: { status: "active" },
      select: {
        id: true, name: true, slug: true, code: true, logo_url: true, description: true,
        courses: { where: { visibility: "public", is_listed: true, status: "active" }, select: { id: true } },
      },
      orderBy: { name: "asc" },
    });
    return active.map(({ courses, ...rest }) => ({ ...rest, public_course_count: courses.length }));
  }

  async getPublicBySlug(slug: string) {
    const institution = await this.prisma.institution.findFirst({
      where: { slug, status: "active" },
      select: { id: true, name: true, slug: true, code: true, logo_url: true, description: true, website: true },
    });
    if (!institution) throw new NotFoundException("Institution not found");
    return institution;
  }

  // Every active membership regardless of role — powers the student
  // portal's "My University" link (lets a student browse that
  // institution's catalog).
  async getMyMemberships(userId: string) {
    const memberships = await this.prisma.institutionMembership.findMany({
      where: { user_id: userId, status: "active" },
      include: { institution: { select: { id: true, name: true, code: true, logo_url: true, has_access_pass: true } } },
    });
    return memberships.map((m) => ({ institution: m.institution, role: m.role }));
  }
}
