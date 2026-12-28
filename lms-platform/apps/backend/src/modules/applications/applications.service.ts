import {
  Injectable, NotFoundException, ConflictException,
  BadRequestException, ForbiddenException, Logger,
} from "@nestjs/common";
import { ApplicationStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { UploadsService } from "../uploads/uploads.service";
import { CreateApplicationDto } from "./dto/create-application.dto";
import { freshCycleData, reRegistrationBlockReason } from "../exams/attempt-cycle";
import { applicationPdfFilename } from "./application-pdf-helpers";

// What the uploads service reports for a resume after sniffing the file's
// bytes: PDF or Word (.docx).
const RESUME_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);

  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private auditLog: AuditLogService,
    private uploads: UploadsService,
  ) {}

  async create(userId: string, dto: CreateApplicationDto) {
    const cert = await this.prisma.certification.findUnique({ where: { slug: dto.certification_slug } });
    if (!cert || cert.status !== "active") throw new NotFoundException("Certification not found");

    // ── Eligibility check ──────────────────────────────────────────────────────
    // Shortfalls no longer block submission — the application still goes
    // through, but gets flagged with the specific shortfall so a reviewer can
    // decide manually (e.g. accept "equivalent experience" on a judgment call).
    const minExp   = (cert as any).min_years_experience as number | null;
    const minHours = (cert as any).min_training_hours   as number | null;
    const appExp   = dto.years_experience != null ? Number(dto.years_experience) : null;
    const appHours = dto.training_hours   != null ? Number(dto.training_hours)   : null;

    const failReasons: string[] = [];
    if (minExp   != null && (appExp   == null || appExp   < minExp))   failReasons.push(`has ${appExp ?? 0} year${appExp === 1 ? "" : "s"} of experience, needs ${minExp}`);
    if (minHours != null && (appHours == null || appHours < minHours)) failReasons.push(`has ${appHours ?? 0} training hours, needs ${minHours}`);

    const eligibilityFlagged = failReasons.length > 0;
    const eligibilityFlagReason = eligibilityFlagged ? `Below minimum: ${failReasons.join(" and ")}` : null;

    // Re-registration rule shared with the cart checkout (attempt-cycle.ts):
    // blocked after passing or while attempts remain in the current cycle;
    // allowed once every attempt has failed or the registration/retake
    // window lapsed. The existing enrollment is left as-is here — approving
    // this new application starts its fresh attempt cycle (approve()).
    // (It used to be set to "suspended", which the student pages present as
    // "Access paused" — the org-removal state — not "register again".)
    const existingEnrollment = await this.prisma.enrollment.findFirst({
      where: { user_id: userId, certification_id: cert.id },
    });
    if (existingEnrollment) {
      const blockReason = await reRegistrationBlockReason(this.prisma, existingEnrollment);
      if (blockReason) throw new ConflictException(blockReason);
    }

    // Temp block: application already in the pipeline (not yet resolved)
    const existing = await this.prisma.application.findFirst({
      where: {
        user_id: userId,
        certification_id: cert.id,
        status: { notIn: [ApplicationStatus.rejected, ApplicationStatus.withdrawn, ApplicationStatus.approved] },
      },
    });
    if (existing) {
      throw new ConflictException("You already have a pending application for this certification");
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    // Convert date_of_birth string (YYYY-MM-DD) to Date object — Prisma DateTime requires a Date, not a date-only string
    const parsedDob = dto.date_of_birth
      ? new Date(dto.date_of_birth)
      : undefined;

    const { certification_slug: _slug, ...applicationData } = dto;

    const profileUpdate: Record<string, any> = {};
    const profileFields = ["phone","date_of_birth","gender","country","career_status","job_title","company","years_experience","linkedin_url","university","degree_program","graduation_year"] as const;
    for (const field of profileFields) {
      if (dto[field] != null) {
        profileUpdate[field] = field === "date_of_birth" ? parsedDob : dto[field];
      }
    }
    if (Array.isArray(dto.education_entries) && dto.education_entries.length > 0) {
      profileUpdate["education_entries"] = dto.education_entries;
    }
    if (Array.isArray(dto.experience_entries) && dto.experience_entries.length > 0) {
      profileUpdate["experience_entries"] = dto.experience_entries;
    }

    const fullName = `${user.profile?.first_name ?? ""} ${user.profile?.last_name ?? ""}`.trim() || user.email;

    const priorApplication = await this.prisma.application.findUnique({
      where: { user_id_certification_id: { user_id: userId, certification_id: cert.id } },
      select: { status: true },
    });

    const [application] = await this.prisma.$transaction([
      this.prisma.application.upsert({
        where: { user_id_certification_id: { user_id: userId, certification_id: cert.id } },
        create: {
          user_id: userId,
          certification_id: cert.id,
          full_name: fullName,
          email: user.email,
          ...applicationData,
          date_of_birth: parsedDob,
          status: ApplicationStatus.pending_payment,
          eligibility_flagged: eligibilityFlagged,
          eligibility_flag_reason: eligibilityFlagReason,
        },
        update: {
          full_name: fullName,
          ...applicationData,
          date_of_birth: parsedDob,
          status: ApplicationStatus.pending_payment,
          reviewed_by: null,
          reviewed_at: null,
          rejection_reason: null,
          documents_requested: false,
          documents_request_message: null,
          documents_requested_at: null,
          cv_requested_at: null,
          cv_request_message: null,
          eligibility_flagged: eligibilityFlagged,
          eligibility_flag_reason: eligibilityFlagReason,
          // Re-registration on a previously approved application: that row
          // still carries the last registration's payment, which must not
          // make this new one look already paid. (Only for approved — a
          // rejected application's payment record is left untouched.)
          ...(priorApplication?.status === ApplicationStatus.approved ? {
            payment_status: "pending" as const,
            amount_paid: null,
            paid_at: null,
            stripe_checkout_session_id: null,
            stripe_payment_intent_id: null,
            promo_code: null,
            institution_deal_id: null,
          } : {}),
        },
      }),
      ...(Object.keys(profileUpdate).length > 0
        ? [this.prisma.profile.upsert({
            where: { user_id: userId },
            update: profileUpdate,
            create: {
              user_id: userId,
              first_name: user.profile?.first_name ?? "",
              last_name: user.profile?.last_name ?? "",
              ...profileUpdate,
            },
          })]
        : []),
    ]);

    return application;
  }

  async getMyApplications(userId: string) {
    return this.prisma.application.findMany({
      where: { user_id: userId },
      include: {
        certification: { select: { id: true, slug: true, acronym: true, title: true, badge_icon: true } },
        documents: { orderBy: { uploaded_at: "asc" } },
      },
      orderBy: { created_at: "desc" },
    });
  }

  async getPendingApplications({ page = 1, limit = 20 }: { page: number; limit: number }) {
    const skip = (page - 1) * limit;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.application.findMany({
        where: { status: ApplicationStatus.pending_review },
        include: {
          certification: { select: { acronym: true, title: true, min_years_experience: true, min_training_hours: true, required_documents: true } },
          documents: { orderBy: { uploaded_at: "asc" } },
        },
        skip,
        take: limit,
        orderBy: { created_at: "asc" },
      }),
      this.prisma.application.count({ where: { status: ApplicationStatus.pending_review } }),
    ]);
    const data = await this.attachPromoAffiliate(await this.attachReferrals(items));
    return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  // ── Affiliate referral attribution ───────────────────────────────────────────
  // Primary match is AffiliateLead.user_id — set once at signup and permanent,
  // so it still finds the referral even if the applicant later used a
  // different email on the application form. Falls back to matching by email
  // for older lead records created before user_id existed.
  private async attachReferrals<T extends { user_id: string; email: string }>(
    items: T[],
  ): Promise<(T & { referred_by: any })[]> {
    const userIds = [...new Set(items.map((i) => i.user_id))];
    const emails = [...new Set(items.map((i) => i.email))];
    if (userIds.length === 0 && emails.length === 0) return items.map((i) => ({ ...i, referred_by: null }));

    const leads = await this.prisma.affiliateLead.findMany({
      where: { OR: [{ user_id: { in: userIds } }, { email: { in: emails } }] },
      include: { affiliate: { include: { user: { include: { profile: true } } } } },
      orderBy: { created_at: "desc" },
    });

    // Prefer a 'purchased' lead if one exists, otherwise the most recent
    function keepBetter(existing: (typeof leads)[number] | undefined, lead: (typeof leads)[number]) {
      return !existing || (lead.status === "purchased" && existing.status !== "purchased") ? lead : existing;
    }
    const byUserId = new Map<string, (typeof leads)[number]>();
    const byEmail = new Map<string, (typeof leads)[number]>();
    for (const lead of leads) {
      if (lead.user_id) byUserId.set(lead.user_id, keepBetter(byUserId.get(lead.user_id), lead));
      byEmail.set(lead.email, keepBetter(byEmail.get(lead.email), lead));
    }

    return items.map((item) => {
      const lead = byUserId.get(item.user_id) ?? byEmail.get(item.email);
      if (!lead) return { ...item, referred_by: null };
      const profile = lead.affiliate.user.profile;
      return {
        ...item,
        referred_by: {
          affiliate_id: lead.affiliate.id,
          // /affiliates/[id] looks up by the affiliate's User.id, not AffiliateProfile.id
          affiliate_user_id: lead.affiliate.user.id,
          name: profile ? `${profile.first_name} ${profile.last_name}` : lead.affiliate.user.email,
          email: lead.affiliate.user.email,
          referral_code: lead.affiliate.referral_code,
          lead_status: lead.status,
          matched_by: lead.user_id === item.user_id ? "account" : "email",
        },
      };
    });
  }

  // ── Promo code attribution ───────────────────────────────────────────────────
  // Application.promo_code only stores the raw code text an applicant typed in
  // at checkout — resolve it against AffiliatePromoCode to show which rep (if
  // any) it belongs to, so the admin doesn't have to look it up separately.
  private async attachPromoAffiliate<T extends { promo_code: string | null }>(
    items: T[],
  ): Promise<(T & { promo_affiliate: any })[]> {
    const codes = [...new Set(items.map((i) => i.promo_code).filter((c): c is string => !!c))];
    if (codes.length === 0) return items.map((i) => ({ ...i, promo_affiliate: null }));

    const promoCodes = await this.prisma.affiliatePromoCode.findMany({
      where: { code: { in: codes.map((c) => c.toUpperCase()) } },
      include: { affiliate: { include: { user: { include: { profile: true } } } } },
    });
    const byCode = new Map(promoCodes.map((p) => [p.code, p]));

    return items.map((item) => {
      const promo = item.promo_code ? byCode.get(item.promo_code.toUpperCase()) : undefined;
      if (!promo) return { ...item, promo_affiliate: null };
      const profile = promo.affiliate.user.profile;
      return {
        ...item,
        promo_affiliate: {
          affiliate_id: promo.affiliate.id,
          // /affiliates/[id] looks up by the affiliate's User.id, not AffiliateProfile.id
          affiliate_user_id: promo.affiliate.user.id,
          name: profile ? `${profile.first_name} ${profile.last_name}` : promo.affiliate.user.email,
          email: promo.affiliate.user.email,
        },
      };
    });
  }

  async approve(applicationId: string, adminId: string) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      include: { certification: true, user: { include: { profile: true } } },
    });
    if (!app) throw new NotFoundException("Application not found");
    if (app.status === ApplicationStatus.withdrawn || app.status === ApplicationStatus.pending_payment) {
      throw new BadRequestException(`Cannot approve application in status: ${app.status}`);
    }

    // A returning student re-registering (every attempt failed, or their
    // registration/retake window lapsed) gets a fresh attempt cycle on their
    // existing enrollment row: new enrolled_at (attempts before it stop
    // counting), retake credits reset, and this registration's own payment
    // state. Anyone else keeps the old behaviour (just set active).
    const existingEnrollment = await this.prisma.enrollment.findUnique({
      where: { user_id_certification_id: { user_id: app.user_id, certification_id: app.certification_id } },
    });
    const startFreshCycle = !!existingEnrollment && (await reRegistrationBlockReason(this.prisma, existingEnrollment)) === null;
    const certificationPayment = {
      certification_payment_status: app.payment_status === "succeeded" ? ("succeeded" as const) : ("pending" as const),
      certification_paid_at: app.payment_status === "succeeded" ? (app.paid_at ?? new Date()) : null,
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.approved,
          reviewed_by: adminId,
          reviewed_at: new Date(),
        },
      });

      await tx.enrollment.upsert({
        where: { user_id_certification_id: { user_id: app.user_id, certification_id: app.certification_id } },
        create: {
          user_id: app.user_id,
          certification_id: app.certification_id,
          application_id: app.id,
          status: "active",
          // Carried over from the application — frozen at checkout time,
          // so this enrollment's exam-exemption status can't change just
          // because the underlying deal was edited afterward.
          institution_deal_id: app.institution_deal_id,
          // Carried over from the application's own payment state — this is
          // the field the new eligibility engine reads (Application.payment_status
          // isn't checked directly, since some enrollments have no Application
          // row at all).
          ...certificationPayment,
        },
        update: startFreshCycle && existingEnrollment
          ? {
              ...freshCycleData(existingEnrollment),
              application_id: app.id,
              institution_deal_id: app.institution_deal_id,
              ...certificationPayment,
            }
          : { status: "active" },
      });
    });

    this.logger.log(`Application ${applicationId} approved by ${adminId}`);
    await this.auditLog.log({
      userId: adminId,
      action: "application.approved",
      entityType: "Application",
      entityId: applicationId,
      oldValue: { status: app.status },
      newValue: { status: ApplicationStatus.approved },
    });
    const user = (app as any).user;
    this.mail.sendApplicationApproved({
      to: user.email,
      firstName: user.profile?.first_name ?? "there",
      certTitle: app!.certification.title,
      certAcronym: app!.certification.acronym,
    }).catch(() => {});
    return { message: "Application approved and enrollment created" };
  }

  async reject(applicationId: string, adminId: string, reason?: string) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      include: { certification: true, user: { include: { profile: true } } },
    });
    if (!app) throw new NotFoundException("Application not found");
    if (app.status === ApplicationStatus.withdrawn) {
      throw new BadRequestException("Cannot reject a withdrawn application");
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.rejected,
          reviewed_by: adminId,
          reviewed_at: new Date(),
          rejection_reason: reason ?? null,
        },
      });

      // Always suspend any active enrollment when rejecting
      await tx.enrollment.updateMany({
        where: { user_id: app.user_id, certification_id: app.certification_id, status: "active" },
        data: { status: "suspended" },
      });

      // Void any pending affiliate commission for this buyer + certification
      const voidedCommissions = await tx.affiliateCommission.findMany({
        where: {
          user_id: app.user_id,
          certification_id: app.certification_id,
          status: "pending" as any,
        },
        select: { id: true, lead_id: true, affiliate_id: true },
      });

      if (voidedCommissions.length > 0) {
        await tx.affiliateCommission.updateMany({
          where: { id: { in: voidedCommissions.map((c) => c.id) } },
          data: {
            status: "voided" as any,
            voided_at: new Date(),
            void_reason: "Application rejected",
          },
        });

        // Revert lead status from purchased → registered
        const leadIds = voidedCommissions.map((c) => c.lead_id).filter(Boolean) as string[];
        if (leadIds.length > 0) {
          await tx.affiliateLead.updateMany({
            where: { id: { in: leadIds }, status: "purchased" as any },
            data: { status: "registered" as any },
          });
        }

        // Revert invite status from converted → registered
        const affiliateIds = [...new Set(voidedCommissions.map((c) => c.affiliate_id))];
        await tx.affiliateInvite.updateMany({
          where: {
            affiliate_id: { in: affiliateIds },
            email: app.user.email,
            status: "converted" as any,
          },
          data: { status: "registered" as any },
        });
      }
    });

    this.logger.log(`Application ${applicationId} rejected by ${adminId}`);
    await this.auditLog.log({
      userId: adminId,
      action: "application.rejected",
      entityType: "Application",
      entityId: applicationId,
      oldValue: { status: app.status },
      newValue: { status: ApplicationStatus.rejected, reason: reason ?? null },
    });
    const user = (app as any).user;
    const cert = (app as any).certification;
    if (user && cert) {
      this.mail.sendApplicationRejected({
        to: user.email,
        firstName: user.profile?.first_name ?? "there",
        certTitle: cert.title,
        certAcronym: cert.acronym,
        reason: reason ?? null,
      }).catch(() => {});
    }
    return { message: "Application rejected" };
  }

  async verifyPayment(applicationId: string) {
    const app = await this.prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Application not found");
    if (app.status !== ApplicationStatus.payment_submitted) {
      throw new BadRequestException("Application does not have a submitted payment to verify");
    }
    await this.prisma.application.update({
      where: { id: applicationId },
      data: { status: ApplicationStatus.pending_review },
    });
    return { message: "Payment verified — application now under review" };
  }

  async rejectPayment(applicationId: string) {
    const app = await this.prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Application not found");
    if (app.status !== ApplicationStatus.payment_submitted) {
      throw new BadRequestException("Application does not have a submitted payment to reject");
    }
    await this.prisma.application.update({
      where: { id: applicationId },
      data: { status: ApplicationStatus.pending_payment },
    });
    return { message: "Payment rejected — application reset to unpaid" };
  }

  async unverifyPayment(applicationId: string) {
    const app = await this.prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Application not found");
    if (app.status !== ApplicationStatus.pending_review) {
      throw new BadRequestException("Application is not in pending review state");
    }
    await this.prisma.application.update({
      where: { id: applicationId },
      data: { status: ApplicationStatus.payment_submitted },
    });
    return { message: "Payment un-verified — back to awaiting verification" };
  }

  async setPending(applicationId: string) {
    const app = await this.prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Application not found");
    if (app.status === ApplicationStatus.withdrawn) {
      throw new BadRequestException("Cannot change status of a withdrawn application");
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.pending_review,
          rejection_reason: null,
        },
      });

      // If reversing an approval, suspend the enrollment
      if (app.status === ApplicationStatus.approved) {
        await tx.enrollment.updateMany({
          where: { user_id: app.user_id, certification_id: app.certification_id, status: "active" },
          data: { status: "suspended" },
        });
      }
    });

    return { message: "Application set to pending review" };
  }

  async withdraw(applicationId: string, userId: string) {
    const app = await this.prisma.application.findFirst({
      where: { id: applicationId, user_id: userId },
    });
    if (!app) throw new NotFoundException("Application not found");
    if (app.status === ApplicationStatus.withdrawn) {
      throw new BadRequestException("Application is already withdrawn");
    }
    if (app.status !== ApplicationStatus.pending_payment) {
      throw new BadRequestException("You can only withdraw before payment has been submitted");
    }

    await this.prisma.application.update({
      where: { id: applicationId },
      data: { status: ApplicationStatus.withdrawn },
    });

    return { message: "Application withdrawn" };
  }

  async getAll({ page = 1, limit = 20, status }: { page: number; limit: number; status?: ApplicationStatus }) {
    const where = status ? { status } : {};
    const skip = (page - 1) * limit;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.application.findMany({
        where,
        include: {
          certification: { select: { acronym: true, title: true, min_years_experience: true, min_training_hours: true, required_documents: true } },
          documents: { orderBy: { uploaded_at: "asc" } },
        },
        skip,
        take: limit,
        orderBy: { created_at: "desc" },
      }),
      this.prisma.application.count({ where }),
    ]);
    const data = await this.attachPromoAffiliate(await this.attachReferrals(items));
    return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  // One application in the same shape as getAll's rows, so the admin panel
  // can open it straight from a notification link.
  async getOneForAdmin(id: string) {
    const item = await this.prisma.application.findUnique({
      where: { id },
      include: {
        certification: { select: { acronym: true, title: true, min_years_experience: true, min_training_hours: true, required_documents: true } },
        documents: { orderBy: { uploaded_at: "asc" } },
      },
    });
    if (!item) throw new NotFoundException("Application not found");
    const [withExtras] = await this.attachPromoAffiliate(await this.attachReferrals([item]));
    return withExtras;
  }

  // ── Document requests (admin) ────────────────────────────────────────────────

  async requestDocuments(applicationId: string, adminId: string, message?: string) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      include: { certification: { select: { id: true, title: true, acronym: true } }, user: { include: { profile: true } } },
    });
    if (!app) throw new NotFoundException("Application not found");
    const text = (message ?? "").trim();

    await this.prisma.application.update({
      where: { id: applicationId },
      data: {
        documents_requested: true,
        documents_request_message: text || null,
        documents_requested_at: new Date(),
      },
    });

    this.logger.log(`Documents requested for application ${applicationId} by admin ${adminId}`);

    // Tell the applicant by email, with the admin's message, so the request
    // isn't only visible to someone who happens to open their portal. The
    // request stands even if the email can't be sent; the admin is told.
    const user = (app as any).user;
    const to = user?.email || app.email;
    let emailed = false;
    if (to) {
      const result = await this.mail.sendApplicationDocumentsRequested({
        to,
        firstName: user?.profile?.first_name || app.full_name?.split(" ")[0] || "there",
        certTitle: (app as any).certification?.title ?? "",
        certAcronym: (app as any).certification?.acronym ?? "",
        message: text || "Please upload the supporting documents for your application.",
        certificationId: app.certification_id,
      }).catch((err: any) => {
        this.logger.warn(`Document request email for application ${applicationId} failed: ${err?.message}`);
        return { sent: false };
      });
      emailed = !!result?.sent;
    }
    return {
      message: emailed ? "Document request sent to applicant by email" : "Document request saved, but the email could not be sent",
      emailed,
    };
  }

  // ── CV request (admin) ───────────────────────────────────────────────────────
  // Separate from a document request: the student gets a CV-only upload, and
  // the request closes itself as soon as a CV arrives (see addDocument).

  async requestCv(applicationId: string, adminId: string, message?: string) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      include: { certification: { select: { id: true, title: true, acronym: true } }, user: { include: { profile: true } } },
    });
    if (!app) throw new NotFoundException("Application not found");
    const note = (message ?? "").trim();

    await this.prisma.application.update({
      where: { id: applicationId },
      data: { cv_requested_at: new Date(), cv_request_message: note || null } as any,
    });
    this.logger.log(`CV requested for application ${applicationId} by admin ${adminId}`);

    const user = (app as any).user;
    const to = user?.email || app.email;
    let emailed = false;
    if (to) {
      const result = await this.mail.sendApplicationCvRequested({
        to,
        firstName: user?.profile?.first_name || app.full_name?.split(" ")[0] || "there",
        certTitle: (app as any).certification?.title ?? "",
        certAcronym: (app as any).certification?.acronym ?? "",
        message: note,
        certificationId: app.certification_id,
      }).catch((err: any) => {
        this.logger.warn(`CV request email for application ${applicationId} failed: ${err?.message}`);
        return { sent: false };
      });
      emailed = !!result?.sent;
    }
    return {
      message: emailed ? "CV request emailed to the applicant" : "CV request saved, but the email could not be sent",
      emailed,
    };
  }

  async cancelCvRequest(applicationId: string) {
    const app = await this.prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Application not found");
    await this.prisma.application.update({
      where: { id: applicationId },
      data: { cv_requested_at: null, cv_request_message: null } as any,
    });
    return { message: "CV request cancelled" };
  }

  async cancelDocumentRequest(applicationId: string) {
    const app = await this.prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Application not found");

    await this.prisma.application.update({
      where: { id: applicationId },
      data: {
        documents_requested: false,
        documents_request_message: null,
        documents_requested_at: null,
      },
    });

    return { message: "Document request cancelled" };
  }

  // ── Documents (student upload) ───────────────────────────────────────────────

  async submitDocuments(applicationId: string, userId: string) {
    const app = await this.prisma.application.findFirst({
      where: { id: applicationId, user_id: userId },
      include: { documents: true, certification: { select: { acronym: true } } },
    });
    if (!app) throw new NotFoundException("Application not found");
    // A CV has its own request (requestCv) and slot, so only supporting
    // documents answer a document request.
    const answering = (app.documents as any[]).filter((d) => d.kind !== "resume");
    if (answering.length === 0) throw new BadRequestException("Please upload at least one document before submitting");

    await (this.prisma.application as any).update({
      where: { id: applicationId },
      data: { documents_requested: false, documents_request_message: null },
    });

    this.logger.log(`Documents submitted for application ${applicationId} by user ${userId}`);
    const name = app.full_name || app.email || "An applicant";
    const acronym = app.certification?.acronym ? ` (${app.certification.acronym})` : "";
    const list = answering.map((f: any) => f.file_name).filter(Boolean).join(", ");
    await this.notifyApplicationAdmins(
      app.id,
      `Documents received — ${name}${acronym}`,
      `${name} submitted ${answering.length} file${answering.length === 1 ? "" : "s"} in answer to your document request${list ? `: ${list}` : "."}`,
      "application_documents_submitted",
    ).catch((err: any) =>
      this.logger.warn(`Could not notify admins about documents for application ${applicationId}: ${err?.message}`));
    return { message: "Documents submitted successfully" };
  }

  // An in-portal notification for every admin who can see Applications
  // (super admins, and admins whose tabs include it), so a submitted document
  // request doesn't sit unnoticed. Uses the existing notifications table.
  private async notifyApplicationAdmins(applicationId: string, title: string, body: string, kind: string) {
    const staff = await this.prisma.user.findMany({
      where: { role: { in: ["admin", "super_admin"] as any }, is_active: true },
      select: { id: true, role: true },
    });
    if (staff.length === 0) return;
    const adminIds = staff.filter((s) => s.role === "admin").map((s) => s.id);
    const perms = adminIds.length
      ? await this.prisma.$queryRawUnsafe<{ user_id: string; tabs: string[] | null }[]>(
          `SELECT user_id, tabs FROM lms.admin_permissions WHERE user_id = ANY($1::text[])`, adminIds)
      : [];
    const canSeeApplications = new Set(perms.filter((p) => (p.tabs ?? []).includes("applications")).map((p) => p.user_id));
    const recipients = staff.filter((s) => s.role === "super_admin" || canSeeApplications.has(s.id)).map((s) => s.id);
    if (recipients.length === 0) return;
    await this.prisma.notification.createMany({
      data: recipients.map((user_id) => ({
        user_id,
        type: "application_submitted" as any,
        title,
        body,
        data: { kind, application_id: applicationId } as any,
      })),
    });
  }

  async addDocument(applicationId: string, userId: string, dto: {
    file_url: string; s3_key: string; file_name: string; mime_type?: string; file_size?: number; kind?: string;
  }) {
    const app = await this.prisma.application.findFirst({
      where: { id: applicationId, user_id: userId },
    });
    if (!app) throw new NotFoundException("Application not found");

    if (dto.kind != null && dto.kind !== "resume") {
      throw new BadRequestException("Unknown document kind");
    }
    const isResume = dto.kind === "resume";
    if (isResume && !RESUME_MIME_TYPES.includes(dto.mime_type ?? "")) {
      throw new BadRequestException("A resume must be a PDF or Word (.docx) file");
    }

    const data = {
      application_id: applicationId,
      user_id: userId,
      file_url: dto.file_url,
      s3_key: dto.s3_key,
      file_name: dto.file_name,
      mime_type: dto.mime_type ?? null,
      file_size: dto.file_size ?? null,
      kind: isResume ? "resume" : null,
    };

    if (!isResume) {
      return (this.prisma as any).applicationDocument.create({ data });
    }

    // One resume per application: re-applying (the application row is
    // upserted) or replacing the file swaps out the earlier one.
    const [, created] = await this.prisma.$transaction([
      (this.prisma as any).applicationDocument.deleteMany({
        where: { application_id: applicationId, kind: "resume" },
      }),
      (this.prisma as any).applicationDocument.create({ data }),
    ]);

    // An open CV request is answered by this upload: close it and tell admins.
    if ((app as any).cv_requested_at) {
      await this.prisma.application.update({
        where: { id: applicationId },
        data: { cv_requested_at: null, cv_request_message: null } as any,
      });
      const cert = await this.prisma.certification.findUnique({ where: { id: app.certification_id }, select: { acronym: true } }).catch(() => null);
      const name = app.full_name || app.email || "An applicant";
      await this.notifyApplicationAdmins(
        applicationId,
        `CV received — ${name}${cert?.acronym ? ` (${cert.acronym})` : ""}`,
        `${name} uploaded their CV in answer to your request: ${dto.file_name}`,
        "application_cv_received",
      ).catch((err: any) => this.logger.warn(`Could not notify admins about the CV for application ${applicationId}: ${err?.message}`));
    }
    return created;
  }

  // Admin: move a file the student uploaded as a supporting document into the
  // application's CV slot (students sometimes use the general upload area for
  // a requested CV). Any earlier CV is replaced, as with a student upload.
  async markDocumentAsResume(applicationId: string, documentId: string, adminId: string) {
    const doc = await (this.prisma as any).applicationDocument.findFirst({
      where: { id: documentId, application_id: applicationId },
    });
    if (!doc) throw new NotFoundException("Document not found on this application");
    if (doc.kind === "resume") return doc;
    const isDocx = /\.docx$/i.test(doc.file_name ?? "");
    const isPdf = /\.pdf$/i.test(doc.file_name ?? "");
    if (!RESUME_MIME_TYPES.includes(doc.mime_type ?? "") && !isPdf && !isDocx) {
      throw new BadRequestException("Only a PDF or Word (.docx) file can be used as the CV");
    }
    const [, updated] = await this.prisma.$transaction([
      (this.prisma as any).applicationDocument.deleteMany({
        where: { application_id: applicationId, kind: "resume", NOT: { id: documentId } },
      }),
      (this.prisma as any).applicationDocument.update({ where: { id: documentId }, data: { kind: "resume" } }),
    ]);
    await this.auditLog.log({
      userId: adminId,
      action: "application.document_marked_as_cv",
      entityType: "Application",
      entityId: applicationId,
      newValue: { document_id: documentId, file_name: doc.file_name },
    });
    return updated;
  }

  async getDocuments(applicationId: string, userId?: string) {
    if (userId) {
      const app = await this.prisma.application.findFirst({ where: { id: applicationId, user_id: userId } });
      if (!app) throw new NotFoundException("Application not found");
    }
    return (this.prisma as any).applicationDocument.findMany({
      where: { application_id: applicationId },
      orderBy: { uploaded_at: "asc" },
    });
  }

  async deleteDocument(documentId: string, userId: string) {
    const doc = await (this.prisma as any).applicationDocument.findFirst({
      where: { id: documentId, user_id: userId },
    });
    if (!doc) throw new NotFoundException("Document not found");

    await (this.prisma as any).applicationDocument.delete({ where: { id: documentId } });
    return { message: "Document removed" };
  }

  // ── Admin downloads ──────────────────────────────────────────────────────────

  // The application's attached file, read with the storage credentials so an
  // admin download never depends on the file's public link. Only a document
  // that belongs to this application can be fetched through it.
  async getDocumentFile(applicationId: string, documentId: string, adminId: string) {
    const doc = await this.prisma.applicationDocument.findFirst({
      where: { id: documentId, application_id: applicationId },
    });
    if (!doc) throw new NotFoundException("Document not found");

    const file = await this.uploads.readStoredFile({ s3_key: doc.s3_key, file_url: doc.file_url });
    if (!file) throw new NotFoundException("This file could not be found in storage");

    await this.auditLog.log({
      userId: adminId,
      action: "application.document_downloaded",
      entityType: "Application",
      entityId: applicationId,
      newValue: { document_id: doc.id, file_name: doc.file_name },
    }).catch(() => {});

    return {
      buffer: file.buffer,
      contentType: doc.mime_type || file.contentType || "application/octet-stream",
      filename: doc.file_name || "document",
    };
  }

  // The whole application as a PDF: every field, each education and
  // experience entry, payment and review status, and a document checklist.
  async generateApplicationPdf(applicationId: string, adminId: string) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      include: {
        certification: { select: { acronym: true, title: true, min_years_experience: true, min_training_hours: true, required_documents: true } },
        documents: { orderBy: { uploaded_at: "asc" } },
      },
    });
    if (!app) throw new NotFoundException("Application not found");

    const [withReferral] = await this.attachReferrals([app]);
    const [full] = await this.attachPromoAffiliate([withReferral]);

    const nameOf = (u: { email: string; profile?: { first_name?: string | null; last_name?: string | null } | null } | null) =>
      u ? (`${u.profile?.first_name ?? ""} ${u.profile?.last_name ?? ""}`.trim() || u.email) : null;
    const [reviewer, admin] = await Promise.all([
      app.reviewed_by
        ? this.prisma.user.findUnique({ where: { id: app.reviewed_by }, include: { profile: true } })
        : Promise.resolve(null),
      this.prisma.user.findUnique({ where: { id: adminId }, include: { profile: true } }),
    ]);

    const now = new Date();
    // Lazy import: @react-pdf/renderer is ESM-only and breaks Jest's CJS
    // transform when imported at the top (see memberships.service.ts).
    const { renderApplicationPdf } = await import("./application-pdf");
    const buffer = await renderApplicationPdf({
      application: full,
      reviewerName: nameOf(reviewer as any),
      referredBy: (full as any).referred_by ?? null,
      promoAffiliate: (full as any).promo_affiliate ?? null,
      generatedByName: nameOf(admin as any) ?? "an admin",
      generatedAt: now,
    });

    await this.auditLog.log({
      userId: adminId,
      action: "application.pdf_downloaded",
      entityType: "Application",
      entityId: applicationId,
    }).catch(() => {});

    return { buffer, filename: applicationPdfFilename(app, now) };
  }

  async adminDelete(applicationId: string) {
    const app = await this.prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Application not found");

    // Enrollment.application_id has no onDelete cascade — null it out so the
    // enrollment record is preserved but the application can be deleted cleanly.
    await this.prisma.enrollment.updateMany({
      where: { application_id: applicationId },
      data: { application_id: null },
    });

    // ApplicationDocument cascades automatically from Application
    await this.prisma.application.delete({ where: { id: applicationId } });
    return { message: "Application deleted" };
  }

  async adminBulkDelete(ids: string[]) {
    if (!ids.length) return { deleted: 0 };

    await this.prisma.enrollment.updateMany({
      where: { application_id: { in: ids } },
      data: { application_id: null },
    });

    const { count } = await this.prisma.application.deleteMany({
      where: { id: { in: ids } },
    });
    return { deleted: count };
  }
}
