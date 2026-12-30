import { Injectable, Logger, NotFoundException, BadRequestException, ForbiddenException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ApplicationStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { MembershipsService } from "../membership/memberships.service";
import { requiredCourseStatus } from "../../common/utils/required-course-progress";

@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private auditLog: AuditLogService,
    private memberships: MembershipsService,
  ) {}

  // Runs daily — a certificate's `expires_at` alone doesn't make `verify()` report it
  // as invalid; `status` has to actually flip to `expired` for that to happen.
  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async expireOverdueCertificates() {
    const result = await this.prisma.certificate.updateMany({
      where: { status: "active", expires_at: { lt: new Date() } },
      data: { status: "expired" },
    });
    if (result.count > 0) {
      this.logger.log(`Marked ${result.count} certificate(s) as expired`);
    }

    await this.lapseCertificatesPastGracePeriod();
  }

  // A certificate that's sat `expired` past its certification's
  // `renewal_grace_period_days` becomes permanently non-renewable through
  // this flow — the holder must reapply from scratch. Grace period varies
  // per certification, so this needs a join (raw SQL, same pattern used
  // throughout prep-courses.service.ts).
  private async lapseCertificatesPastGracePeriod() {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(`
      UPDATE lms.certificates c
      SET status = 'lapsed', updated_at = now()
      FROM lms.certifications cert
      WHERE c.certification_id = cert.id
        AND c.status = 'expired'
        AND now() > c.expires_at + (cert.renewal_grace_period_days || ' days')::interval
      RETURNING c.id, c.user_id, c.certificate_number, c.certification_title,
                c.certification_acronym, c.expires_at
    `);
    if (!rows.length) return;

    this.logger.log(`Marked ${rows.length} certificate(s) as lapsed`);

    for (const cert of rows) {
      const user = await this.prisma.user.findUnique({
        where: { id: cert.user_id },
        select: { email: true, profile: { select: { first_name: true } } },
      });
      if (!user) continue;
      await this.mail.sendCertificateLapsed({
        to: user.email,
        firstName: user.profile?.first_name ?? "there",
        certTitle: cert.certification_title,
        certAcronym: cert.certification_acronym,
        expiredAt: cert.expires_at,
        contactUrl: "https://paii.ca/contact",
      }).catch((err: any) => this.logger.error(`Lapse email failed for certificate ${cert.id}: ${err?.message}`));
    }
  }

  // ─── Renewal ────────────────────────────────────────────────────────

  // PDU credit only counts activity completed since the certificate was
  // last renewed (or, before any renewal, since it was originally issued)
  // — otherwise the courses a student took to earn the certificate the
  // first time would satisfy every future renewal forever, which defeats
  // the point of a *continuing*-education requirement. Sums both course
  // completions and admin-approved external PDU submissions.
  async computePduEarned(userId: string, certificationId: string, sinceDate: Date): Promise<number> {
    const courseRows = await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT COALESCE(SUM(c.pdu_value), 0)::float AS total
      FROM lms.course_enrollments ce
      JOIN lms.courses c ON c.id = ce.course_id
      WHERE ce.user_id = $1
        AND ce.completed_at IS NOT NULL
        AND ce.completed_at > $3
        AND (c.certification_id = $2
             OR c.id IN (SELECT course_id FROM lms.course_cert_recommendations WHERE certification_id = $2))
    `, userId, certificationId, sinceDate);
    const coursePdu = courseRows[0]?.total ?? 0;

    const externalAgg = await this.prisma.externalPduSubmission.aggregate({
      where: {
        user_id: userId, certification_id: certificationId,
        status: "approved", activity_date: { gt: sinceDate },
      },
      _sum: { awarded_pdu_value: true },
    });
    const externalPdu = Number(externalAgg._sum.awarded_pdu_value ?? 0);

    return coursePdu + externalPdu;
  }

  async getRenewalProgress(certificateId: string, userId: string) {
    const cert = await this.prisma.certificate.findUnique({
      where: { id: certificateId },
      include: { certification: true },
    });
    if (!cert) throw new NotFoundException("Certificate not found");
    if (cert.user_id !== userId) throw new ForbiddenException("This is not your certificate");

    const sinceDate = cert.renewed_at ?? cert.issued_at;
    const pduEarned = await this.computePduEarned(userId, cert.certification_id, sinceDate);
    const pduRequired = cert.certification.renewal_pdu_required;

    const windowOpensAt = new Date(cert.expires_at);
    windowOpensAt.setDate(windowOpensAt.getDate() - cert.certification.renewal_window_days);

    const hardDeadline = new Date(cert.expires_at);
    hardDeadline.setDate(hardDeadline.getDate() + cert.certification.renewal_grace_period_days);

    const now = new Date();
    const eligible =
      cert.status !== "lapsed" &&
      cert.status !== "revoked" &&
      now >= windowOpensAt &&
      now <= hardDeadline &&
      pduEarned >= pduRequired;

    // `completed` reflects whether it counts toward THIS renewal cycle, not
    // whether it was ever completed — a course finished before `sinceDate`
    // no longer contributes PDUs, so it shouldn't show as satisfied here.
    const courses = await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT DISTINCT c.id, c.title, c.slug, c.pdu_value::float AS pdu_value,
             (ce.completed_at IS NOT NULL AND ce.completed_at > $3) AS completed, ce.progress_percentage
      FROM lms.courses c
      LEFT JOIN lms.course_enrollments ce ON ce.course_id = c.id AND ce.user_id = $1
      WHERE c.status = 'active'
        AND (c.certification_id = $2
             OR c.id IN (SELECT course_id FROM lms.course_cert_recommendations WHERE certification_id = $2))
      ORDER BY c.title
    `, userId, cert.certification_id, sinceDate);

    const externalPdus = await this.prisma.externalPduSubmission.findMany({
      where: { certificate_id: certificateId },
      orderBy: { created_at: "desc" },
    });

    const baseFee = Number(cert.certification.renewal_fee);
    const membershipDiscount = await this.memberships.getDiscountForCertification(userId, cert.certification_id, "renewal");
    const discountedFee = membershipDiscount
      ? Math.max(0, baseFee - (membershipDiscount.discount_type === "percentage"
          ? baseFee * (membershipDiscount.discount_value / 100)
          : membershipDiscount.discount_value))
      : baseFee;

    return {
      status: cert.status,
      expires_at: cert.expires_at,
      since: sinceDate,
      pdu_earned: pduEarned,
      pdu_required: pduRequired,
      fee: baseFee,
      discounted_fee: discountedFee,
      window_opens_at: windowOpensAt,
      hard_deadline: hardDeadline,
      eligible,
      courses,
      external_pdus: externalPdus,
    };
  }

  // ─── External PDU submissions ──────────────────────────────────────

  async submitExternalPdu(userId: string, certificateId: string, dto: {
    title: string; provider?: string; description?: string;
    activity_date: string; proof_url?: string; requested_pdu_value?: number;
  }) {
    const cert = await this.prisma.certificate.findUnique({ where: { id: certificateId } });
    if (!cert) throw new NotFoundException("Certificate not found");
    if (cert.user_id !== userId) throw new ForbiddenException("This is not your certificate");
    if (!dto.title?.trim()) throw new BadRequestException("Title is required");
    if (!dto.activity_date) throw new BadRequestException("Activity date is required");
    const activityDate = new Date(dto.activity_date);
    if (isNaN(activityDate.getTime())) throw new BadRequestException("Invalid activity date");

    return this.prisma.externalPduSubmission.create({
      data: {
        user_id: userId,
        certificate_id: certificateId,
        certification_id: cert.certification_id,
        title: dto.title.trim(),
        provider: dto.provider?.trim() || undefined,
        description: dto.description?.trim() || undefined,
        activity_date: activityDate,
        proof_url: dto.proof_url || undefined,
        requested_pdu_value: dto.requested_pdu_value ?? undefined,
      },
    });
  }

  async adminListExternalPdus(status?: string) {
    return this.prisma.externalPduSubmission.findMany({
      where: status ? { status: status as any } : undefined,
      include: {
        user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
        certificate: { select: { id: true, certificate_number: true, certification_acronym: true, certification_title: true } },
        reviewer: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
      },
      orderBy: { created_at: "asc" },
    });
  }

  async adminApproveExternalPdu(submissionId: string, adminUserId: string, pduValue: number) {
    if (pduValue == null || isNaN(pduValue) || pduValue < 0) {
      throw new BadRequestException("A valid PDU value is required to approve this submission");
    }
    const sub = await this.prisma.externalPduSubmission.findUnique({ where: { id: submissionId } });
    if (!sub) throw new NotFoundException("Submission not found");
    if (sub.status !== "pending") throw new BadRequestException("This submission has already been reviewed");

    return this.prisma.externalPduSubmission.update({
      where: { id: submissionId },
      data: { status: "approved", awarded_pdu_value: pduValue, reviewed_by: adminUserId, reviewed_at: new Date() },
    });
  }

  async adminRejectExternalPdu(submissionId: string, adminUserId: string, reason?: string) {
    const sub = await this.prisma.externalPduSubmission.findUnique({ where: { id: submissionId } });
    if (!sub) throw new NotFoundException("Submission not found");
    if (sub.status !== "pending") throw new BadRequestException("This submission has already been reviewed");

    return this.prisma.externalPduSubmission.update({
      where: { id: submissionId },
      data: { status: "rejected", reviewed_by: adminUserId, reviewed_at: new Date(), rejection_reason: reason },
    });
  }

  // Called only from the payments webhook after a successful renewal
  // checkout — never exposed directly to the student, so eligibility is
  // re-validated here as a safety net even though checkout creation
  // already checked it.
  async renew(certificateId: string, userId: string, stripePaymentIntentId: string, amountPaid: number) {
    const cert = await this.prisma.certificate.findUnique({
      where: { id: certificateId },
      include: { certification: true, user: { include: { profile: true } } },
    });
    if (!cert) throw new NotFoundException("Certificate not found");
    if (cert.user_id !== userId) throw new ForbiddenException("This is not your certificate");
    if (cert.status === "revoked") throw new BadRequestException("Revoked certificates cannot be renewed");
    if (cert.status === "lapsed") throw new BadRequestException("This certificate's renewal window has closed");

    const progress = await this.getRenewalProgress(certificateId, userId);
    if (!progress.eligible) {
      throw new BadRequestException(
        progress.pdu_earned < progress.pdu_required
          ? `You need ${progress.pdu_required - progress.pdu_earned} more PDU(s) to renew this certificate.`
          : "This certificate is not currently eligible for renewal.",
      );
    }

    const newExpiresAt = new Date();
    newExpiresAt.setFullYear(newExpiresAt.getFullYear() + cert.certification.validity_years);

    const updated = await this.prisma.certificate.update({
      where: { id: certificateId },
      data: {
        status: "active",
        expires_at: newExpiresAt,
        renewed_at: new Date(),
        renewal_count: { increment: 1 },
        renewal_stripe_payment_intent_id: stripePaymentIntentId,
        renewal_amount_paid: amountPaid,
      },
    });

    await this.mail.sendCertificateRenewed({
      to: cert.user.email,
      firstName: cert.user.profile?.first_name ?? "there",
      certTitle: cert.certification_title,
      certAcronym: cert.certification_acronym,
      certNumber: cert.certificate_number,
      newExpiresAt: updated.expires_at,
      verificationUrl: cert.verification_url,
    }).catch((err: any) => this.logger.error(`Renewal email failed for certificate ${cert.id}: ${err?.message}`));

    return updated;
  }

  async getMyCertificates(userId: string) {
    return this.prisma.certificate.findMany({
      where: { user_id: userId },
      include: {
        certification: {
          select: { acronym: true, title: true, badge_icon: true, marketing_meta: true },
        },
      },
      orderBy: { issued_at: "desc" },
    });
  }

  async verify(certificateNumber: string) {
    const cert = await this.prisma.certificate.findUnique({
      where: { certificate_number: certificateNumber },
      include: { certification: { select: { acronym: true, title: true } } },
    });

    if (!cert) throw new NotFoundException("Certificate not found");

    return {
      valid: cert.status === "active" && cert.expires_at > new Date(),
      name: cert.holder_name,
      cert: `${cert.certification_acronym} — ${cert.certification_title}`,
      issue_date: cert.issued_at.toISOString().split("T")[0],
      expiry_date: cert.expires_at.toISOString().split("T")[0],
      status: cert.status,
    };
  }

  // examScore is null for a certificate issued via an institution
  // exam-exemption deal — there was no exam to score.
  async issue(enrollmentId: string, examScore: number | null) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        user: { include: { profile: true } },
        certification: true,
      },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const existing = await this.prisma.certificate.findFirst({ where: { enrollment_id: enrollmentId } });
    if (existing) throw new BadRequestException("Certificate already issued for this enrollment");

    const profile = enrollment.user.profile;
    const holderName = profile
      ? `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || enrollment.user.email
      : enrollment.user.email;

    const certNumber = `PAII-${enrollment.certification.acronym}-${new Date().getFullYear()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + enrollment.certification.validity_years);

    const [certificate] = await this.prisma.$transaction([
      this.prisma.certificate.create({
        data: {
          user_id: enrollment.user_id,
          enrollment_id: enrollmentId,
          certification_id: enrollment.certification_id,
          certificate_number: certNumber,
          holder_name: holderName,
          certification_title: enrollment.certification.title,
          certification_acronym: enrollment.certification.acronym,
          exam_score: examScore,
          expires_at: expiresAt,
          verification_url: `https://paii.ca/verify?id=${certNumber}`,
          status: "active",
        },
      }),
      this.prisma.enrollment.update({
        where: { id: enrollmentId },
        data: { status: "completed", completed_at: new Date() },
      }),
    ]);

    await this.mail.sendCertificateIssued({
      to: enrollment.user.email,
      firstName: enrollment.user.profile?.first_name ?? "there",
      certTitle: enrollment.certification.title,
      certAcronym: enrollment.certification.acronym,
      certNumber: certificate.certificate_number,
      expiresAt: certificate.expires_at,
      verificationUrl: certificate.verification_url,
    });

    return certificate;
  }

  async assertOwnEnrollment(enrollmentId: string, userId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { id: true, user_id: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (enrollment.user_id !== userId) throw new ForbiddenException("Not your enrollment");
    return enrollment;
  }

  // ─── Certification eligibility engine ──────────────────────────────────
  // Four independent, never-interchangeable statuses, computed fresh from
  // the DB on every call (never cached/denormalized): exam exempt, exam
  // passed, fee waived, fee paid. A certificate is only ever issued through
  // tryAutoIssue/forceIssue below — issue() itself still performs no
  // eligibility check, by design, since it's also the raw primitive
  // forceIssue uses to deliberately bypass these gates.

  async getEligibility(enrollmentId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: { certification: { select: { price: true } }, certificate: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const requiredCourseStatus = await this.computeRequiredCourseStatus(enrollment);
    const courseCompletion = enrollment.progress_percentage === 100
      && requiredCourseStatus.every((c) => c.completed || c.waived);

    const passedAttempt = await this.prisma.examAttempt.findFirst({
      where: { enrollment_id: enrollmentId, status: "passed" },
      orderBy: { submitted_at: "desc" },
    });
    const examPassed = !!passedAttempt;
    const examExempt = enrollment.exam_exempt;

    let examStatus: "required" | "passed" | "failed" | "exempt";
    if (examExempt) examStatus = "exempt";
    else if (examPassed) examStatus = "passed";
    else {
      const failedAttempt = await this.prisma.examAttempt.findFirst({
        where: { enrollment_id: enrollmentId, status: "failed" },
      });
      examStatus = failedAttempt ? "failed" : "required";
    }

    const feeWaived = enrollment.certification_fee_waived;
    const certFree = Number(enrollment.certification.price) <= 0;
    const feePaid = enrollment.certification_payment_status === "succeeded" || certFree;

    const certificateIssued = !!enrollment.certificate;

    const blockingReasons: string[] = [];
    if (!courseCompletion) blockingReasons.push("Required course(s) not yet completed");
    if (!(examExempt || examPassed)) blockingReasons.push("Examination not yet passed or exempted");
    if (!(feeWaived || feePaid)) {
      blockingReasons.push(
        enrollment.certification_payment_status === "failed"
          ? "Certification payment failed"
          : "Certification fee not yet paid or waived",
      );
    }
    if (certificateIssued) blockingReasons.push("Certificate already issued");

    return {
      course_completion: courseCompletion,
      exam_exempt: examExempt,
      exam_exempt_reason: enrollment.exam_exempt_reason,
      exam_passed: examPassed,
      exam_status: examStatus,
      // The real score a passed attempt earned, if any — used by
      // tryAutoIssue so a certificate issued because the FEE was the last
      // thing to clear still records the student's actual exam score
      // instead of overwriting it with null.
      passed_exam_score: passedAttempt?.score_percentage != null ? Number(passedAttempt.score_percentage) : null,
      fee_waived: feeWaived,
      fee_waived_reason: enrollment.certification_fee_waived_reason,
      fee_paid: feePaid,
      certification_payment_status: certFree ? "succeeded" : enrollment.certification_payment_status,
      certificate_issued: certificateIssued,
      // What is behind "Required course(s) not yet completed", so the admin
      // doesn't have to dig: each required course still blocking (not done,
      // not waived), and the certification's own content progress, which
      // must also reach 100%.
      incomplete_required_courses: requiredCourseStatus
        .filter((c) => !c.completed && !c.waived)
        .map((c) => ({
          course_id: c.course_id,
          course_title: c.course_title,
          course_status: c.course_status,
          is_free: c.is_free,
          purchased: c.purchased,
        })),
      content_progress: enrollment.progress_percentage,
      eligible_to_issue: courseCompletion && (examExempt || examPassed) && (feeWaived || feePaid) && !certificateIssued,
      blocking_reasons: blockingReasons,
    };
  }

  // The single funnel every automatic issuance path goes through. Never
  // throws — an ineligible attempt (e.g. a passed exam with the certification
  // fee still unpaid under Pricing Model B) is a normal, reachable state,
  // not an error, so this just quietly does nothing and returns null.
  //
  // examScore is optional: pass it explicitly right after an exam
  // submission (the caller has the freshest score in hand); omit it when
  // calling from an exemption/waiver/payment action, where this method looks
  // up the real passed-attempt score itself so a certificate issued because
  // the FEE was the last piece to clear doesn't overwrite a real exam score
  // with null.
  async tryAutoIssue(enrollmentId: string, examScore?: number | null) {
    const eligibility = await this.getEligibility(enrollmentId);
    if (!eligibility.eligible_to_issue) return null;
    const scoreToRecord = examScore !== undefined ? examScore : eligibility.passed_exam_score;
    return this.issue(enrollmentId, scoreToRecord);
  }

  // super_admin-only escape hatch that bypasses the eligibility engine
  // entirely — always logged under a distinctly-named action so it is never
  // confused with a normal, eligibility-gated issuance.
  async forceIssue(enrollmentId: string, adminUserId: string, reason: string) {
    if (!reason?.trim()) throw new BadRequestException("A reason is required to force-issue a certificate");
    const certificate = await this.issue(enrollmentId, null);
    await this.auditLog.log({
      userId: adminUserId, action: "certificate.issued_forced", entityType: "User", entityId: certificate.user_id,
      newValue: { certificate_id: certificate.id, enrollment_id: enrollmentId, reason },
    });
    return certificate;
  }

  // ─── Exam exemption (direct admin grant) ───────────────────────────────

  async grantExamExemption(enrollmentId: string, adminUserId: string, reason: string) {
    if (!reason?.trim()) throw new BadRequestException("A reason is required to grant an exam exemption");
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: { user: { select: { email: true, profile: { select: { first_name: true } } } }, certification: { select: { title: true, acronym: true } } },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const updated = await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { exam_exempt: true, exam_exempt_reason: reason, exam_exempt_by: adminUserId, exam_exempt_at: new Date() },
    });

    await this.auditLog.log({
      userId: adminUserId, action: "enrollment.exam_exemption_granted", entityType: "User", entityId: enrollment.user_id,
      oldValue: { exam_exempt: enrollment.exam_exempt },
      newValue: { exam_exempt: true, reason },
    });

    this.mail.sendExamExemptionGranted({
      to: enrollment.user.email, firstName: enrollment.user.profile?.first_name ?? "there",
      certTitle: enrollment.certification.title, certAcronym: enrollment.certification.acronym, reason,
    }).catch(() => {});

    await this.tryAutoIssue(enrollmentId);
    return updated;
  }

  async revokeExamExemption(enrollmentId: string, adminUserId: string, reason?: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        certificate: true,
        user: { select: { email: true, profile: { select: { first_name: true } } } },
        certification: { select: { title: true, acronym: true } },
      },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (!enrollment.exam_exempt) throw new BadRequestException("This enrollment is not currently exam-exempt");
    // A certificate already issued on the basis of this exemption can't be
    // retroactively invalidated by revoking it — revoke() the certificate
    // itself first if that's genuinely the intent.
    if ((enrollment as any).certificate) {
      throw new BadRequestException("A certificate has already been issued for this enrollment — revoke the certificate first if you need to undo this");
    }

    const updated = await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { exam_exempt: false, exam_exempt_reason: null, exam_exempt_by: null, exam_exempt_at: null },
    });

    await this.auditLog.log({
      userId: adminUserId, action: "enrollment.exam_exemption_revoked", entityType: "User", entityId: enrollment.user_id,
      oldValue: { exam_exempt: true, reason: enrollment.exam_exempt_reason },
      newValue: { exam_exempt: false, revocation_reason: reason },
    });

    this.mail.sendExamExemptionRevoked({
      to: enrollment.user.email, firstName: enrollment.user.profile?.first_name ?? "there",
      certTitle: enrollment.certification.title, certAcronym: enrollment.certification.acronym,
    }).catch(() => {});

    return updated;
  }

  // ─── Certification fee waiver ──────────────────────────────────────────

  async waiveFee(enrollmentId: string, adminUserId: string, reason: string) {
    if (!reason?.trim()) throw new BadRequestException("A reason is required to waive the certification fee");
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: { user: { select: { email: true, profile: { select: { first_name: true } } } }, certification: { select: { title: true, acronym: true } } },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const updated = await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: {
        certification_fee_waived: true, certification_fee_waived_reason: reason,
        certification_fee_waived_by: adminUserId, certification_fee_waived_at: new Date(),
      },
    });

    await this.auditLog.log({
      userId: adminUserId, action: "enrollment.fee_waived", entityType: "User", entityId: enrollment.user_id,
      oldValue: { certification_fee_waived: enrollment.certification_fee_waived },
      newValue: { certification_fee_waived: true, reason },
    });

    this.mail.sendCertificationFeeWaived({
      to: enrollment.user.email, firstName: enrollment.user.profile?.first_name ?? "there",
      certTitle: enrollment.certification.title, certAcronym: enrollment.certification.acronym, reason,
    }).catch(() => {});

    await this.tryAutoIssue(enrollmentId);
    return updated;
  }

  async unwaiveFee(enrollmentId: string, adminUserId: string, reason?: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        certificate: true,
        user: { select: { email: true, profile: { select: { first_name: true } } } },
        certification: { select: { title: true, acronym: true } },
      },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (!enrollment.certification_fee_waived) throw new BadRequestException("This enrollment's certification fee is not currently waived");
    if ((enrollment as any).certificate) {
      throw new BadRequestException("A certificate has already been issued for this enrollment — revoke the certificate first if you need to undo this");
    }

    const updated = await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: {
        certification_fee_waived: false, certification_fee_waived_reason: null,
        certification_fee_waived_by: null, certification_fee_waived_at: null,
      },
    });

    await this.auditLog.log({
      userId: adminUserId, action: "enrollment.fee_unwaived", entityType: "User", entityId: enrollment.user_id,
      oldValue: { certification_fee_waived: true, reason: enrollment.certification_fee_waived_reason },
      newValue: { certification_fee_waived: false, revocation_reason: reason },
    });

    this.mail.sendCertificationFeeWaiverRemoved({
      to: enrollment.user.email, firstName: enrollment.user.profile?.first_name ?? "there",
      certTitle: enrollment.certification.title, certAcronym: enrollment.certification.acronym,
    }).catch(() => {});

    return updated;
  }

  // ─── Manual payment marking ─────────────────────────────────────────────

  async markCertificationPaid(enrollmentId: string, adminUserId: string, reason?: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        user: { select: { email: true, profile: { select: { first_name: true } } } },
        certification: { select: { price: true, title: true, acronym: true } },
      },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const [updated] = await this.prisma.$transaction([
      this.prisma.enrollment.update({
        where: { id: enrollmentId },
        data: {
          certification_payment_status: "succeeded", certification_paid_at: new Date(),
          certification_marked_paid_by: adminUserId,
        },
      }),
      this.prisma.payment.create({
        data: {
          user_id: enrollment.user_id,
          type: "enrollment",
          status: "succeeded",
          amount: enrollment.certification.price,
          description: `Manually marked paid by admin — ${enrollment.certification.title}${reason ? ` (${reason})` : ""}`,
          succeeded_at: new Date(),
        },
      }),
    ]);

    await this.auditLog.log({
      userId: adminUserId, action: "enrollment.marked_paid", entityType: "User", entityId: enrollment.user_id,
      oldValue: { certification_payment_status: enrollment.certification_payment_status },
      newValue: { certification_payment_status: "succeeded", reason },
    });

    this.mail.sendCertificationPaymentMarkedPaid({
      to: enrollment.user.email, firstName: enrollment.user.profile?.first_name ?? "there",
      certTitle: enrollment.certification.title, certAcronym: enrollment.certification.acronym,
    }).catch(() => {});

    await this.tryAutoIssue(enrollmentId);
    return updated;
  }

  async adminGetEnrollments({ page = 1, limit = 20 }: { page: number; limit: number }) {
    const skip = (page - 1) * limit;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.enrollment.findMany({
        include: {
          user: {
            select: {
              id: true, email: true,
              profile: { select: { first_name: true, last_name: true, avatar_url: true } },
            },
          },
          certification: { select: { id: true, acronym: true, title: true } },
          certificate: {
            select: {
              id: true,
              certificate_number: true,
              exam_score: true,
              issued_at: true,
              expires_at: true,
              status: true,
            },
          },
          exam_attempts: {
            select: { id: true, status: true, score_percentage: true, submitted_at: true, passed: true },
            orderBy: { started_at: "desc" },
            take: 1,
          },
          application: {
            select: { id: true, status: true, amount_paid: true, payment_status: true },
          },
        },
        skip,
        take: limit,
        orderBy: { enrolled_at: "desc" },
      }),
      this.prisma.enrollment.count(),
    ]);

    return { data: items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async fail(enrollmentId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({ where: { id: enrollmentId } });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (enrollment.status === "completed") throw new BadRequestException("Cannot fail a completed enrollment");

    return this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { status: "suspended" },
    });
  }

  async revoke(certificateId: string, actorUserId?: string) {
    const cert = await this.prisma.certificate.findUnique({
      where: { id: certificateId },
      include: { user: { select: { email: true, profile: { select: { first_name: true } } } } },
    });
    if (!cert) throw new NotFoundException("Certificate not found");
    if (cert.status === "revoked") throw new BadRequestException("Certificate is already revoked");

    const updated = await this.prisma.certificate.update({
      where: { id: certificateId },
      data: { status: "revoked" },
    });

    this.mail.sendCertificateRevoked({
      to: (cert as any).user.email,
      firstName: (cert as any).user.profile?.first_name ?? "there",
      certTitle: cert.certification_title,
      certAcronym: cert.certification_acronym,
      certNumber: cert.certificate_number,
    }).catch(() => {});

    await this.auditLog.log({
      userId: actorUserId, action: "certificate.revoked", entityType: "User", entityId: cert.user_id,
      oldValue: { certificate_id: cert.id, certificate_number: cert.certificate_number, status: cert.status },
    });

    return updated;
  }

  async resetToEnrolled(enrollmentId: string, actorUserId?: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: { certificate: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (enrollment.status !== "completed") throw new BadRequestException("Enrollment is not completed");

    await this.prisma.$transaction(async (tx) => {
      await tx.enrollment.update({
        where: { id: enrollmentId },
        data: { status: "active", completed_at: null },
      });
      if ((enrollment as any).certificate?.status === "active") {
        await tx.certificate.update({
          where: { id: (enrollment as any).certificate.id },
          data: { status: "revoked" },
        });
      }
    });

    await this.auditLog.log({
      userId: actorUserId, action: "certificate.reset_to_enrolled", entityType: "User", entityId: enrollment.user_id,
      oldValue: { enrollment_id: enrollmentId, status: enrollment.status, certificate_id: (enrollment as any).certificate?.id ?? null },
      newValue: { status: "active" },
    });

    return { message: "Enrollment reset to active — student can rebook the exam" };
  }

  async resetToStep(enrollmentId: string, step: 1 | 2 | 3 | 4) {
    const enrollment = await this.prisma.enrollment.findUnique({ where: { id: enrollmentId } });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const cert = await this.prisma.certificate.findFirst({ where: { enrollment_id: enrollmentId } });

    let application = await this.prisma.application.findFirst({
      where: { user_id: enrollment.user_id, certification_id: enrollment.certification_id },
      orderBy: { created_at: "desc" },
    });

    // For step 1/2 with no application (cart-enrolled student), fetch user info to create one
    let userForApp: { email: string; profile: { first_name: string | null; last_name: string | null } | null } | null = null;
    if (!application && (step === 1 || step === 2)) {
      userForApp = await this.prisma.user.findUnique({
        where: { id: enrollment.user_id },
        include: { profile: { select: { first_name: true, last_name: true } } },
      }) as any;
    }

    await this.prisma.$transaction(async (tx) => {
      // Always revoke an active certificate
      if (cert?.status === "active") {
        await tx.certificate.update({ where: { id: cert.id }, data: { status: "revoked" } });
      }

      // Steps 1–3: cancel bookings and wipe exam attempts
      if (step <= 3) {
        await (tx as any).examBooking.updateMany({
          where: { enrollment_id: enrollmentId, status: "confirmed" },
          data: { status: "cancelled", cancelled_at: new Date() },
        });
        await tx.examAttempt.deleteMany({ where: { enrollment_id: enrollmentId } });
      }

      // Set enrollment status
      if (step === 4) {
        await tx.enrollment.update({ where: { id: enrollmentId }, data: { status: "completed" } });
      } else if (step === 3) {
        await tx.enrollment.update({
          where: { id: enrollmentId },
          data: { status: "active", completed_at: null },
        });
      } else {
        const targetStatus = step === 1 ? ApplicationStatus.pending_payment : ApplicationStatus.pending_review;

        // Steps 1–2 suspend the enrollment itself — it's no longer a
        // confirmed/paying student, so clear coursework progress too. A
        // future re-approval should start the enrollment fresh rather than
        // resuming with stale grades from a suspended enrollment period.
        await tx.lessonProgress.deleteMany({ where: { enrollment_id: enrollmentId } });
        await tx.assignmentSubmission.deleteMany({ where: { enrollment_id: enrollmentId } });

        if (!application && userForApp) {
          // Student was enrolled via cart with no application — create a synthetic one
          const fullName = userForApp.profile
            ? `${userForApp.profile.first_name ?? ""} ${userForApp.profile.last_name ?? ""}`.trim()
            : (userForApp.email ?? "");
          application = await tx.application.create({
            data: {
              user_id: enrollment.user_id,
              certification_id: enrollment.certification_id,
              status: targetStatus,
              full_name: fullName || userForApp.email,
              email: userForApp.email,
            },
          });
          // Link enrollment to the newly created application
          await tx.enrollment.update({
            where: { id: enrollmentId },
            data: { status: "suspended", completed_at: null, progress_percentage: 0, application_id: application.id },
          });
        } else {
          await tx.enrollment.update({
            where: { id: enrollmentId },
            data: { status: "suspended", completed_at: null, progress_percentage: 0 },
          });
          if (application) {
            await tx.application.update({
              where: { id: application.id },
              data: {
                status: targetStatus,
                ...(step === 1 ? { reviewed_by: null, reviewed_at: null, rejection_reason: null } : {}),
              },
            });
          }
        }
      }
    });

    return { message: `Student progress reset to step ${step}` };
  }

  async reactivate(certificateId: string) {
    const cert = await this.prisma.certificate.findUnique({ where: { id: certificateId } });
    if (!cert) throw new NotFoundException("Certificate not found");
    if (cert.status !== "revoked") throw new BadRequestException("Certificate is not revoked");

    return this.prisma.certificate.update({
      where: { id: certificateId },
      data: { status: "active" },
    });
  }

  async getAll({ page = 1, limit = 20 }: { page: number; limit: number }) {
    const skip = (page - 1) * limit;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.certificate.findMany({
        include: {
          user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
          certification: { select: { acronym: true, title: true } },
        },
        skip,
        take: limit,
        orderBy: { issued_at: "desc" },
      }),
      this.prisma.certificate.count(),
    ]);
    return { data: items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  // ─── Exam-prerequisite waivers (admin) ────────────────────────────────
  // Lets an admin exempt one student from having to purchase/complete
  // specific required courses before booking this certification's exam —
  // see EnrollmentCourseWaiver and ExamsService.startExam's use of
  // PrepCoursesService.getIncompleteRequiredCourses.

  async getRequiredCourseWaivers(enrollmentId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { id: true, user_id: true, certification_id: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    return this.computeRequiredCourseStatus(enrollment);
  }

  // Same status computation as the admin view, but scoped to the requesting
  // student's own enrollment — used to drive the "Complete Courses" step on
  // the student portal's certificate page.
  async getMyRequiredCourses(enrollmentId: string, userId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { id: true, user_id: true, certification_id: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (enrollment.user_id !== userId) throw new ForbiddenException("Not your enrollment");
    return this.computeRequiredCourseStatus(enrollment);
  }

  private async computeRequiredCourseStatus(enrollment: { id: string; user_id: string; certification_id: string }) {
    const enrollmentId = enrollment.id;
    const required = await this.prisma.courseCertRecommendation.findMany({
      where: { certification_id: enrollment.certification_id, is_required: true },
      include: { course: { select: { id: true, title: true, slug: true, status: true } } },
    });
    if (!required.length) return [];

    const waivers = await this.prisma.enrollmentCourseWaiver.findMany({
      where: { enrollment_id: enrollmentId },
      include: {
        waived_by_user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
      },
    });
    const waiverByCourse = new Map(waivers.map((w) => [w.course_id, w]));

    return Promise.all(
      required.map(async (r) => {
        // Same rule as the exam-booking gate — see required-course-progress.ts.
        const { purchased, completed } = await requiredCourseStatus(this.prisma, enrollment.user_id, r.course_id, r.is_free);
        const waiver = waiverByCourse.get(r.course_id);
        return {
          course_id: r.course_id,
          course_title: r.course.title,
          course_slug: r.course.slug,
          // draft/archived — lets the admin see a requirement the student
          // can't act on (an unreleased course, or a paid one that can no
          // longer be bought) and waive it or restore the course.
          course_status: r.course.status,
          is_free: r.is_free,
          purchased,
          completed,
          waived: !!waiver,
          waiver: waiver
            ? { reason: waiver.reason, waived_at: waiver.waived_at, waived_by: waiver.waived_by_user }
            : null,
        };
      }),
    );
  }

  private async assertRequiredCourse(certificationId: string, courseId: string) {
    const rec = await this.prisma.courseCertRecommendation.findFirst({
      where: { certification_id: certificationId, course_id: courseId, is_required: true },
    });
    if (!rec) throw new BadRequestException("This course is not a required course for this certification");
  }

  async setCourseWaiver(enrollmentId: string, courseId: string, adminUserId: string, reason?: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        certification_id: true,
        certification: { select: { title: true } },
        user: { select: { email: true, profile: { select: { first_name: true } } } },
      },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    await this.assertRequiredCourse(enrollment.certification_id, courseId);

    const waiver = await this.prisma.enrollmentCourseWaiver.upsert({
      where: { enrollment_id_course_id: { enrollment_id: enrollmentId, course_id: courseId } },
      create: { enrollment_id: enrollmentId, course_id: courseId, reason, waived_by: adminUserId },
      update: { reason, waived_by: adminUserId, waived_at: new Date() },
    });

    const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { title: true } });
    this.mail.sendCourseWaiverGranted({
      to: enrollment.user.email, firstName: enrollment.user.profile?.first_name ?? "there",
      courseTitle: course?.title ?? "a required course", certTitle: enrollment.certification.title, reason,
    }).catch(() => {});

    return waiver;
  }

  async removeCourseWaiver(enrollmentId: string, courseId: string, actorUserId?: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { user_id: true },
    });
    await this.prisma.enrollmentCourseWaiver.deleteMany({
      where: { enrollment_id: enrollmentId, course_id: courseId },
    });
    if (enrollment) {
      await this.auditLog.log({
        userId: actorUserId, action: "certificate.course_waiver_removed", entityType: "User", entityId: enrollment.user_id,
        oldValue: { enrollment_id: enrollmentId, course_id: courseId },
      });
    }
    return { message: "Exemption removed" };
  }

  async waiveAllRequiredCourses(enrollmentId: string, adminUserId: string, reason?: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        certification_id: true,
        certification: { select: { title: true } },
        user: { select: { email: true, profile: { select: { first_name: true } } } },
      },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const required = await this.prisma.courseCertRecommendation.findMany({
      where: { certification_id: enrollment.certification_id, is_required: true },
      select: { course_id: true, course: { select: { title: true } } },
    });
    if (!required.length) return { message: "No required courses on this certification" };

    await this.prisma.$transaction(
      required.map((r) =>
        this.prisma.enrollmentCourseWaiver.upsert({
          where: { enrollment_id_course_id: { enrollment_id: enrollmentId, course_id: r.course_id } },
          create: { enrollment_id: enrollmentId, course_id: r.course_id, reason, waived_by: adminUserId },
          update: { reason, waived_by: adminUserId, waived_at: new Date() },
        }),
      ),
    );

    for (const r of required) {
      this.mail.sendCourseWaiverGranted({
        to: enrollment.user.email, firstName: enrollment.user.profile?.first_name ?? "there",
        courseTitle: r.course.title, certTitle: enrollment.certification.title, reason,
      }).catch(() => {});
    }

    return { message: `Exempted ${required.length} required course(s)` };
  }
}
