import { Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AsyncLocalStorage } from "node:async_hooks";
import { Resend } from "resend";
import { SiteSettingsService } from "../site-settings/site-settings.service";
import { PrismaService } from "../prisma/prisma.service";

// Which send method (email type) is running, so send() can record it in
// the email log without every method having to pass it along.
const emailTemplate = new AsyncLocalStorage<string>();

/** "sendApplicationCvRequested" -> "application_cv_requested" */
export function emailTypeFromMethod(name: string): string {
  return name.replace(/^send/, "").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

export interface TemplateDefault {
  key: string;
  name: string;
  defaultSubject: string;
  variables: string[];
  defaultBody: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly envResend: Resend | null;
  private readonly envFrom: string;
  private readonly frontendUrl: string;
  private readonly professorUrl: string;
  private readonly examAdminUrl: string;
  private readonly supportEmail: string;

  constructor(
    private config: ConfigService,
    private settings: SiteSettingsService,
    @Optional() private prisma?: PrismaService,
  ) {
    // Every public sendXxx method runs with its email type in context; see
    // emailTemplate above and logEmail below.
    const proto = Object.getPrototypeOf(this);
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (!/^send[A-Z]/.test(name) || name === "sendTestEmail") continue;
      const fn = (this as any)[name];
      if (typeof fn !== "function") continue;
      const type = emailTypeFromMethod(name);
      (this as any)[name] = (...args: any[]) => emailTemplate.run(type, () => fn.apply(this, args));
    }

    const apiKey = config.get<string>("RESEND_API_KEY");
    this.envResend = apiKey ? new Resend(apiKey) : null;
    const fromName = config.get<string>("EMAIL_FROM_NAME", "Professional Artificial Intelligence Institute");
    const fromAddr = config.get<string>("EMAIL_FROM", "noreply@paii.ca");
    this.envFrom = `${fromName} <${fromAddr}>`;
    if (!config.get<string>("FRONTEND_URL") && config.get<string>("NODE_ENV") === "production") {
      this.logger.error("FRONTEND_URL is not set in production — email links will point at localhost.");
    }
    this.frontendUrl = config.get<string>("FRONTEND_URL", "http://localhost:3001");
    this.professorUrl = config.get<string>("PROFESSOR_URL", "https://professors.paii.ca");
    this.examAdminUrl = config.get<string>("EXAM_ADMIN_URL", "https://exam-admin.paii.ca");
    this.supportEmail = config.get<string>("SUPPORT_EMAIL", "support@paii.ca");
  }

  // Resolve Resend client and from address — env takes priority, then site settings
  private async resolveClient(): Promise<{ resend: Resend; from: string } | null> {
    if (this.envResend) return { resend: this.envResend, from: this.envFrom };
    const all = await this.settings.getAll();
    const key = all["resend_api_key"];
    if (!key) return null;
    const fromName = all["email_from_name"] || "Professional Artificial Intelligence Institute";
    const fromAddr = all["email_from"]      || "noreply@paii.ca";
    return { resend: new Resend(key), from: `${fromName} <${fromAddr}>` };
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  private async tpl(key: string): Promise<{ subject: string | null; enabled: boolean; html: string | null }> {
    const all = await this.settings.getAll();
    return {
      subject: all[`email_tpl_${key}_subject`] || null,
      enabled: all[`email_tpl_${key}_enabled`] !== "false",
      html: all[`email_tpl_${key}_html`] || null,
    };
  }

  private applyVars(template: string, vars: Record<string, string>): string {
    return Object.entries(vars).reduce(
      (html, [k, v]) => html.replace(new RegExp(`{{${k}}}`, "g"), v),
      template,
    );
  }

  private async send(opts: { to: string; subject: string; html: string; replyTo?: string }): Promise<{ sent: boolean; reason?: string }> {
    const client = await this.resolveClient();
    if (!client) {
      this.logger.warn(`[Mail skipped — no RESEND_API_KEY] To: ${opts.to} | ${opts.subject}`);
      return { sent: false, reason: "No Resend API key configured (env or site settings)" };
    }
    try {
      const res: any = await client.resend.emails.send({ from: client.from, ...opts });
      // Resend reports some failures (bad address, unverified domain) in
      // the result rather than by throwing.
      if (res?.error) throw new Error(res.error.message ?? String(res.error));
      this.logger.log(`Email sent to ${opts.to}: ${opts.subject}`);
      void this.logEmail(opts, "sent", null, res?.data?.id ?? null);
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Failed to send email to ${opts.to}: ${err?.message}`);
      void this.logEmail(opts, "failed", err?.message ?? "Unknown error", null);
      return { sent: false, reason: err?.message ?? "Unknown error" };
    }
  }

  // The email log behind the student profile's Communications tab.
  // Recipient, type, subject and outcome only, never the body. Never lets a
  // logging problem affect sending.
  private async logEmail(
    opts: { to: string; subject: string },
    status: "sent" | "failed",
    error: string | null,
    providerMessageId: string | null,
  ) {
    if (!this.prisma) return;
    try {
      const to = String(opts.to ?? "").trim().toLowerCase();
      const user = to
        ? await this.prisma.user.findFirst({ where: { email: { equals: to, mode: "insensitive" } }, select: { id: true } })
        : null;
      await this.prisma.emailLog.create({
        data: {
          user_id: user?.id ?? null,
          to_email: to,
          template: emailTemplate.getStore() ?? null,
          subject: String(opts.subject ?? "").slice(0, 500),
          status,
          error: error ? error.slice(0, 1000) : null,
          provider_message_id: providerMessageId,
        },
      });
    } catch (e: any) {
      this.logger.warn(`Could not record email to ${opts.to} in the email log: ${e?.message}`);
    }
  }

  // ─── Send methods ─────────────────────────────────────────────────────────────

  // Sent from the public /support page — no template lookup (support requests
  // aren't customizable copy like the transactional emails below), always
  // goes to the fixed support inbox, reply-to set to the submitter so the
  // support team can just hit reply.
  async sendSupportRequest(opts: { name: string; email: string; subject: string; message: string }) {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = await this.wrapper(`
      <p style="margin:0 0 20px;font-size:22px;font-weight:900;color:#0f172a">New Support Request</p>
      <table cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;color:#334155;margin-bottom:20px">
        <tr><td style="padding:4px 0;width:80px;color:#94a3b8">From</td><td style="padding:4px 0">${esc(opts.name)} &lt;${esc(opts.email)}&gt;</td></tr>
        <tr><td style="padding:4px 0;color:#94a3b8">Subject</td><td style="padding:4px 0">${esc(opts.subject)}</td></tr>
      </table>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;white-space:pre-wrap;font-size:14px;line-height:1.6;color:#0f172a">${esc(opts.message)}</div>
    `);
    return this.send({
      to: this.supportEmail,
      subject: `[Support] ${opts.subject}`,
      html,
      replyTo: opts.email,
    });
  }

  async sendVerificationEmail(to: string, firstName: string, token: string, baseUrl?: string) {
    const { subject, enabled, html: customHtml } = await this.tpl("verification");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${baseUrl ?? this.frontendUrl}/verify-email?token=${token}`;
    const html = customHtml
      ? this.applyVars(customHtml, { firstName, link })
      : await this.wrapper(this.verificationBody(firstName, link));
    return this.send({ to, subject: subject ?? "Verify your PAII email address", html });
  }

  async sendPasswordResetEmail(to: string, firstName: string, token: string, baseUrl?: string) {
    const { subject, enabled, html: customHtml } = await this.tpl("reset");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${baseUrl ?? this.frontendUrl}/reset-password?token=${token}`;
    const html = customHtml
      ? this.applyVars(customHtml, { firstName, link })
      : await this.wrapper(this.resetBody(firstName, link));
    return this.send({ to, subject: subject ?? "Reset your PAII password", html });
  }

  // Fired from UsersService.changeRole/bulkChangeRole only on the actual
  // transition into professor — not on every unrelated edit while someone
  // already holds the role. Unlike sendEmployeeInvite, this is always an
  // existing account, so it links straight to login rather than a
  // password-setup token.
  async sendProfessorGranted(opts: { to: string; firstName: string; baseUrl?: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("professor_granted");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    // Professors sign in at professors.paii.ca, a separate app from the
    // student frontend this.frontendUrl points at.
    const link = `${opts.baseUrl ?? this.professorUrl}/login`;
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, link })
      : await this.wrapper(this.professorGrantedBody(opts.firstName, link));
    return this.send({ to: opts.to, subject: subject ?? "You've been granted Professor access on PAII", html });
  }

  async sendCourseApproved(opts: { to: string; firstName: string; courseTitle: string; baseUrl?: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("course_approved");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${opts.baseUrl ?? this.professorUrl}/courses`;
    const resolvedSubject = (subject ?? "Your course was approved: {courseTitle}").replace("{courseTitle}", opts.courseTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, courseTitle: opts.courseTitle, link })
      : await this.wrapper(this.courseApprovedBody(opts.firstName, opts.courseTitle, link));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendCourseRejected(opts: { to: string; firstName: string; courseTitle: string; reason: string; baseUrl?: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("course_rejected");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${opts.baseUrl ?? this.professorUrl}/courses`;
    const resolvedSubject = (subject ?? "Your course needs changes: {courseTitle}").replace("{courseTitle}", opts.courseTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, courseTitle: opts.courseTitle, reason: opts.reason, link })
      : await this.wrapper(this.courseRejectedBody(opts.firstName, opts.courseTitle, opts.reason, link));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // Reuses the same underlying set-a-password token mechanism as
  // sendPasswordResetEmail — the invited employee logs into the same
  // student frontend everyone else uses (org-portal is only for the org
  // admin), just with different copy explaining who invited them and why.
  async sendEmployeeInvite(opts: {
    to: string; firstName: string; orgName: string; certTitles: string[]; token: string; baseUrl?: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("employee_invite");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${opts.baseUrl ?? this.frontendUrl}/reset-password?token=${opts.token}`;
    const resolvedSubject = (subject ?? "You've been invited to PAII by {orgName}").replace("{orgName}", opts.orgName);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, orgName: opts.orgName, certTitles: opts.certTitles.join(", "), link })
      : await this.wrapper(this.employeeInviteBody(opts.firstName, opts.orgName, opts.certTitles, link));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // Same set-a-password token mechanism as sendEmployeeInvite, for a
  // professor adding a brand-new student to their roster (not yet
  // inviting them to a specific course — that's sendCourseInvitation).
  async sendStudentInvite(opts: {
    to: string; firstName: string; professorName: string; token: string; baseUrl?: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("student_invite");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${opts.baseUrl ?? this.frontendUrl}/reset-password?token=${opts.token}`;
    const resolvedSubject = (subject ?? "{professorName} invited you to PAII").replace("{professorName}", opts.professorName);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, professorName: opts.professorName, link })
      : await this.wrapper(this.studentInviteBody(opts.firstName, opts.professorName, link));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // For a student who already has a PAII account being invited to a
  // specific course — no token/password-setup, just a link to sign in.
  async sendCourseInvitation(opts: {
    to: string; firstName: string; professorName: string; courseTitle: string; isPaid: boolean; isRecommendation?: boolean; baseUrl?: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("course_invitation");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${opts.baseUrl ?? this.frontendUrl}/dashboard`;
    const resolvedSubject = (subject ?? (opts.isRecommendation ? "Course recommendation: {courseTitle}" : "New course invitation: {courseTitle}")).replace("{courseTitle}", opts.courseTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, professorName: opts.professorName, courseTitle: opts.courseTitle, link })
      : await this.wrapper(this.courseInvitationBody(opts.firstName, opts.professorName, opts.courseTitle, opts.isPaid, !!opts.isRecommendation, link));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // Certification recommendations have no accept/reject/checkout action —
  // the student still has to independently complete the admin-reviewed
  // Application flow, so this just points them at the certifications list
  // in their own portal (same link convention certificate-renewal emails
  // in this file already use).
  async sendCertificationRecommendation(opts: {
    to: string; firstName: string; professorName: string; certTitle: string; certSlug: string; baseUrl?: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certification_recommendation");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${opts.baseUrl ?? this.frontendUrl}/certifications`;
    const resolvedSubject = (subject ?? "Certification recommendation: {certTitle}").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, professorName: opts.professorName, certTitle: opts.certTitle, link })
      : await this.wrapper(this.certificationRecommendationBody(opts.firstName, opts.professorName, opts.certTitle, link));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // Same reasoning as sendCertificationRecommendation: a Program
  // recommendation is purely informational (no accept/reject), so this just
  // points the student at their own My Programs list to browse and enroll.
  async sendProgramRecommendation(opts: {
    to: string; firstName: string; professorName: string; programTitle: string; baseUrl?: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("program_recommendation");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const link = `${opts.baseUrl ?? this.frontendUrl}/programs`;
    const resolvedSubject = (subject ?? "Program recommendation: {programTitle}").replace("{programTitle}", opts.programTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, professorName: opts.professorName, programTitle: opts.programTitle, link })
      : await this.wrapper(this.programRecommendationBody(opts.firstName, opts.professorName, opts.programTitle, link));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendPurchaseConfirmation(opts: {
    to: string; firstName: string; itemName: string;
    amount: number; currency: string; receiptUrl: string | null;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("purchase");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Payment confirmed — {item}").replace("{item}", opts.itemName);
    const formatted = new Intl.NumberFormat("en-US", { style: "currency", currency: opts.currency.toUpperCase() }).format(opts.amount);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, itemName: opts.itemName, amount: formatted, receiptLink: opts.receiptUrl ?? "#" })
      : await this.wrapper(this.purchaseBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendFreeEnrollmentConfirmation(opts: {
    to: string; firstName: string; itemName: string; type: "course" | "certification";
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("free_enrollment");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    // Certification purchases never auto-enroll — they submit an Application
    // for admin review, so the subject/body must not claim "enrolled" (the
    // admin-editable custom template is trusted as-is; only the built-in
    // default branches by type).
    const defaultSubject = opts.type === "certification" ? "Application submitted — {item}" : "You're enrolled — {item}";
    const resolvedSubject = (subject ?? defaultSubject).replace("{item}", opts.itemName);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, itemName: opts.itemName })
      : await this.wrapper(this.freeEnrollmentBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendCertificateIssued(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string;
    certNumber: string; expiresAt: Date; verificationUrl: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certificate");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Congratulations — You've earned your {acronym} certificate!").replace("{acronym}", opts.certAcronym);
    const expiresAtStr = opts.expiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym,
          certNumber: opts.certNumber, expiresAt: expiresAtStr, verificationUrl: opts.verificationUrl,
        })
      : await this.wrapper(this.certificateBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendExamBooked(opts: {
    to: string; firstName: string; certTitle: string;
    sessionTitle: string; examDate: string; meetingLink: string | null;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_booked");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Exam booked — {certTitle}").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, sessionTitle: opts.sessionTitle,
          examDate: opts.examDate, meetingLink: opts.meetingLink ?? "See your portal for details",
        })
      : await this.wrapper(this.examBookedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendExamReminder(opts: {
    to: string; firstName: string; certTitle: string;
    sessionTitle: string; examDate: string; meetingLink: string | null;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_reminder");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Reminder: Your {certTitle} exam is tomorrow").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, sessionTitle: opts.sessionTitle,
          examDate: opts.examDate, meetingLink: opts.meetingLink ?? "See your portal for details",
        })
      : await this.wrapper(this.examReminderBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendExamPassed(opts: {
    to: string; firstName: string; certTitle: string; score: number;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_passed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "You passed your {certTitle} exam!").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, score: `${opts.score}%` })
      : await this.wrapper(this.examPassedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendExamFailed(opts: {
    to: string; firstName: string; certTitle: string; score: number; attemptsLeft: number;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_failed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Exam result — {certTitle}").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle,
          score: `${opts.score}%`, attemptsLeft: `${opts.attemptsLeft}`,
        })
      : await this.wrapper(this.examFailedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendExamPendingGrading(opts: {
    to: string; firstName: string; certTitle: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_pending_grading");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Exam submitted — {certTitle}").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle })
      : await this.wrapper(this.examPendingGradingBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendExamGraded(opts: {
    to: string; firstName: string; certTitle: string; score: number; passed: boolean; attemptsLeft: number;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_graded");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Your {certTitle} exam has been graded").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle,
          score: `${opts.score}%`, attemptsLeft: `${opts.attemptsLeft}`,
        })
      : await this.wrapper(this.examGradedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // Internal/operational alert, not a student-facing email — sent to a
  // staff-configured address (site_settings key
  // `exam_grading_queue_notification_email`) whenever a structured exam
  // attempt lands in the manual-grading queue, so staff don't have to poll
  // the Grading Queue page to notice new work.
  async sendGradingQueueAlert(opts: {
    to: string; studentName: string; certTitle: string; attemptId: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_grading_queue_alert");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "New exam awaiting grading — {certTitle}").replace("{certTitle}", opts.certTitle);
    const html = customHtml
      ? this.applyVars(customHtml, { studentName: opts.studentName, certTitle: opts.certTitle })
      : await this.wrapper(this.gradingQueueAlertBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendPaymentFailed(opts: {
    to: string; firstName: string; itemName: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("payment_failed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Payment failed — {item}").replace("{item}", opts.itemName);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, itemName: opts.itemName })
      : await this.wrapper(this.paymentFailedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendRefundConfirmation(opts: {
    to: string; firstName: string; itemName: string; amount: number; currency: string; accessRevoked: boolean;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("refund");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Your refund for {item} has been processed").replace("{item}", opts.itemName);
    const formatted = new Intl.NumberFormat("en-US", { style: "currency", currency: opts.currency.toUpperCase() }).format(opts.amount);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, itemName: opts.itemName, amount: formatted,
          accessNote: opts.accessRevoked ? "Your access to this item has been removed." : "",
        })
      : await this.wrapper(this.refundBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendCertificateRevoked(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string; certNumber: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certificate_revoked");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Important: Your {acronym} certificate has been revoked").replace("{acronym}", opts.certAcronym);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle,
          certAcronym: opts.certAcronym, certNumber: opts.certNumber,
        })
      : await this.wrapper(this.certificateRevokedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendCertificateRenewed(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string;
    certNumber: string; newExpiresAt: Date; verificationUrl: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certificate_renewed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Your {acronym} certificate has been renewed!").replace("{acronym}", opts.certAcronym);
    const newExpiresAtStr = opts.newExpiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym,
          certNumber: opts.certNumber, newExpiresAt: newExpiresAtStr, verificationUrl: opts.verificationUrl,
        })
      : await this.wrapper(this.certificateRenewedBody({ ...opts, newExpiresAt: opts.newExpiresAt }));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendCertificateExpiringReminder(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string;
    expiresAt: Date; daysRemaining: number; pduEarned: number; pduRequired: number;
    renewalFee: number; renewLink: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certificate_expiring");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Your {acronym} certificate expires in {days} days")
      .replace("{acronym}", opts.certAcronym).replace("{days}", String(opts.daysRemaining));
    const expiresAtStr = opts.expiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym,
          expiresAt: expiresAtStr, daysRemaining: String(opts.daysRemaining),
          pduEarned: String(opts.pduEarned), pduRequired: String(opts.pduRequired),
          renewalFee: opts.renewalFee.toFixed(2), renewLink: opts.renewLink,
        })
      : await this.wrapper(this.certificateExpiringBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendCertificateLapsed(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string;
    expiredAt: Date; contactUrl: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certificate_lapsed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Your {acronym} certificate renewal window has closed").replace("{acronym}", opts.certAcronym);
    const expiredAtStr = opts.expiredAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym,
          expiredAt: expiredAtStr, contactUrl: opts.contactUrl,
        })
      : await this.wrapper(this.certificateLapsedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendRegistrationExpired(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string; enrolledAt: Date; registerUrl?: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("registration_expired");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const registerUrl = opts.registerUrl ?? `${this.frontendUrl}/certifications`;
    const resolvedSubject = (subject ?? "Your {acronym} registration has expired").replace("{acronym}", opts.certAcronym);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym,
          enrolledAt: opts.enrolledAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }),
          registerUrl,
        })
      : await this.wrapper(this.registrationExpiredBody({ ...opts, registerUrl }));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendRetakeExpired(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string; failedAt: Date; registerUrl?: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("retake_expired");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const registerUrl = opts.registerUrl ?? `${this.frontendUrl}/certifications`;
    const resolvedSubject = (subject ?? "Your {acronym} retake window has closed").replace("{acronym}", opts.certAcronym);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym,
          failedAt: opts.failedAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }),
          registerUrl,
        })
      : await this.wrapper(this.retakeExpiredBody({ ...opts, registerUrl }));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendApplicationApproved(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("application_approved");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Your {acronym} application has been approved!").replace("{acronym}", opts.certAcronym);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym })
      : await this.wrapper(this.applicationApprovedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // Sent when an admin asks an applicant for documents (for example a missing
  // CV). The admin's own message is the heart of the email, escaped and shown
  // with its line breaks.
  async sendApplicationDocumentsRequested(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string; message: string; certificationId: string;
  }) {
    const uploadUrl = `${this.frontendUrl}/certificates/${opts.certificationId}`;
    const { subject, enabled, html: customHtml } = await this.tpl("application_documents_requested");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Action needed: documents requested for your {acronym} application").replace("{acronym}", opts.certAcronym);
    const message = this.escapeMultiline(opts.message);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: this.escapeMultiline(opts.firstName), certTitle: opts.certTitle, certAcronym: opts.certAcronym, message, uploadUrl })
      : await this.wrapper(this.applicationDocumentsRequestedBody({ ...opts, message, uploadUrl }));
    return this.send({ to: opts.to, subject: resolvedSubject, html, replyTo: this.supportEmail });
  }

  // Sent when an admin asks an applicant specifically for their CV. The
  // admin's note is optional; the email stands on its own without one.
  async sendApplicationCvRequested(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string; message: string; certificationId: string;
  }) {
    const uploadUrl = `${this.frontendUrl}/certificates/${opts.certificationId}`;
    const { subject, enabled, html: customHtml } = await this.tpl("application_cv_requested");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Please upload your CV for your {acronym} application").replace("{acronym}", opts.certAcronym);
    const message = this.escapeMultiline(opts.message);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: this.escapeMultiline(opts.firstName), certTitle: opts.certTitle, certAcronym: opts.certAcronym, message, uploadUrl })
      : await this.wrapper(this.applicationCvRequestedBody({ ...opts, message, uploadUrl }));
    return this.send({ to: opts.to, subject: resolvedSubject, html, replyTo: this.supportEmail });
  }

  private escapeMultiline(s: string): string {
    return String(s ?? "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
      .replace(/\r?\n/g, "<br>");
  }

  async sendTestEmail(to: string) {
    const client = await this.resolveClient();
    if (!client) return { sent: false, reason: "No Resend API key configured (env or site settings)" };
    try {
      await client.resend.emails.send({
        from: client.from,
        to,
        subject: "PAII — Test Email",
        html: await this.wrapper(`
          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Test Email</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your Resend integration is working correctly. Emails will be delivered from <strong>${client.from}</strong>.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px 20px">
            <p style="margin:0;font-size:13px;color:#15803d;font-weight:600">✓ Resend API key is valid and email delivery is active.</p>
          </div>
        `),
      });
      this.logger.log(`Test email sent to ${to}`);
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Test email failed: ${err?.message}`);
      return { sent: false, reason: err?.message ?? "Unknown error" };
    }
  }

  async sendAffiliateInvite(opts: {
    to: string; recipientName: string | undefined;
    senderName: string; inviteLink: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("affiliate_invite");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const firstName = opts.recipientName || "there";
    const html = customHtml
      ? this.applyVars(customHtml, { firstName, senderName: opts.senderName, inviteLink: opts.inviteLink })
      : await this.wrapper(this.affiliateInviteBody(opts.senderName, firstName, opts.inviteLink));
    return this.send({ to: opts.to, subject: subject ?? `${opts.senderName} invited you to join PAII`, html });
  }

  async sendAffiliateApproved(opts: { to: string; firstName: string; referralCode: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("affiliate_approved");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const dashboardLink = this.config.get<string>("AFFILIATE_URL", "https://sales.paii.ca");
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, referralCode: opts.referralCode, dashboardLink })
      : await this.wrapper(this.affiliateApprovedBody(opts.firstName, opts.referralCode, dashboardLink));
    return this.send({ to: opts.to, subject: subject ?? "You're approved as a PAII Sales Rep", html });
  }

  async sendApplicationRejected(opts: {
    to: string; firstName: string; certTitle: string; certAcronym: string; reason: string | null;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("application_rejected");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? "Update on your {acronym} application").replace("{acronym}", opts.certAcronym);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym,
          reason: opts.reason ?? "No reason provided.",
        })
      : await this.wrapper(this.applicationRejectedBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // Institution Academic Cloud applications (separate from the student
  // certification Application model above) — received on submit, and
  // rejected if PAII staff decline it. There's deliberately no separate
  // "approved" email here: adminApproveApplication already sends the
  // owner-invite/password-setup email, which is the actual next action
  // for an approved applicant — a second "congrats" email with no
  // immediate next step would be redundant.
  async sendInstitutionApplicationReceived(opts: { to: string; firstName: string; institutionName: string; referenceNumber: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("institution_application_received");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, institutionName: opts.institutionName, referenceNumber: opts.referenceNumber })
      : await this.wrapper(this.institutionApplicationReceivedBody(opts));
    return this.send({ to: opts.to, subject: subject ?? "We received your Academic Partnerships application", html });
  }

  async sendInstitutionApplicationRejected(opts: { to: string; firstName: string; institutionName: string; reason: string | null }) {
    const { subject, enabled, html: customHtml } = await this.tpl("institution_application_rejected");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, institutionName: opts.institutionName, reason: opts.reason ?? "No reason provided." })
      : await this.wrapper(this.institutionApplicationRejectedBody(opts));
    return this.send({ to: opts.to, subject: subject ?? "Update on your Academic Partnerships application", html });
  }

  async sendInstitutionApplicationApproved(opts: { to: string; firstName: string; institutionName: string; referenceNumber: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("institution_application_approved");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, institutionName: opts.institutionName, referenceNumber: opts.referenceNumber })
      : await this.wrapper(this.institutionApplicationApprovedBody(opts));
    return this.send({ to: opts.to, subject: subject ?? "Your Academic Partnerships application was approved", html });
  }

  async sendInstitutionApplicationInfoRequested(opts: { to: string; firstName: string; institutionName: string; referenceNumber: string; message: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("institution_application_info_requested");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, institutionName: opts.institutionName, referenceNumber: opts.referenceNumber, message: opts.message })
      : await this.wrapper(this.institutionApplicationInfoRequestedBody(opts));
    return this.send({ to: opts.to, subject: subject ?? "A quick question about your Academic Partnerships application", html });
  }

  // Internal ops notification, not applicant-facing — no site-settings
  // template override (that system is for customizing what external
  // recipients see), just a plain fixed-format email to whichever inbox
  // institution_applications_notification_email points at.
  async sendInstitutionApplicationAdminNotification(opts: {
    to: string; institutionName: string; contactName: string; contactEmail: string; referenceNumber: string; partnershipCategory: string | null;
  }) {
    const html = await this.wrapper(`
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">New Academic Partnerships Application</p>
      <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6"><strong>${opts.institutionName}</strong> just applied — reference <strong>${opts.referenceNumber}</strong>.</p>
      <table style="width:100%;font-size:13px;color:#334155;border-collapse:collapse">
        <tr><td style="padding:4px 0;color:#94a3b8">Contact</td><td style="padding:4px 0">${opts.contactName} — ${opts.contactEmail}</td></tr>
        <tr><td style="padding:4px 0;color:#94a3b8">Partnership category</td><td style="padding:4px 0">${opts.partnershipCategory ?? "Not specified"}</td></tr>
      </table>
      <p style="margin:24px 0 0;font-size:13px;color:#64748b;line-height:1.6">Review it in the admin dashboard under Institution Applications.</p>
    `);
    return this.send({ to: opts.to, subject: `New application: ${opts.institutionName} (${opts.referenceNumber})`, html });
  }

  async sendEventRegistrationConfirmed(opts: {
    to: string; name: string; eventTitle: string; eventDate: string; location: string; meetingLink?: string;
    amountPaid?: number; currency?: string; receiptUrl?: string | null;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("event_registered");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? `You're registered — ${opts.eventTitle}`);
    const formattedAmount = opts.amountPaid
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: (opts.currency ?? "usd").toUpperCase() }).format(opts.amountPaid)
      : "";
    const html = customHtml
      ? this.applyVars(customHtml, {
          name: opts.name, eventTitle: opts.eventTitle, eventDate: opts.eventDate,
          location: opts.location, meetingLink: opts.meetingLink ?? "",
          amountPaid: formattedAmount, receiptLink: opts.receiptUrl ?? "#",
        })
      : await this.wrapper(this.eventRegisteredBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  async sendEventAnnouncement(opts: {
    to: string; firstName: string; eventTitle: string; eventDate: string; eventSummary: string; registerUrl: string;
  }) {
    const { subject, enabled, html: customHtml } = await this.tpl("event_announcement");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const resolvedSubject = (subject ?? `New event — ${opts.eventTitle}`);
    const html = customHtml
      ? this.applyVars(customHtml, {
          firstName: opts.firstName, eventTitle: opts.eventTitle, eventDate: opts.eventDate,
          eventSummary: opts.eventSummary, registerUrl: opts.registerUrl,
        })
      : await this.wrapper(this.eventAnnouncementBody(opts));
    return this.send({ to: opts.to, subject: resolvedSubject, html });
  }

  // ─── Certification exemptions & fee waivers ──────────────────────────────────

  async sendExamExemptionGranted(opts: { to: string; firstName: string; certTitle: string; certAcronym: string; reason: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_exemption_granted");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym, reason: opts.reason })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "You're exempt from the exam", tone: "success",
          message: `you've been exempted from the examination requirement for <strong>${opts.certTitle}</strong>.`,
          details: [{ label: "Reason", value: opts.reason }],
          ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Exam exemption granted — ${opts.certAcronym}`, html });
  }

  async sendExamExemptionRevoked(opts: { to: string; firstName: string; certTitle: string; certAcronym: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_exemption_revoked");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Exam exemption update", tone: "warning",
          message: `your previous exam exemption for <strong>${opts.certTitle}</strong> has been revoked. You'll need to pass the examination to complete this certification.`,
          ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Exam exemption update — ${opts.certAcronym}`, html });
  }

  async sendCertificationFeeWaived(opts: { to: string; firstName: string; certTitle: string; certAcronym: string; reason: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certification_fee_waived");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym, reason: opts.reason })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your certification fee has been waived", tone: "success",
          message: `your certification fee for <strong>${opts.certTitle}</strong> has been waived — no payment is required.`,
          details: [{ label: "Reason", value: opts.reason }],
          ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Certification fee waived — ${opts.certAcronym}`, html });
  }

  async sendCertificationFeeWaiverRemoved(opts: { to: string; firstName: string; certTitle: string; certAcronym: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certification_fee_waiver_removed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Certification fee waiver update", tone: "warning",
          message: `the fee waiver previously applied to your <strong>${opts.certTitle}</strong> certification has been removed. The certification fee is now required before your certificate can be issued.`,
          ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Certification fee waiver update — ${opts.certAcronym}`, html });
  }

  async sendCertificationPaymentMarkedPaid(opts: { to: string; firstName: string; certTitle: string; certAcronym: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("certification_payment_marked_paid");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Payment confirmed", tone: "success",
          message: `your certification fee for <strong>${opts.certTitle}</strong> has been recorded as paid.`,
          ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Payment confirmed — ${opts.certAcronym}`, html });
  }

  // ─── Account lifecycle ─────────────────────────────────────────────────────────

  async sendAccountDeactivated(opts: { to: string; firstName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("account_deactivated");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your account has been disabled", tone: "danger",
          message: `an administrator has disabled your PAII account. You won't be able to sign in until it's re-enabled. If you believe this is a mistake, contact support.`,
          ctaLabel: "Contact Support", ctaLink: "https://paii.ca/contact",
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your PAII account has been disabled", html });
  }

  async sendAccountReactivated(opts: { to: string; firstName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("account_reactivated");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your account is active again", tone: "success",
          message: `your PAII account has been re-enabled. You can sign back in whenever you're ready.`,
          ctaLabel: "Sign In", ctaLink: `${this.frontendUrl}/login`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your PAII account has been re-enabled", html });
  }

  async sendRoleChanged(opts: { to: string; firstName: string; roleLabel: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("role_changed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, roleLabel: opts.roleLabel })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your account role has changed", tone: "neutral",
          message: `your PAII account role has been updated to <strong>${opts.roleLabel}</strong>.`,
          ctaLabel: "Sign In", ctaLink: `${this.frontendUrl}/login`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your PAII account role has changed", html });
  }

  // ─── Course & instructor notifications ─────────────────────────────────────────

  async sendCourseWaiverGranted(opts: { to: string; firstName: string; courseTitle: string; certTitle: string; reason?: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("course_waiver_granted");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, courseTitle: opts.courseTitle, certTitle: opts.certTitle, reason: opts.reason ?? "" })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "A required course has been waived", tone: "success",
          message: `you no longer need to complete <strong>${opts.courseTitle}</strong> as a prerequisite for your <strong>${opts.certTitle}</strong> exam.`,
          details: opts.reason ? [{ label: "Reason", value: opts.reason }] : undefined,
          ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "A required course has been waived for you", html });
  }

  // Internal ops notification, not professor-facing — same fixed-format
  // convention as sendInstitutionApplicationAdminNotification: no site-settings
  // template override, no admin-editable entry, always goes to whichever
  // inbox is configured for course-review notifications.
  async sendCourseSubmittedForReviewNotification(opts: { to: string; courseTitle: string; professorName: string }) {
    const html = await this.wrapper(`
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">New Course Submitted for Review</p>
      <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6"><strong>${opts.professorName}</strong> submitted <strong>${opts.courseTitle}</strong> for approval.</p>
      <p style="margin:24px 0 0;font-size:13px;color:#64748b;line-height:1.6">Review it in the admin dashboard under Courses.</p>
    `);
    return this.send({ to: opts.to, subject: `New course submitted for review: ${opts.courseTitle}`, html });
  }

  async sendInstructorAssigned(opts: { to: string; firstName: string; courseTitle: string; isLead: boolean }) {
    const { subject, enabled, html: customHtml } = await this.tpl("instructor_assigned");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, courseTitle: opts.courseTitle, role: opts.isLead ? "Lead Instructor" : "Instructor" })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "You've been assigned to a course", tone: "success",
          message: `you've been assigned as ${opts.isLead ? "<strong>Lead Instructor</strong>" : "an <strong>Instructor</strong>"} on <strong>${opts.courseTitle}</strong>.`,
          ctaLabel: "Go to Dashboard", ctaLink: `${this.professorUrl}/courses`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `You've been assigned to ${opts.courseTitle}`, html });
  }

  async sendInstructorRemoved(opts: { to: string; firstName: string; courseTitle: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("instructor_removed");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, courseTitle: opts.courseTitle })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Instructor assignment update", tone: "neutral",
          message: `you've been removed as an instructor from <strong>${opts.courseTitle}</strong>.`,
          ctaLabel: "Go to Dashboard", ctaLink: `${this.professorUrl}/courses`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Instructor update — ${opts.courseTitle}`, html });
  }

  // ─── Organizations & institutions ──────────────────────────────────────────────

  async sendOrganizationAdminWelcome(opts: { to: string; firstName: string; orgName: string; portalUrl: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("organization_admin_welcome");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, orgName: opts.orgName, link: opts.portalUrl })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your PAII organization account is ready", tone: "success",
          message: `your organization, <strong>${opts.orgName}</strong>, has been set up on PAII. A separate email with password setup instructions is on its way — once that's done, you can manage your team from the organization portal.`,
          ctaLabel: "Go to Org Portal", ctaLink: opts.portalUrl,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your PAII organization account is ready", html });
  }

  async sendInstitutionMembershipRevoked(opts: { to: string; firstName: string; institutionName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("institution_membership_revoked");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, institutionName: opts.institutionName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your institution access has changed", tone: "warning",
          message: `your membership with <strong>${opts.institutionName}</strong> has been removed, and any Access Pass benefits tied to it no longer apply. Courses and certifications you've already paid for individually are unaffected.`,
          ctaLabel: "Contact Support", ctaLink: "https://paii.ca/contact",
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your institution access has changed", html });
  }

  async sendInstitutionCompletionRejected(opts: { to: string; firstName: string; certTitle: string; certAcronym: string; reason?: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("institution_completion_rejected");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, certAcronym: opts.certAcronym, reason: opts.reason ?? "No reason provided." })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Update on your completion review", tone: "warning",
          message: `PAII reviewed your institution's confirmation of your completion of <strong>${opts.certTitle}</strong> and sent it back for revision.`,
          details: opts.reason ? [{ label: "Reason", value: opts.reason }] : undefined,
          ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Update on your ${opts.certAcronym} completion review`, html });
  }

  async sendInstitutionSeatActivated(opts: { to: string; firstName: string; institutionName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("institution_seat_activated");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, institutionName: opts.institutionName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your PAII access is now active", tone: "success",
          message: `your Access Pass seat through <strong>${opts.institutionName}</strong> is now active — you have free access to PAII's own course catalog.`,
          ctaLabel: "Start Learning", ctaLink: `${this.frontendUrl}/dashboard`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your PAII access is now active", html });
  }

  // ─── Affiliates ─────────────────────────────────────────────────────────────────

  async sendAffiliateCommissionEarned(opts: { to: string; firstName: string; amount: number; currency?: string; itemName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("affiliate_commission_earned");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const formattedAmount = new Intl.NumberFormat("en-US", { style: "currency", currency: (opts.currency ?? "usd").toUpperCase() }).format(opts.amount);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, amount: formattedAmount, itemName: opts.itemName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "You just earned a commission!", tone: "success",
          message: `someone used your referral to purchase <strong>${opts.itemName}</strong> — nice work.`,
          details: [{ label: "Commission Earned", value: formattedAmount }],
          ctaLabel: "View My Commissions", ctaLink: `${this.frontendUrl}/affiliate`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "You just earned a commission!", html });
  }

  async sendAffiliateCommissionPaid(opts: { to: string; firstName: string; amount: number; currency?: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("affiliate_commission_paid");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const formattedAmount = new Intl.NumberFormat("en-US", { style: "currency", currency: (opts.currency ?? "usd").toUpperCase() }).format(opts.amount);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, amount: formattedAmount })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your commission payout is on its way", tone: "success",
          message: `your commission payout has been processed.`,
          details: [{ label: "Amount Paid", value: formattedAmount }],
          ctaLabel: "View My Commissions", ctaLink: `${this.frontendUrl}/affiliate`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your commission payout is on its way", html });
  }

  async sendAffiliateNewLead(opts: { to: string; firstName: string; leadName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("affiliate_new_lead");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, leadName: opts.leadName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "You have a new lead", tone: "neutral",
          message: `<strong>${opts.leadName}</strong> just signed up using your referral link.`,
          ctaLabel: "View My Leads", ctaLink: `${this.frontendUrl}/affiliate`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "You have a new referral lead", html });
  }

  // ─── Lab sandbox access ─────────────────────────────────────────────────────────

  async sendLabSandboxActivated(opts: { to: string; firstName: string; expiresAt: Date }) {
    const { subject, enabled, html: customHtml } = await this.tpl("lab_sandbox_activated");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const expiresAtStr = opts.expiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, expiresAt: expiresAtStr })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your Cloud Sandbox access is active", tone: "success",
          message: `you now have full access to the PAII Cloud Sandbox — a live coding environment for your hands-on lab exercises.`,
          details: [{ label: "Renews/Expires", value: expiresAtStr }],
          ctaLabel: "Open the Sandbox", ctaLink: `${this.frontendUrl}/labs/playground`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your Cloud Sandbox access is active", html });
  }

  async sendLabSandboxExpiringSoon(opts: { to: string; firstName: string; expiresAt: Date }) {
    const { subject, enabled, html: customHtml } = await this.tpl("lab_sandbox_expiring");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const expiresAtStr = opts.expiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, expiresAt: expiresAtStr })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your Cloud Sandbox access expires soon", tone: "warning",
          message: `your Cloud Sandbox subscription is set to renew or expire soon. Make sure your payment method is up to date to avoid losing access.`,
          details: [{ label: "Expires", value: expiresAtStr }],
          ctaLabel: "Manage Subscription", ctaLink: `${this.frontendUrl}/labs/playground`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your Cloud Sandbox access expires soon", html });
  }

  async sendLabSandboxCancelled(opts: { to: string; firstName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("lab_sandbox_cancelled");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your Cloud Sandbox subscription has ended", tone: "neutral",
          message: `your Cloud Sandbox subscription has been cancelled and access has ended. You can resubscribe anytime.`,
          ctaLabel: "Resubscribe", ctaLink: `${this.frontendUrl}/labs/playground`,
        }));
    return this.send({ to: opts.to, subject: subject ?? "Your Cloud Sandbox subscription has ended", html });
  }

  // ─── Exam sessions (admin-managed) ──────────────────────────────────────────────

  async sendExamSessionCancelled(opts: { to: string; firstName: string; certTitle: string; scheduledAt: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_session_cancelled");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, scheduledAt: opts.scheduledAt })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your exam session was cancelled", tone: "danger",
          message: `your booked exam session for <strong>${opts.certTitle}</strong> has been cancelled by PAII. You'll need to book a new session — sorry for the inconvenience.`,
          details: [{ label: "Original Date", value: opts.scheduledAt }],
          ctaLabel: "Rebook My Exam", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Your exam session was cancelled — ${opts.certTitle}`, html });
  }

  async sendExamSessionRescheduled(opts: { to: string; firstName: string; certTitle: string; oldDate: string; newDate: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("exam_session_rescheduled");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, certTitle: opts.certTitle, oldDate: opts.oldDate, newDate: opts.newDate })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your exam session was rescheduled", tone: "warning",
          message: `your booked exam session for <strong>${opts.certTitle}</strong> has been moved to a new date/time.`,
          details: [{ label: "Previous Date", value: opts.oldDate }, { label: "New Date", value: opts.newDate }],
          ctaLabel: "View My Booking", ctaLink: `${this.frontendUrl}/certificates`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Your exam session was rescheduled — ${opts.certTitle}`, html });
  }

  // ─── Programs ───────────────────────────────────────────────────────────────────

  async sendProgramCertificateIssued(opts: { to: string; firstName: string; programTitle: string; certNumber: string; verificationUrl: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("program_certificate_issued");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, programTitle: opts.programTitle, certNumber: opts.certNumber, verificationUrl: opts.verificationUrl })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Congratulations on completing your program!", tone: "success",
          message: `you've successfully completed <strong>${opts.programTitle}</strong> and earned your program certificate.`,
          details: [{ label: "Certificate No.", value: opts.certNumber }],
          ctaLabel: "View My Certificate", ctaLink: opts.verificationUrl,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Congratulations — you've completed ${opts.programTitle}!`, html });
  }

  // ─── PAII Membership ──────────────────────────────────────────────────────────

  async sendMembershipWelcome(opts: { to: string; firstName: string; planName: string; membershipNumber: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_welcome");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, planName: opts.planName, membershipNumber: opts.membershipNumber })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Welcome to PAII Membership!", tone: "success",
          message: `your <strong>${opts.planName}</strong> membership is now active. You now have access to your plan's benefits, discounts, and free courses.`,
          details: [{ label: "Membership ID", value: opts.membershipNumber }],
          ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Welcome to PAII Membership — ${opts.planName}`, html });
  }

  async sendMembershipPaymentConfirmation(opts: { to: string; firstName: string; planName: string; amount: number; currency: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_payment_confirmation");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    // Bakes the currency into {{amount}} itself (same convention every other
    // amount-bearing template uses) rather than leaving a bare number that
    // only reads correctly if the template separately also includes
    // {{currency}} right next to it.
    const formattedAmount = new Intl.NumberFormat("en-US", { style: "currency", currency: opts.currency.toUpperCase() }).format(opts.amount);
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, planName: opts.planName, amount: formattedAmount, currency: opts.currency })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Payment confirmed", tone: "success",
          message: `we've received your payment for your <strong>${opts.planName}</strong> membership.`,
          details: [{ label: "Amount", value: `${opts.amount.toFixed(2)} ${opts.currency.toUpperCase()}` }],
          ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Payment confirmed — PAII Membership`, html });
  }

  async sendMembershipComplimentaryGranted(opts: { to: string; firstName: string; planName: string; membershipNumber: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_complimentary_granted");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, planName: opts.planName, membershipNumber: opts.membershipNumber })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "You've been granted a complimentary PAII Membership", tone: "success",
          message: `PAII has granted you a complimentary <strong>${opts.planName}</strong> membership — no payment required.`,
          details: [{ label: "Membership ID", value: opts.membershipNumber }],
          ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `You've been granted PAII Membership — ${opts.planName}`, html });
  }

  async sendMembershipExpirationReminder(opts: { to: string; firstName: string; planName: string; expiresAt: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_expiration_reminder");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, planName: opts.planName, expiresAt: opts.expiresAt })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your PAII Membership is expiring soon", tone: "warning",
          message: `your <strong>${opts.planName}</strong> membership will expire on <strong>${opts.expiresAt}</strong>. Renew to keep your benefits active.`,
          ctaLabel: "Renew My Membership", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Your PAII Membership expires soon`, html });
  }

  async sendMembershipExpired(opts: { to: string; firstName: string; planName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_expired");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, planName: opts.planName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your PAII Membership has expired", tone: "warning",
          message: `your <strong>${opts.planName}</strong> membership has expired. Your membership benefits are no longer active — courses and certificates you already have remain yours.`,
          ctaLabel: "Renew My Membership", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Your PAII Membership has expired`, html });
  }

  async sendMembershipRenewalConfirmation(opts: { to: string; firstName: string; planName: string; newExpiresAt: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_renewal_confirmation");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, planName: opts.planName, newExpiresAt: opts.newExpiresAt })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your PAII Membership has been renewed", tone: "success",
          message: `your <strong>${opts.planName}</strong> membership has been renewed.`,
          details: [{ label: "New Expiration Date", value: opts.newExpiresAt }],
          ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Your PAII Membership has been renewed`, html });
  }

  async sendMembershipCancellation(opts: { to: string; firstName: string; planName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_cancellation");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, planName: opts.planName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your PAII Membership has been cancelled", tone: "neutral",
          message: `your <strong>${opts.planName}</strong> membership has been cancelled. Courses and certificates you already have remain yours.`,
          ctaLabel: "Explore Membership Plans", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Your PAII Membership has been cancelled`, html });
  }

  async sendMembershipUpgrade(opts: { to: string; firstName: string; oldPlanName: string; newPlanName: string }) {
    const { subject, enabled, html: customHtml } = await this.tpl("membership_upgrade");
    if (!enabled) return { sent: false, reason: "This template is disabled" };
    const html = customHtml
      ? this.applyVars(customHtml, { firstName: opts.firstName, oldPlanName: opts.oldPlanName, newPlanName: opts.newPlanName })
      : await this.wrapper(this.genericNotificationBody({
          firstName: opts.firstName, heading: "Your PAII Membership has been upgraded", tone: "success",
          message: `your membership has been upgraded from <strong>${opts.oldPlanName}</strong> to <strong>${opts.newPlanName}</strong>.`,
          ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership`,
        }));
    return this.send({ to: opts.to, subject: subject ?? `Your PAII Membership has been upgraded — ${opts.newPlanName}`, html });
  }

  // ─── Per-template test send (admin) ───────────────────────────────────────────

  async sendTemplateTest(key: string, to: string): Promise<{ sent: boolean; reason?: string }> {
    const sampleDate = "Monday, Jan 27 2026 at 10:00 AM EST";
    const sampleCert = { certTitle: "Certified AI Professional", certAcronym: "CAIP", certNumber: "PAII-CAIP-2026-ABCD12" };
    const sampleExpiry = new Date(Date.now() + 2 * 365 * 24 * 60 * 60 * 1000);

    switch (key) {
      case "verification":
        return this.sendVerificationEmail(to, "John", "sample-test-token");
      case "reset":
        return this.sendPasswordResetEmail(to, "John", "sample-test-token");
      case "purchase":
        return this.sendPurchaseConfirmation({ to, firstName: "John", itemName: sampleCert.certTitle, amount: 299, currency: "usd", receiptUrl: "https://stripe.com/receipt" });
      case "free_enrollment":
        return this.sendFreeEnrollmentConfirmation({ to, firstName: "John", itemName: sampleCert.certTitle, type: "certification" });
      case "certificate":
        return this.sendCertificateIssued({ to, firstName: "John", ...sampleCert, expiresAt: sampleExpiry, verificationUrl: `https://paii.ca/verify?id=${sampleCert.certNumber}` });
      case "exam_booked":
        return this.sendExamBooked({ to, firstName: "John", certTitle: sampleCert.certTitle, sessionTitle: "CAIP — Session A", examDate: sampleDate, meetingLink: "https://meet.example.com/exam" });
      case "exam_reminder":
        return this.sendExamReminder({ to, firstName: "John", certTitle: sampleCert.certTitle, sessionTitle: "CAIP — Session A", examDate: sampleDate, meetingLink: "https://meet.example.com/exam" });
      case "exam_passed":
        return this.sendExamPassed({ to, firstName: "John", certTitle: sampleCert.certTitle, score: 85 });
      case "exam_failed":
        return this.sendExamFailed({ to, firstName: "John", certTitle: sampleCert.certTitle, score: 58, attemptsLeft: 1 });
      case "exam_pending_grading":
        return this.sendExamPendingGrading({ to, firstName: "John", certTitle: sampleCert.certTitle });
      case "exam_graded":
        return this.sendExamGraded({ to, firstName: "John", certTitle: sampleCert.certTitle, score: 85, passed: true, attemptsLeft: 1 });
      case "exam_grading_queue_alert":
        return this.sendGradingQueueAlert({ to, studentName: "John Doe", certTitle: sampleCert.certTitle, attemptId: "sample-attempt-id" });
      case "payment_failed":
        return this.sendPaymentFailed({ to, firstName: "John", itemName: sampleCert.certTitle });
      case "refund":
        return this.sendRefundConfirmation({ to, firstName: "John", itemName: sampleCert.certTitle, amount: 299, currency: "usd", accessRevoked: true });
      case "certificate_revoked":
        return this.sendCertificateRevoked({ to, firstName: "John", ...sampleCert });
      case "certificate_renewed":
        return this.sendCertificateRenewed({ to, firstName: "John", ...sampleCert, newExpiresAt: sampleExpiry, verificationUrl: `https://paii.ca/verify?id=${sampleCert.certNumber}` });
      case "certificate_expiring":
        return this.sendCertificateExpiringReminder({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, expiresAt: sampleExpiry, daysRemaining: 30, pduEarned: 15, pduRequired: 20, renewalFee: 99, renewLink: `${this.frontendUrl}/certificates` });
      case "certificate_lapsed":
        return this.sendCertificateLapsed({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, expiredAt: new Date(), contactUrl: "https://paii.ca/contact" });
      case "registration_expired":
        return this.sendRegistrationExpired({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, enrolledAt: new Date(), registerUrl: `${this.frontendUrl}/certifications` });
      case "retake_expired":
        return this.sendRetakeExpired({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, failedAt: new Date(), registerUrl: `${this.frontendUrl}/certifications` });
      case "application_approved":
        return this.sendApplicationApproved({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym });
      case "application_cv_requested":
        return this.sendApplicationCvRequested({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, message: "We'd like to confirm your work history before approving your application.", certificationId: "sample" });
      case "application_documents_requested":
        return this.sendApplicationDocumentsRequested({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, message: "Please upload your CV / résumé (PDF or Word) so we can confirm your professional experience.", certificationId: "sample" });
      case "application_rejected":
        return this.sendApplicationRejected({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, reason: "Sample reason for testing." });
      case "institution_application_received":
        return this.sendInstitutionApplicationReceived({ to, firstName: "John", institutionName: "University of Niagara Falls Canada", referenceNumber: "PAII-APP-2026-ABC123" });
      case "institution_application_rejected":
        return this.sendInstitutionApplicationRejected({ to, firstName: "John", institutionName: "University of Niagara Falls Canada", reason: "Sample reason for testing." });
      case "institution_application_approved":
        return this.sendInstitutionApplicationApproved({ to, firstName: "John", institutionName: "University of Niagara Falls Canada", referenceNumber: "PAII-APP-2026-ABC123" });
      case "institution_application_info_requested":
        return this.sendInstitutionApplicationInfoRequested({ to, firstName: "John", institutionName: "University of Niagara Falls Canada", referenceNumber: "PAII-APP-2026-ABC123", message: "Could you confirm roughly how many students would use Access Pass seats in year one?" });
      case "affiliate_invite":
        return this.sendAffiliateInvite({ to, recipientName: "John", senderName: "Jane Rep", inviteLink: `${this.frontendUrl}/register?ref=SAMPLE` });
      case "affiliate_approved":
        return this.sendAffiliateApproved({ to, firstName: "John", referralCode: "SAMPLE1234" });
      case "event_registered":
        return this.sendEventRegistrationConfirmed({ to, name: "John", eventTitle: "The Future of AI in the Workplace", eventDate: sampleDate, location: "Online", meetingLink: "https://meet.example.com/event", amountPaid: 49, currency: "usd", receiptUrl: "https://pay.stripe.com/receipts/sample" });
      case "event_announcement":
        return this.sendEventAnnouncement({ to, firstName: "John", eventTitle: "The Future of AI in the Workplace", eventDate: sampleDate, eventSummary: "A live session on where AI is headed and how professionals can prepare.", registerUrl: "https://paii.ca/events/future-of-ai" });
      case "exam_exemption_granted":
        return this.sendExamExemptionGranted({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, reason: "Approved via corporate training partnership" });
      case "exam_exemption_revoked":
        return this.sendExamExemptionRevoked({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym });
      case "certification_fee_waived":
        return this.sendCertificationFeeWaived({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, reason: "Scholarship recipient" });
      case "certification_fee_waiver_removed":
        return this.sendCertificationFeeWaiverRemoved({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym });
      case "certification_payment_marked_paid":
        return this.sendCertificationPaymentMarkedPaid({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym });
      case "account_deactivated":
        return this.sendAccountDeactivated({ to, firstName: "John" });
      case "account_reactivated":
        return this.sendAccountReactivated({ to, firstName: "John" });
      case "role_changed":
        return this.sendRoleChanged({ to, firstName: "John", roleLabel: "Admin" });
      case "course_waiver_granted":
        return this.sendCourseWaiverGranted({ to, firstName: "John", courseTitle: "AI Ethics Fundamentals", certTitle: sampleCert.certTitle, reason: "Equivalent prior coursework" });
      case "instructor_assigned":
        return this.sendInstructorAssigned({ to, firstName: "John", courseTitle: "AI Ethics Fundamentals", isLead: true });
      case "instructor_removed":
        return this.sendInstructorRemoved({ to, firstName: "John", courseTitle: "AI Ethics Fundamentals" });
      case "organization_admin_welcome":
        return this.sendOrganizationAdminWelcome({ to, firstName: "John", orgName: "Acme Corporation", portalUrl: "https://org.paii.ca" });
      case "institution_membership_revoked":
        return this.sendInstitutionMembershipRevoked({ to, firstName: "John", institutionName: "University of Niagara Falls Canada" });
      case "institution_completion_rejected":
        return this.sendInstitutionCompletionRejected({ to, firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, reason: "Missing final project submission" });
      case "institution_seat_activated":
        return this.sendInstitutionSeatActivated({ to, firstName: "John", institutionName: "University of Niagara Falls Canada" });
      case "affiliate_commission_earned":
        return this.sendAffiliateCommissionEarned({ to, firstName: "John", amount: 59.8, currency: "usd", itemName: sampleCert.certTitle });
      case "affiliate_commission_paid":
        return this.sendAffiliateCommissionPaid({ to, firstName: "John", amount: 312.4, currency: "usd" });
      case "affiliate_new_lead":
        return this.sendAffiliateNewLead({ to, firstName: "John", leadName: "Priya Natarajan" });
      case "lab_sandbox_activated":
        return this.sendLabSandboxActivated({ to, firstName: "John", expiresAt: sampleExpiry });
      case "lab_sandbox_expiring":
        return this.sendLabSandboxExpiringSoon({ to, firstName: "John", expiresAt: sampleExpiry });
      case "lab_sandbox_cancelled":
        return this.sendLabSandboxCancelled({ to, firstName: "John" });
      case "exam_session_cancelled":
        return this.sendExamSessionCancelled({ to, firstName: "John", certTitle: sampleCert.certTitle, scheduledAt: sampleDate });
      case "exam_session_rescheduled":
        return this.sendExamSessionRescheduled({ to, firstName: "John", certTitle: sampleCert.certTitle, oldDate: sampleDate, newDate: "Wednesday, Feb 5 2026 at 2:00 PM EST" });
      case "program_certificate_issued":
        return this.sendProgramCertificateIssued({ to, firstName: "John", programTitle: "AI Leadership Program", certNumber: "PGM-ABCD1234", verificationUrl: "https://paii.ca/verify?id=PGM-ABCD1234" });
      case "membership_welcome":
        return this.sendMembershipWelcome({ to, firstName: "John", planName: "Professional Member", membershipNumber: "PAII-MEM-2026-ABCD12" });
      case "membership_payment_confirmation":
        return this.sendMembershipPaymentConfirmation({ to, firstName: "John", planName: "Professional Member", amount: 99, currency: "usd" });
      case "membership_complimentary_granted":
        return this.sendMembershipComplimentaryGranted({ to, firstName: "John", planName: "Professional Member", membershipNumber: "PAII-MEM-2026-ABCD12" });
      case "membership_expiration_reminder":
        return this.sendMembershipExpirationReminder({ to, firstName: "John", planName: "Professional Member", expiresAt: sampleDate });
      case "membership_expired":
        return this.sendMembershipExpired({ to, firstName: "John", planName: "Professional Member" });
      case "membership_renewal_confirmation":
        return this.sendMembershipRenewalConfirmation({ to, firstName: "John", planName: "Professional Member", newExpiresAt: sampleDate });
      case "membership_cancellation":
        return this.sendMembershipCancellation({ to, firstName: "John", planName: "Professional Member" });
      case "membership_upgrade":
        return this.sendMembershipUpgrade({ to, firstName: "John", oldPlanName: "Student Member", newPlanName: "Professional Member" });
      default:
        return { sent: false, reason: `Unknown template: ${key}` };
    }
  }

  // ─── Admin: default template bodies ──────────────────────────────────────────

  getDefaultTemplates(): TemplateDefault[] {
    const sampleDate = "Monday, Jan 27 2026 at 10:00 AM EST";
    const sampleCert = { certTitle: "Certified AI Professional", certAcronym: "CAIP", certNumber: "PAII-CAIP-2026-ABCD12" };
    const sampleExpiry = new Date(Date.now() + 2 * 365 * 24 * 60 * 60 * 1000);
    return [
      {
        key: "verification", name: "Email Verification",
        defaultSubject: "Verify your PAII email address",
        variables: ["{{firstName}}", "{{link}}"],
        defaultBody: this.verificationBody("John", `${this.frontendUrl}/verify-email?token=sample`),
      },
      {
        key: "reset", name: "Password Reset",
        defaultSubject: "Reset your PAII password",
        variables: ["{{firstName}}", "{{link}}"],
        defaultBody: this.resetBody("John", `${this.frontendUrl}/reset-password?token=sample`),
      },
      {
        key: "purchase", name: "Purchase Confirmation",
        defaultSubject: "Payment confirmed — {item}",
        variables: ["{{firstName}}", "{{itemName}}", "{{amount}}", "{{receiptLink}}"],
        defaultBody: this.purchaseBody({ firstName: "John", itemName: sampleCert.certTitle, amount: 299, currency: "usd", receiptUrl: "https://stripe.com/receipt" }),
      },
      {
        key: "free_enrollment", name: "Free Enrollment",
        defaultSubject: "You're enrolled — {item}",
        variables: ["{{firstName}}", "{{itemName}}"],
        defaultBody: this.freeEnrollmentBody({ firstName: "John", itemName: sampleCert.certTitle, type: "certification" }),
      },
      {
        key: "certificate", name: "Certificate Issued",
        defaultSubject: "Congratulations — You've earned your {acronym} certificate!",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{certNumber}}", "{{expiresAt}}", "{{verificationUrl}}"],
        defaultBody: this.certificateBody({ firstName: "John", ...sampleCert, expiresAt: sampleExpiry, verificationUrl: `https://paii.ca/verify?id=${sampleCert.certNumber}` }),
      },
      {
        key: "exam_booked", name: "Exam Booked",
        defaultSubject: "Exam booked — {certTitle}",
        variables: ["{{firstName}}", "{{certTitle}}", "{{sessionTitle}}", "{{examDate}}", "{{meetingLink}}"],
        defaultBody: this.examBookedBody({ firstName: "John", ...sampleCert, sessionTitle: "CAIP — Session A", examDate: sampleDate, meetingLink: "https://meet.example.com/exam" }),
      },
      {
        key: "exam_reminder", name: "Exam Reminder (24h Before)",
        defaultSubject: "Reminder: Your {certTitle} exam is tomorrow",
        variables: ["{{firstName}}", "{{certTitle}}", "{{sessionTitle}}", "{{examDate}}", "{{meetingLink}}"],
        defaultBody: this.examReminderBody({ firstName: "John", ...sampleCert, sessionTitle: "CAIP — Session A", examDate: sampleDate, meetingLink: "https://meet.example.com/exam" }),
      },
      {
        key: "exam_passed", name: "Exam Passed",
        defaultSubject: "You passed your {certTitle} exam!",
        variables: ["{{firstName}}", "{{certTitle}}", "{{score}}"],
        defaultBody: this.examPassedBody({ firstName: "John", certTitle: sampleCert.certTitle, score: 85 }),
      },
      {
        key: "exam_failed", name: "Exam Failed",
        defaultSubject: "Exam result — {certTitle}",
        variables: ["{{firstName}}", "{{certTitle}}", "{{score}}", "{{attemptsLeft}}"],
        defaultBody: this.examFailedBody({ firstName: "John", certTitle: sampleCert.certTitle, score: 58, attemptsLeft: 1 }),
      },
      {
        key: "exam_pending_grading", name: "Exam Pending Grading",
        defaultSubject: "Exam submitted — {certTitle}",
        variables: ["{{firstName}}", "{{certTitle}}"],
        defaultBody: this.examPendingGradingBody({ firstName: "John", certTitle: sampleCert.certTitle }),
      },
      {
        key: "exam_graded", name: "Exam Graded (After Manual Review)",
        defaultSubject: "Your {certTitle} exam has been graded",
        variables: ["{{firstName}}", "{{certTitle}}", "{{score}}", "{{attemptsLeft}}"],
        defaultBody: this.examGradedBody({ firstName: "John", certTitle: sampleCert.certTitle, score: 85, passed: true, attemptsLeft: 1 }),
      },
      {
        key: "exam_grading_queue_alert", name: "Grading Queue Alert (Staff)",
        defaultSubject: "New exam awaiting grading — {certTitle}",
        variables: ["{{studentName}}", "{{certTitle}}"],
        defaultBody: this.gradingQueueAlertBody({ studentName: "John Doe", certTitle: sampleCert.certTitle, attemptId: "sample-attempt-id" }),
      },
      {
        key: "payment_failed", name: "Payment Failed",
        defaultSubject: "Payment failed — {item}",
        variables: ["{{firstName}}", "{{itemName}}"],
        defaultBody: this.paymentFailedBody({ firstName: "John", itemName: sampleCert.certTitle }),
      },
      {
        key: "refund", name: "Refund Processed",
        defaultSubject: "Your refund for {item} has been processed",
        variables: ["{{firstName}}", "{{itemName}}", "{{amount}}", "{{accessNote}}"],
        defaultBody: this.refundBody({ firstName: "John", itemName: sampleCert.certTitle, amount: 299, currency: "usd", accessRevoked: true }),
      },
      {
        key: "certificate_revoked", name: "Certificate Revoked",
        defaultSubject: "Important: Your {acronym} certificate has been revoked",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{certNumber}}"],
        defaultBody: this.certificateRevokedBody({ firstName: "John", ...sampleCert }),
      },
      {
        key: "certificate_renewed", name: "Certificate Renewed",
        defaultSubject: "Your {acronym} certificate has been renewed!",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{certNumber}}", "{{newExpiresAt}}", "{{verificationUrl}}"],
        defaultBody: this.certificateRenewedBody({ firstName: "John", ...sampleCert, newExpiresAt: sampleExpiry, verificationUrl: `https://paii.ca/verify?id=${sampleCert.certNumber}` }),
      },
      {
        key: "certificate_expiring", name: "Certificate Expiring Soon",
        defaultSubject: "Your {acronym} certificate expires in {days} days",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{expiresAt}}", "{{daysRemaining}}", "{{pduEarned}}", "{{pduRequired}}", "{{renewalFee}}", "{{renewLink}}"],
        defaultBody: this.certificateExpiringBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, expiresAt: sampleExpiry, daysRemaining: 30, pduEarned: 15, pduRequired: 20, renewalFee: 99, renewLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "certificate_lapsed", name: "Certificate Lapsed",
        defaultSubject: "Your {acronym} certificate renewal window has closed",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{expiredAt}}", "{{contactUrl}}"],
        defaultBody: this.certificateLapsedBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, expiredAt: new Date(), contactUrl: "https://paii.ca/contact" }),
      },
      {
        key: "registration_expired", name: "Registration Expired",
        defaultSubject: "Your {acronym} registration has expired",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{enrolledAt}}", "{{registerUrl}}"],
        defaultBody: this.registrationExpiredBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, enrolledAt: new Date(), registerUrl: `${this.frontendUrl}/certifications` }),
      },
      {
        key: "retake_expired", name: "Retake Window Expired",
        defaultSubject: "Your {acronym} retake window has closed",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{failedAt}}", "{{registerUrl}}"],
        defaultBody: this.retakeExpiredBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, failedAt: new Date(), registerUrl: `${this.frontendUrl}/certifications` }),
      },
      {
        key: "application_approved", name: "Application Approved",
        defaultSubject: "Your {acronym} application has been approved!",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
        defaultBody: this.applicationApprovedBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym }),
      },
      {
        key: "application_cv_requested", name: "Application — CV Requested",
        defaultSubject: "Please upload your CV for your {acronym} application",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{message}}", "{{uploadUrl}}"],
        defaultBody: this.applicationCvRequestedBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, message: "We'd like to confirm your work history before approving your application.", uploadUrl: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "application_documents_requested", name: "Application — Documents Requested",
        defaultSubject: "Action needed: documents requested for your {acronym} application",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{message}}", "{{uploadUrl}}"],
        defaultBody: this.applicationDocumentsRequestedBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, message: "Please upload your CV / résumé (PDF or Word) so we can confirm your professional experience.", uploadUrl: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "application_rejected", name: "Application Rejected",
        defaultSubject: "Update on your {acronym} application",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
        defaultBody: this.applicationRejectedBody({ firstName: "John", certTitle: sampleCert.certTitle, certAcronym: sampleCert.certAcronym, reason: "You do not meet the minimum years of experience requirement." }),
      },
      {
        key: "institution_application_received", name: "Institution Application Received",
        defaultSubject: "We received your Academic Partnerships application",
        variables: ["{{firstName}}", "{{institutionName}}", "{{referenceNumber}}"],
        defaultBody: this.institutionApplicationReceivedBody({ firstName: "John", institutionName: "University of Niagara Falls Canada", referenceNumber: "PAII-APP-2026-ABC123" }),
      },
      {
        key: "institution_application_rejected", name: "Institution Application Rejected",
        defaultSubject: "Update on your Academic Partnerships application",
        variables: ["{{firstName}}", "{{institutionName}}", "{{reason}}"],
        defaultBody: this.institutionApplicationRejectedBody({ firstName: "John", institutionName: "University of Niagara Falls Canada", reason: "We're not currently onboarding institutions in your region." }),
      },
      {
        key: "institution_application_approved", name: "Institution Application Approved",
        defaultSubject: "Your Academic Partnerships application was approved",
        variables: ["{{firstName}}", "{{institutionName}}", "{{referenceNumber}}"],
        defaultBody: this.institutionApplicationApprovedBody({ firstName: "John", institutionName: "University of Niagara Falls Canada", referenceNumber: "PAII-APP-2026-ABC123" }),
      },
      {
        key: "institution_application_info_requested", name: "Institution Application — Info Requested",
        defaultSubject: "A quick question about your Academic Partnerships application",
        variables: ["{{firstName}}", "{{institutionName}}", "{{referenceNumber}}", "{{message}}"],
        defaultBody: this.institutionApplicationInfoRequestedBody({ firstName: "John", institutionName: "University of Niagara Falls Canada", referenceNumber: "PAII-APP-2026-ABC123", message: "Could you confirm roughly how many students would use Access Pass seats in year one?" }),
      },
      {
        key: "event_registered", name: "Event Registration Confirmed",
        defaultSubject: "You're registered — {{eventTitle}}",
        variables: ["{{name}}", "{{eventTitle}}", "{{eventDate}}", "{{location}}", "{{meetingLink}}", "{{amountPaid}}", "{{receiptLink}}"],
        defaultBody: this.eventRegisteredBody({ name: "John", eventTitle: "The Future of AI in the Workplace", eventDate: sampleDate, location: "Online", meetingLink: "https://meet.example.com/event", amountPaid: 49, currency: "usd", receiptUrl: "https://pay.stripe.com/receipts/sample" }),
      },
      {
        key: "event_announcement", name: "Event Announcement",
        defaultSubject: "New event — {{eventTitle}}",
        variables: ["{{firstName}}", "{{eventTitle}}", "{{eventDate}}", "{{eventSummary}}", "{{registerUrl}}"],
        defaultBody: this.eventAnnouncementBody({ firstName: "John", eventTitle: "The Future of AI in the Workplace", eventDate: sampleDate, eventSummary: "A live session on where AI is headed and how professionals can prepare.", registerUrl: "https://paii.ca/events/future-of-ai" }),
      },
      {
        key: "exam_exemption_granted", name: "Exam Exemption Granted",
        defaultSubject: "Exam exemption granted — {{certAcronym}}",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "You're exempt from the exam", tone: "success", message: `you've been exempted from the examination requirement for <strong>${sampleCert.certTitle}</strong>.`, details: [{ label: "Reason", value: "Approved via corporate training partnership" }], ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "exam_exemption_revoked", name: "Exam Exemption Revoked",
        defaultSubject: "Exam exemption update — {{certAcronym}}",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Exam exemption update", tone: "warning", message: `your previous exam exemption for <strong>${sampleCert.certTitle}</strong> has been revoked. You'll need to pass the examination to complete this certification.`, ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "certification_fee_waived", name: "Certification Fee Waived",
        defaultSubject: "Certification fee waived — {{certAcronym}}",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your certification fee has been waived", tone: "success", message: `your certification fee for <strong>${sampleCert.certTitle}</strong> has been waived — no payment is required.`, details: [{ label: "Reason", value: "Scholarship recipient" }], ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "certification_fee_waiver_removed", name: "Certification Fee Waiver Removed",
        defaultSubject: "Certification fee waiver update — {{certAcronym}}",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Certification fee waiver update", tone: "warning", message: `the fee waiver previously applied to your <strong>${sampleCert.certTitle}</strong> certification has been removed. The certification fee is now required before your certificate can be issued.`, ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "certification_payment_marked_paid", name: "Certification Payment Marked Paid",
        defaultSubject: "Payment confirmed — {{certAcronym}}",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Payment confirmed", tone: "success", message: `your certification fee for <strong>${sampleCert.certTitle}</strong> has been recorded as paid.`, ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "account_deactivated", name: "Account Deactivated",
        defaultSubject: "Your PAII account has been disabled",
        variables: ["{{firstName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your account has been disabled", tone: "danger", message: "an administrator has disabled your PAII account. You won't be able to sign in until it's re-enabled. If you believe this is a mistake, contact support.", ctaLabel: "Contact Support", ctaLink: "https://paii.ca/contact" }),
      },
      {
        key: "account_reactivated", name: "Account Reactivated",
        defaultSubject: "Your PAII account has been re-enabled",
        variables: ["{{firstName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your account is active again", tone: "success", message: "your PAII account has been re-enabled. You can sign back in whenever you're ready.", ctaLabel: "Sign In", ctaLink: `${this.frontendUrl}/login` }),
      },
      {
        key: "role_changed", name: "Account Role Changed",
        defaultSubject: "Your PAII account role has changed",
        variables: ["{{firstName}}", "{{roleLabel}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your account role has changed", tone: "neutral", message: "your PAII account role has been updated to <strong>Admin</strong>.", ctaLabel: "Sign In", ctaLink: `${this.frontendUrl}/login` }),
      },
      {
        key: "course_waiver_granted", name: "Required Course Waived",
        defaultSubject: "A required course has been waived for you",
        variables: ["{{firstName}}", "{{courseTitle}}", "{{certTitle}}", "{{reason}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "A required course has been waived", tone: "success", message: `you no longer need to complete <strong>AI Ethics Fundamentals</strong> as a prerequisite for your <strong>${sampleCert.certTitle}</strong> exam.`, details: [{ label: "Reason", value: "Equivalent prior coursework" }], ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "instructor_assigned", name: "Instructor Assigned",
        defaultSubject: "You've been assigned to a course",
        variables: ["{{firstName}}", "{{courseTitle}}", "{{role}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "You've been assigned to a course", tone: "success", message: "you've been assigned as <strong>Lead Instructor</strong> on <strong>AI Ethics Fundamentals</strong>.", ctaLabel: "Go to Dashboard", ctaLink: `${this.professorUrl}/courses` }),
      },
      {
        key: "instructor_removed", name: "Instructor Removed",
        defaultSubject: "Instructor update",
        variables: ["{{firstName}}", "{{courseTitle}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Instructor assignment update", tone: "neutral", message: "you've been removed as an instructor from <strong>AI Ethics Fundamentals</strong>.", ctaLabel: "Go to Dashboard", ctaLink: `${this.professorUrl}/courses` }),
      },
      {
        key: "organization_admin_welcome", name: "Organization Admin Welcome",
        defaultSubject: "Your PAII organization account is ready",
        variables: ["{{firstName}}", "{{orgName}}", "{{link}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your PAII organization account is ready", tone: "success", message: "your organization, <strong>Acme Corporation</strong>, has been set up on PAII. A separate email with password setup instructions is on its way — once that's done, you can manage your team from the organization portal.", ctaLabel: "Go to Org Portal", ctaLink: "https://org.paii.ca" }),
      },
      {
        key: "institution_membership_revoked", name: "Institution Membership Revoked",
        defaultSubject: "Your institution access has changed",
        variables: ["{{firstName}}", "{{institutionName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your institution access has changed", tone: "warning", message: "your membership with <strong>University of Niagara Falls Canada</strong> has been removed, and any Access Pass benefits tied to it no longer apply. Courses and certifications you've already paid for individually are unaffected.", ctaLabel: "Contact Support", ctaLink: "https://paii.ca/contact" }),
      },
      {
        key: "institution_completion_rejected", name: "Institution Completion Rejected",
        defaultSubject: "Update on your completion review",
        variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Update on your completion review", tone: "warning", message: `PAII reviewed your institution's confirmation of your completion of <strong>${sampleCert.certTitle}</strong> and sent it back for revision.`, details: [{ label: "Reason", value: "Missing final project submission" }], ctaLabel: "View My Progress", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "institution_seat_activated", name: "Institution Seat Activated",
        defaultSubject: "Your PAII access is now active",
        variables: ["{{firstName}}", "{{institutionName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your PAII access is now active", tone: "success", message: "your Access Pass seat through <strong>University of Niagara Falls Canada</strong> is now active — you have free access to PAII's own course catalog.", ctaLabel: "Start Learning", ctaLink: `${this.frontendUrl}/dashboard` }),
      },
      {
        key: "affiliate_commission_earned", name: "Affiliate Commission Earned",
        defaultSubject: "You just earned a commission!",
        variables: ["{{firstName}}", "{{amount}}", "{{itemName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "You just earned a commission!", tone: "success", message: `someone used your referral to purchase <strong>${sampleCert.certTitle}</strong> — nice work.`, details: [{ label: "Commission Earned", value: "$59.80" }], ctaLabel: "View My Commissions", ctaLink: `${this.frontendUrl}/affiliate` }),
      },
      {
        key: "affiliate_commission_paid", name: "Affiliate Commission Paid",
        defaultSubject: "Your commission payout is on its way",
        variables: ["{{firstName}}", "{{amount}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your commission payout is on its way", tone: "success", message: "your commission payout has been processed.", details: [{ label: "Amount Paid", value: "$312.40" }], ctaLabel: "View My Commissions", ctaLink: `${this.frontendUrl}/affiliate` }),
      },
      {
        key: "affiliate_new_lead", name: "Affiliate New Lead",
        defaultSubject: "You have a new referral lead",
        variables: ["{{firstName}}", "{{leadName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "You have a new lead", tone: "neutral", message: "<strong>Priya Natarajan</strong> just signed up using your referral link.", ctaLabel: "View My Leads", ctaLink: `${this.frontendUrl}/affiliate` }),
      },
      {
        key: "lab_sandbox_activated", name: "Lab Sandbox Activated",
        defaultSubject: "Your Cloud Sandbox access is active",
        variables: ["{{firstName}}", "{{expiresAt}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your Cloud Sandbox access is active", tone: "success", message: "you now have full access to the PAII Cloud Sandbox — a live coding environment for your hands-on lab exercises.", details: [{ label: "Renews/Expires", value: sampleExpiry.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }) }], ctaLabel: "Open the Sandbox", ctaLink: `${this.frontendUrl}/labs/playground` }),
      },
      {
        key: "lab_sandbox_expiring", name: "Lab Sandbox Expiring Soon",
        defaultSubject: "Your Cloud Sandbox access expires soon",
        variables: ["{{firstName}}", "{{expiresAt}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your Cloud Sandbox access expires soon", tone: "warning", message: "your Cloud Sandbox subscription is set to renew or expire soon. Make sure your payment method is up to date to avoid losing access.", details: [{ label: "Expires", value: sampleExpiry.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }) }], ctaLabel: "Manage Subscription", ctaLink: `${this.frontendUrl}/labs/playground` }),
      },
      {
        key: "lab_sandbox_cancelled", name: "Lab Sandbox Cancelled",
        defaultSubject: "Your Cloud Sandbox subscription has ended",
        variables: ["{{firstName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your Cloud Sandbox subscription has ended", tone: "neutral", message: "your Cloud Sandbox subscription has been cancelled and access has ended. You can resubscribe anytime.", ctaLabel: "Resubscribe", ctaLink: `${this.frontendUrl}/labs/playground` }),
      },
      {
        key: "exam_session_cancelled", name: "Exam Session Cancelled",
        defaultSubject: "Your exam session was cancelled",
        variables: ["{{firstName}}", "{{certTitle}}", "{{scheduledAt}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your exam session was cancelled", tone: "danger", message: `your booked exam session for <strong>${sampleCert.certTitle}</strong> has been cancelled by PAII. You'll need to book a new session — sorry for the inconvenience.`, details: [{ label: "Original Date", value: sampleDate }], ctaLabel: "Rebook My Exam", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "exam_session_rescheduled", name: "Exam Session Rescheduled",
        defaultSubject: "Your exam session was rescheduled",
        variables: ["{{firstName}}", "{{certTitle}}", "{{oldDate}}", "{{newDate}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your exam session was rescheduled", tone: "warning", message: `your booked exam session for <strong>${sampleCert.certTitle}</strong> has been moved to a new date/time.`, details: [{ label: "Previous Date", value: sampleDate }, { label: "New Date", value: "Wednesday, Feb 5 2026 at 2:00 PM EST" }], ctaLabel: "View My Booking", ctaLink: `${this.frontendUrl}/certificates` }),
      },
      {
        key: "program_certificate_issued", name: "Program Certificate Issued",
        defaultSubject: "Congratulations — you've completed your program!",
        variables: ["{{firstName}}", "{{programTitle}}", "{{certNumber}}", "{{verificationUrl}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Congratulations on completing your program!", tone: "success", message: "you've successfully completed <strong>AI Leadership Program</strong> and earned your program certificate.", details: [{ label: "Certificate No.", value: "PGM-ABCD1234" }], ctaLabel: "View My Certificate", ctaLink: "https://paii.ca/verify?id=PGM-ABCD1234" }),
      },
      {
        key: "membership_welcome", name: "Membership Welcome",
        defaultSubject: "Welcome to PAII Membership — {{planName}}",
        variables: ["{{firstName}}", "{{planName}}", "{{membershipNumber}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Welcome to PAII Membership!", tone: "success", message: "your <strong>Professional Member</strong> membership is now active. You now have access to your plan's benefits, discounts, and free courses.", details: [{ label: "Membership ID", value: "PAII-MEM-2026-ABCD12" }], ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership` }),
      },
      {
        key: "membership_payment_confirmation", name: "Membership Payment Confirmation",
        defaultSubject: "Payment confirmed — PAII Membership",
        variables: ["{{firstName}}", "{{planName}}", "{{amount}}", "{{currency}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Payment confirmed", tone: "success", message: "we've received your payment for your <strong>Professional Member</strong> membership.", details: [{ label: "Amount", value: "99.00 USD" }], ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership` }),
      },
      {
        key: "membership_complimentary_granted", name: "Membership Complimentary Granted",
        defaultSubject: "You've been granted PAII Membership — {{planName}}",
        variables: ["{{firstName}}", "{{planName}}", "{{membershipNumber}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "You've been granted a complimentary PAII Membership", tone: "success", message: "PAII has granted you a complimentary <strong>Professional Member</strong> membership — no payment required.", details: [{ label: "Membership ID", value: "PAII-MEM-2026-ABCD12" }], ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership` }),
      },
      {
        key: "membership_expiration_reminder", name: "Membership Expiration Reminder",
        defaultSubject: "Your PAII Membership expires soon",
        variables: ["{{firstName}}", "{{planName}}", "{{expiresAt}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your PAII Membership is expiring soon", tone: "warning", message: `your <strong>Professional Member</strong> membership will expire on <strong>${sampleDate}</strong>. Renew to keep your benefits active.`, ctaLabel: "Renew My Membership", ctaLink: `${this.frontendUrl}/membership` }),
      },
      {
        key: "membership_expired", name: "Membership Expired",
        defaultSubject: "Your PAII Membership has expired",
        variables: ["{{firstName}}", "{{planName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your PAII Membership has expired", tone: "warning", message: "your <strong>Professional Member</strong> membership has expired. Your membership benefits are no longer active — courses and certificates you already have remain yours.", ctaLabel: "Renew My Membership", ctaLink: `${this.frontendUrl}/membership` }),
      },
      {
        key: "membership_renewal_confirmation", name: "Membership Renewal Confirmation",
        defaultSubject: "Your PAII Membership has been renewed",
        variables: ["{{firstName}}", "{{planName}}", "{{newExpiresAt}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your PAII Membership has been renewed", tone: "success", message: "your <strong>Professional Member</strong> membership has been renewed.", details: [{ label: "New Expiration Date", value: sampleDate }], ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership` }),
      },
      {
        key: "membership_cancellation", name: "Membership Cancellation",
        defaultSubject: "Your PAII Membership has been cancelled",
        variables: ["{{firstName}}", "{{planName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your PAII Membership has been cancelled", tone: "neutral", message: "your <strong>Professional Member</strong> membership has been cancelled. Courses and certificates you already have remain yours.", ctaLabel: "Explore Membership Plans", ctaLink: `${this.frontendUrl}/membership` }),
      },
      {
        key: "membership_upgrade", name: "Membership Upgrade",
        defaultSubject: "Your PAII Membership has been upgraded",
        variables: ["{{firstName}}", "{{oldPlanName}}", "{{newPlanName}}"],
        defaultBody: this.genericNotificationBody({ firstName: "John", heading: "Your PAII Membership has been upgraded", tone: "success", message: "your membership has been upgraded from <strong>Student Member</strong> to <strong>Professional Member</strong>.", ctaLabel: "View My Membership", ctaLink: `${this.frontendUrl}/membership` }),
      },
    ];
  }

  // ─── Body templates ───────────────────────────────────────────────────────────

  private verificationBody(firstName: string, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Thanks for creating your PAII account. Please verify your email address to activate your learning portal.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Verify Email Address</a>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;line-height:1.6">Or copy this link into your browser:</p>
      <p style="margin:0 0 24px;font-size:12px;color:#94a3b8;word-break:break-all">${link}</p>
      <p style="margin:0;font-size:13px;color:#94a3b8">This link expires in 24 hours. If you didn't create this account, you can safely ignore this email.</p>
    `;
  }

  // Shared body builder for the newer, simpler notification emails added
  // together in this pass (exemptions/waivers, account lifecycle, instructor
  // assignment, affiliates, labs, exam sessions, program certificates) —
  // same visual language (heading + message + optional detail box + CTA) as
  // the bespoke *Body methods above, without 24 near-duplicate functions.
  private genericNotificationBody(opts: {
    firstName: string; heading: string; message: string;
    tone?: "neutral" | "success" | "warning" | "danger";
    details?: { label: string; value: string }[];
    ctaLabel?: string; ctaLink?: string;
  }): string {
    const toneStyles = {
      neutral: { bg: "#f8fafc", border: "#e2e8f0", text: "#0f172a" },
      success: { bg: "#f0fdf4", border: "#bbf7d0", text: "#15803d" },
      warning: { bg: "#fffbeb", border: "#fde68a", text: "#92400e" },
      danger:  { bg: "#fef2f2", border: "#fecaca", text: "#991b1b" },
    } as const;
    const t = toneStyles[opts.tone ?? "neutral"];
    const detailsHtml = opts.details?.length
      ? `<div style="background:${t.bg};border:1px solid ${t.border};border-radius:12px;padding:16px 20px;margin:0 0 24px">
          <table width="100%" cellpadding="0" cellspacing="0">
            ${opts.details.map((d) => `<tr><td style="font-size:13px;color:#64748b;padding:4px 0">${d.label}</td><td style="font-size:13px;color:${t.text};font-weight:600;text-align:right;padding:4px 0">${d.value}</td></tr>`).join("")}
          </table>
        </div>`
      : "";
    const ctaHtml = opts.ctaLabel && opts.ctaLink
      ? `<div style="text-align:center;margin:28px 0">
          <a href="${opts.ctaLink}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">${opts.ctaLabel} →</a>
        </div>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">${opts.heading}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi ${opts.firstName}, ${opts.message}</p>
      ${detailsHtml}
      ${ctaHtml}
    `;
  }

  private professorGrantedBody(firstName: string, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">An administrator has granted you <strong>Professor</strong> access on PAII. You can now manage courses, grade assignments, and access the professor tools from your dashboard.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Go to Dashboard</a>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;line-height:1.6">Or copy this link into your browser:</p>
      <p style="margin:0 0 24px;font-size:12px;color:#94a3b8;word-break:break-all">${link}</p>
      <p style="margin:0;font-size:13px;color:#94a3b8">If you weren't expecting this, contact PAII support.</p>
    `;
  }

  private courseApprovedBody(firstName: string, courseTitle: string, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6">Good news — your course <strong>${courseTitle}</strong> has been reviewed and approved. It's now part of the PAII course catalog, and you can share it with your students at any time.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">View My Courses</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8">Or copy this link into your browser: ${link}</p>
    `;
  }

  private courseRejectedBody(firstName: string, courseTitle: string, reason: string, link: string): string {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6">Your course <strong>${courseTitle}</strong> wasn't approved for the public PAII catalog this time. It's still fully usable — you can keep sharing it privately with your own students, or revise and resubmit it.</p>
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:13px;font-weight:700;color:#991b1b">Reviewer feedback</p>
        <p style="margin:6px 0 0;font-size:14px;color:#7f1d1d">${esc(reason)}</p>
      </div>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">View My Courses</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8">Or copy this link into your browser: ${link}</p>
    `;
  }

  private employeeInviteBody(firstName: string, orgName: string, certTitles: string[], link: string): string {
    const certList = certTitles.map(t => `<li style="margin:0 0 4px">${t}</li>`).join("");
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6"><strong>${orgName}</strong> has enrolled you in PAII to work toward the following certification${certTitles.length > 1 ? "s" : ""}:</p>
      <ul style="margin:0 0 24px;padding-left:20px;font-size:15px;color:#0f172a">${certList}</ul>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Set a password to activate your account and get started.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Set Your Password</a>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;line-height:1.6">Or copy this link into your browser:</p>
      <p style="margin:0 0 24px;font-size:12px;color:#94a3b8;word-break:break-all">${link}</p>
      <p style="margin:0;font-size:13px;color:#94a3b8">This link expires in 1 hour. If you weren't expecting this, contact ${orgName} or PAII support.</p>
    `;
  }

  private studentInviteBody(firstName: string, professorName: string, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6"><strong>${professorName}</strong> has invited you to join PAII. Set a password to activate your account — your professor will be able to share courses with you once you're set up.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Set Your Password</a>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;line-height:1.6">Or copy this link into your browser:</p>
      <p style="margin:0 0 24px;font-size:12px;color:#94a3b8;word-break:break-all">${link}</p>
      <p style="margin:0;font-size:13px;color:#94a3b8">This link expires in 1 hour. If you weren't expecting this, contact PAII support.</p>
    `;
  }

  private courseInvitationBody(firstName: string, professorName: string, courseTitle: string, isPaid: boolean, isRecommendation: boolean, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6"><strong>${professorName}</strong> ${isRecommendation ? "recommends a course for you" : "has invited you to join a course"}:</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:16px;font-weight:700;color:#0f172a">${courseTitle}</p>
        <p style="margin:6px 0 0;font-size:13px;color:#94a3b8">${isPaid ? "Payment required to enroll" : "Free"}</p>
      </div>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Sign in to your PAII dashboard to accept or decline this invitation.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">View Invitation</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8">If you weren't expecting this, you can safely ignore this email.</p>
    `;
  }

  private certificationRecommendationBody(firstName: string, professorName: string, certTitle: string, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6"><strong>${professorName}</strong> recommends a certification for you:</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:16px;font-weight:700;color:#0f172a">${certTitle}</p>
      </div>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Sign in to your PAII portal to learn more and start your application.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">View Certifications</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8">If you weren't expecting this, you can safely ignore this email.</p>
    `;
  }

  private programRecommendationBody(firstName: string, professorName: string, programTitle: string, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6"><strong>${professorName}</strong> recommends a program for you:</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:16px;font-weight:700;color:#0f172a">${programTitle}</p>
      </div>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Sign in to your PAII portal to learn more and enroll.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">View Programs</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8">If you weren't expecting this, you can safely ignore this email.</p>
    `;
  }

  private resetBody(firstName: string, link: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">We received a request to reset your PAII account password. Click the button below to choose a new password.</p>
      <div style="text-align:center;margin:32px 0">
        <a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Reset Password</a>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;line-height:1.6">Or copy this link into your browser:</p>
      <p style="margin:0 0 24px;font-size:12px;color:#94a3b8;word-break:break-all">${link}</p>
      <p style="margin:0;font-size:13px;color:#94a3b8">This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email — your password will not be changed.</p>
    `;
  }

  private purchaseBody(opts: { firstName: string; itemName: string; amount: number; currency: string; receiptUrl: string | null }): string {
    const formatted = new Intl.NumberFormat("en-US", { style: "currency", currency: opts.currency.toUpperCase() }).format(opts.amount);
    const receiptRow = opts.receiptUrl
      ? `<p style="margin:24px 0;text-align:center"><a href="${opts.receiptUrl}" style="display:inline-block;background:#f8fafc;color:#0f172a;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:10px;border:1px solid #e2e8f0">View Receipt →</a></p>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${opts.firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your payment was successful. Here's a summary of your order.</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:6px 0;border-bottom:1px solid #e2e8f0">Item</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:6px 0;border-bottom:1px solid #e2e8f0">${opts.itemName}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:6px 0">Amount Paid</td><td style="font-size:18px;color:#0f172a;font-weight:900;text-align:right;padding:6px 0">${formatted}</td></tr>
        </table>
      </div>
      ${receiptRow}
      <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">You can view your enrollment and start learning from your <a href="${this.frontendUrl}/learn" style="color:#3b82f6">learning portal</a>.</p>
    `;
  }

  private freeEnrollmentBody(opts: { firstName: string; itemName: string; type: "course" | "certification" }): string {
    const isCert = opts.type === "certification";
    const introText = isCert
      ? "Your application for the following certification program has been submitted and is now pending admin review — you'll get a separate email once it's approved:"
      : "You've been enrolled in the following course:";
    const badgeLabel = isCert ? "Pending Review" : "Free Enrollment";
    const ctaUrl = isCert ? `${this.frontendUrl}/certificates` : `${this.frontendUrl}/learn`;
    const ctaLabel = isCert ? "Track Application →" : "Start Learning →";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${opts.firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">${introText}</p>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
        <p style="margin:0;font-size:18px;font-weight:900;color:#15803d">${opts.itemName}</p>
        <p style="margin:6px 0 0;font-size:13px;color:#16a34a">${badgeLabel}</p>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${ctaUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">${ctaLabel}</a>
      </div>
    `;
  }

  private certificateBody(opts: { firstName: string; certTitle: string; certAcronym: string; certNumber: string; expiresAt: Date; verificationUrl: string }): string {
    const expiryStr = opts.expiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Congratulations, ${opts.firstName}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">You've successfully earned your PAII certificate. This is a significant professional achievement.</p>
      <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #fcd34d;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
        <p style="margin:0 0 4px;font-size:28px;font-weight:900;color:#92400e;letter-spacing:2px">${opts.certAcronym}</p>
        <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#78350f">${opts.certTitle}</p>
        <p style="margin:0;font-size:12px;color:#92400e;letter-spacing:1px">CERTIFICATE NO. ${opts.certNumber}</p>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Valid Until</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">${expiryStr}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Verify At</td><td style="font-size:13px;text-align:right;padding:4px 0"><a href="${opts.verificationUrl}" style="color:#3b82f6">paii.ca/verify</a></td></tr>
        </table>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${this.frontendUrl}/certificates" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Certificate →</a>
      </div>
    `;
  }

  private examBookedBody(opts: { firstName: string; certTitle: string; sessionTitle: string; examDate: string; meetingLink: string | null }): string {
    const linkRow = opts.meetingLink
      ? `<tr><td style="font-size:13px;color:#64748b;padding:5px 0">Meeting Link</td><td style="font-size:13px;text-align:right;padding:5px 0"><a href="${opts.meetingLink}" style="color:#3b82f6">Join Session</a></td></tr>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam Confirmed, ${opts.firstName}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your exam session for <strong>${opts.certTitle}</strong> has been booked successfully.</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Session</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">${opts.sessionTitle}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Date &amp; Time</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">${opts.examDate}</td></tr>
          ${linkRow}
        </table>
      </div>
      <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">The exam link will become available in your portal 3 minutes before the session starts.</p>
      <div style="text-align:center;margin:24px 0">
        <a href="${this.frontendUrl}/learn" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8">Good luck on your exam!</p>
    `;
  }

  private examReminderBody(opts: { firstName: string; certTitle: string; sessionTitle: string; examDate: string; meetingLink: string | null }): string {
    const linkRow = opts.meetingLink
      ? `<tr><td style="font-size:13px;color:#1e40af;padding:5px 0">Meeting Link</td><td style="font-size:13px;text-align:right;padding:5px 0"><a href="${opts.meetingLink}" style="color:#3b82f6">Join Session</a></td></tr>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam Tomorrow — ${opts.firstName}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">This is a friendly reminder that your <strong>${opts.certTitle}</strong> exam is scheduled for <strong>tomorrow</strong>.</p>
      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:20px 24px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#1e40af;padding:5px 0">Session</td><td style="font-size:13px;color:#1e3a8a;font-weight:600;text-align:right;padding:5px 0">${opts.sessionTitle}</td></tr>
          <tr><td style="font-size:13px;color:#1e40af;padding:5px 0">Date &amp; Time</td><td style="font-size:13px;color:#1e3a8a;font-weight:600;text-align:right;padding:5px 0">${opts.examDate}</td></tr>
          ${linkRow}
        </table>
      </div>
      <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">Make sure you're in a quiet space with a stable internet connection. Review your study materials tonight and get a good night's sleep.</p>
      <div style="text-align:center;margin:24px 0">
        <a href="${this.frontendUrl}/learn" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
      </div>
    `;
  }

  private examPassedBody(opts: { firstName: string; certTitle: string; score: number }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You Passed, ${opts.firstName}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Excellent work — you've passed your <strong>${opts.certTitle}</strong> exam.</p>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
        <p style="margin:0 0 4px;font-size:48px;font-weight:900;color:#15803d">${opts.score}%</p>
        <p style="margin:0;font-size:14px;color:#16a34a;font-weight:600;text-transform:uppercase;letter-spacing:1px">Passing Score</p>
      </div>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">Your certificate will be reviewed and issued by the PAII team. You'll receive a separate email once it's ready. Congratulations on this achievement!</p>
    `;
  }

  private examFailedBody(opts: { firstName: string; certTitle: string; score: number; attemptsLeft: number }): string {
    const attemptsMsg = opts.attemptsLeft > 0
      ? `You have <strong>${opts.attemptsLeft}</strong> retake attempt${opts.attemptsLeft !== 1 ? "s" : ""} remaining. You can book a new exam session from your portal.`
      : "You have no retake attempts remaining. Please contact <a href=\"mailto:support@paii.ca\" style=\"color:#3b82f6\">support@paii.ca</a> if you believe this is an error.";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam Result — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Unfortunately, you did not pass your <strong>${opts.certTitle}</strong> exam this time.</p>
      <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
        <p style="margin:0 0 4px;font-size:48px;font-weight:900;color:#c2410c">${opts.score}%</p>
        <p style="margin:0;font-size:14px;color:#ea580c;font-weight:600;text-transform:uppercase;letter-spacing:1px">Score — Did Not Pass</p>
      </div>
      <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">${attemptsMsg}</p>
      <div style="text-align:center;margin:24px 0">
        <a href="${this.frontendUrl}/learn" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
      </div>
    `;
  }

  private examPendingGradingBody(opts: { firstName: string; certTitle: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam Received, ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">We've received your <strong>${opts.certTitle}</strong> exam submission.</p>
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:24px;margin:0 0 24px">
        <p style="margin:0;font-size:13px;color:#92400e;line-height:1.6">Some of your answers (essay, open-ended, or interactive questions) need to be reviewed by a staff member before your final result is ready. You'll receive another email with your score as soon as grading is complete.</p>
      </div>
    `;
  }

  private examGradedBody(opts: { firstName: string; certTitle: string; score: number; passed: boolean; attemptsLeft: number }): string {
    const attemptsMsg = !opts.passed && opts.attemptsLeft > 0
      ? `You have <strong>${opts.attemptsLeft}</strong> retake attempt${opts.attemptsLeft !== 1 ? "s" : ""} remaining. You can book a new exam session from your portal.`
      : !opts.passed
        ? "You have no retake attempts remaining. Please contact <a href=\"mailto:support@paii.ca\" style=\"color:#3b82f6\">support@paii.ca</a> if you believe this is an error."
        : "Your certificate will be reviewed and issued by the PAII team. You'll receive a separate email once it's ready.";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">${opts.passed ? "You Passed" : "Exam Result"}, ${opts.firstName}${opts.passed ? "!" : ""}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">A staff member has finished reviewing your <strong>${opts.certTitle}</strong> exam${opts.passed ? " — congratulations!" : "."}</p>
      <div style="background:${opts.passed ? "#f0fdf4" : "#fff7ed"};border:1px solid ${opts.passed ? "#bbf7d0" : "#fed7aa"};border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
        <p style="margin:0 0 4px;font-size:48px;font-weight:900;color:${opts.passed ? "#15803d" : "#c2410c"}">${opts.score}%</p>
        <p style="margin:0;font-size:14px;color:${opts.passed ? "#16a34a" : "#ea580c"};font-weight:600;text-transform:uppercase;letter-spacing:1px">${opts.passed ? "Passing Score" : "Score — Did Not Pass"}</p>
      </div>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">${attemptsMsg}</p>
    `;
  }

  private gradingQueueAlertBody(opts: { studentName: string; certTitle: string; attemptId: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:22px;font-weight:900;color:#0f172a">New Exam Awaiting Grading</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6"><strong>${opts.studentName}</strong> submitted a <strong>${opts.certTitle}</strong> exam that includes answers needing manual review.</p>
      <div style="text-align:center;margin:24px 0">
        <a href="${this.examAdminUrl}/grading/${opts.attemptId}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Review & Grade →</a>
      </div>
    `;
  }

  private paymentFailedBody(opts: { firstName: string; itemName: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Payment Failed — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">We were unable to process your payment for <strong>${opts.itemName}</strong>.</p>
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:13px;color:#dc2626;line-height:1.6">Common reasons: insufficient funds, an expired card, or the transaction was declined by your card issuer. Please verify your payment details and try again.</p>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${this.frontendUrl}/cart" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Try Again →</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8">If this issue persists, please contact your bank or reach out to us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>.</p>
    `;
  }

  private refundBody(opts: { firstName: string; itemName: string; amount: number; currency: string; accessRevoked: boolean }): string {
    const formatted = new Intl.NumberFormat("en-US", { style: "currency", currency: opts.currency.toUpperCase() }).format(opts.amount);
    const accessRow = opts.accessRevoked
      ? `<tr><td style="font-size:13px;color:#64748b;padding:6px 0">Access</td><td style="font-size:13px;color:#dc2626;font-weight:700;text-align:right;padding:6px 0">Removed</td></tr>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${opts.firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your refund has been processed. Depending on your bank, it may take 5–10 business days to appear on your statement.</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:6px 0;border-bottom:1px solid #e2e8f0">Item</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:6px 0;border-bottom:1px solid #e2e8f0">${opts.itemName}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:6px 0">Amount Refunded</td><td style="font-size:18px;color:#0f172a;font-weight:900;text-align:right;padding:6px 0">${formatted}</td></tr>
          ${accessRow}
        </table>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">Questions about this refund? Contact us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>.</p>
    `;
  }

  private certificateRevokedBody(opts: { firstName: string; certTitle: string; certAcronym: string; certNumber: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Certificate Update — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your PAII certificate has been revoked. Please review the details below.</p>
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:20px 24px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Certification</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">${opts.certAcronym} — ${opts.certTitle}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Certificate No.</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">${opts.certNumber}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Status</td><td style="font-size:13px;color:#dc2626;font-weight:700;text-align:right;padding:4px 0">Revoked</td></tr>
        </table>
      </div>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">If you believe this is an error or would like to appeal this decision, please contact us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>.</p>
    `;
  }

  private certificateRenewedBody(opts: { firstName: string; certTitle: string; certAcronym: string; certNumber: string; newExpiresAt: Date; verificationUrl: string }): string {
    const newExpiryStr = opts.newExpiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Renewed, ${opts.firstName}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your PAII certificate has been successfully renewed. Thanks for keeping your credential current.</p>
      <div style="background:linear-gradient(135deg,#f0fdf4,#bbf7d0);border:1px solid #86efac;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
        <p style="margin:0 0 4px;font-size:28px;font-weight:900;color:#15803d;letter-spacing:2px">${opts.certAcronym}</p>
        <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#166534">${opts.certTitle}</p>
        <p style="margin:0;font-size:12px;color:#15803d;letter-spacing:1px">CERTIFICATE NO. ${opts.certNumber}</p>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:4px 0">New Valid Until</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">${newExpiryStr}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Verify At</td><td style="font-size:13px;text-align:right;padding:4px 0"><a href="${opts.verificationUrl}" style="color:#3b82f6">paii.ca/verify</a></td></tr>
        </table>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${this.frontendUrl}/certificates" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Certificate →</a>
      </div>
    `;
  }

  private certificateExpiringBody(opts: { firstName: string; certTitle: string; certAcronym: string; expiresAt: Date; daysRemaining: number; pduEarned: number; pduRequired: number; renewalFee: number; renewLink: string }): string {
    const expiryStr = opts.expiresAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const pduMet = opts.pduEarned >= opts.pduRequired;
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Renewal Reminder — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your <strong>${opts.certAcronym} — ${opts.certTitle}</strong> certificate expires on <strong>${expiryStr}</strong> (${opts.daysRemaining} day${opts.daysRemaining !== 1 ? "s" : ""} from now).</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:5px 0">PDUs Earned</td><td style="font-size:13px;font-weight:600;text-align:right;padding:5px 0;color:${pduMet ? "#15803d" : "#0f172a"}">${opts.pduEarned} / ${opts.pduRequired}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Renewal Fee</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">$${opts.renewalFee}</td></tr>
        </table>
      </div>
      <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">${pduMet
        ? "You've met the PDU requirement — you can renew right away."
        : "Complete more prep courses linked to this certification to earn the remaining PDUs before you can renew."}</p>
      <div style="text-align:center;margin:24px 0">
        <a href="${opts.renewLink}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Review Renewal →</a>
      </div>
    `;
  }

  private certificateLapsedBody(opts: { firstName: string; certTitle: string; certAcronym: string; expiredAt: Date; contactUrl: string }): string {
    const expiredAtStr = opts.expiredAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Renewal Window Closed — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your <strong>${opts.certAcronym} — ${opts.certTitle}</strong> certificate expired on ${expiredAtStr}, and its renewal window has now closed. It can no longer be renewed through your portal.</p>
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:13px;color:#dc2626;line-height:1.6">To earn this credential again, you'll need to reapply and complete the certification program from the start.</p>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${opts.contactUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Contact Us →</a>
      </div>
    `;
  }

  private registrationExpiredBody(opts: { firstName: string; certTitle: string; certAcronym: string; enrolledAt: Date; registerUrl: string }): string {
    const enrolledAtStr = opts.enrolledAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Registration Expired — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">You registered for the <strong>${opts.certAcronym} — ${opts.certTitle}</strong> certification on ${enrolledAtStr}, but didn't book or sit your exam within the registration window. Your registration has now expired.</p>
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:13px;color:#dc2626;line-height:1.6">To continue toward this certification, you'll need to register (and pay) again.</p>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${opts.registerUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Register Again →</a>
      </div>
    `;
  }

  private retakeExpiredBody(opts: { firstName: string; certTitle: string; certAcronym: string; failedAt: Date; registerUrl: string }): string {
    const failedAtStr = opts.failedAt.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Retake Window Closed — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">You didn't pass your <strong>${opts.certAcronym} — ${opts.certTitle}</strong> exam attempt on ${failedAtStr}, and the window to use your included retake has now closed.</p>
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0;font-size:13px;color:#dc2626;line-height:1.6">To continue toward this certification, you'll need to register (and pay) again.</p>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${opts.registerUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Register Again →</a>
      </div>
    `;
  }

  private applicationApprovedBody(opts: { firstName: string; certTitle: string; certAcronym: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Application Approved, ${opts.firstName}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Great news — your application for the <strong>${opts.certAcronym}</strong> certification program has been reviewed and approved.</p>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
        <p style="margin:0;font-size:22px;font-weight:900;color:#15803d">${opts.certAcronym}</p>
        <p style="margin:4px 0 0;font-size:13px;color:#16a34a">${opts.certTitle}</p>
        <p style="margin:8px 0 0;font-size:12px;color:#22c55e;font-weight:700;text-transform:uppercase;letter-spacing:1px">Approved</p>
      </div>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">You are now officially enrolled. Log in to your portal to access your study materials and schedule your exam session.</p>
      <div style="text-align:center;margin:28px 0">
        <a href="${this.frontendUrl}/learn" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
      </div>
    `;
  }

  private applicationCvRequestedBody(opts: { firstName: string; certTitle: string; certAcronym: string; message: string; uploadUrl: string }): string {
    const note = opts.message
      ? `<div style="background:#f0fdfa;border:1px solid #99f6e4;border-left:4px solid #0d9488;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0 0 6px;font-size:11px;font-weight:700;color:#0f766e;text-transform:uppercase;letter-spacing:1px">Note from PAII Admissions</p>
        <p style="margin:0;font-size:14px;color:#134e4a;line-height:1.6">${opts.message}</p>
      </div>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">We need your CV, ${opts.firstName}</p>
      <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6">To continue reviewing your application for the <strong>${opts.certAcronym} — ${opts.certTitle}</strong> certification, our admissions team needs a copy of your most recent CV / résumé.</p>
      ${note}
      <p style="margin:0 0 8px;font-size:15px;color:#64748b;line-height:1.6">Sign in, open your application and upload your CV as a <strong>PDF or Word (.docx)</strong> file. That's all: there's nothing else to submit, and we'll be notified as soon as it arrives.</p>
      <div style="text-align:center;margin:28px 0">
        <a href="${opts.uploadUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Upload my CV →</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">Questions? Reply to this email or write to <a href="mailto:support@paii.ca" style="color:#0d9488">support@paii.ca</a>.</p>
    `;
  }

  private applicationDocumentsRequestedBody(opts: { firstName: string; certTitle: string; certAcronym: string; message: string; uploadUrl: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Documents requested, ${opts.firstName}</p>
      <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6">Our admissions team is reviewing your application for the <strong>${opts.certAcronym} — ${opts.certTitle}</strong> certification and needs the following from you before the review can continue:</p>
      <div style="background:#f0fdfa;border:1px solid #99f6e4;border-left:4px solid #0d9488;border-radius:12px;padding:16px 20px;margin:0 0 24px">
        <p style="margin:0 0 6px;font-size:11px;font-weight:700;color:#0f766e;text-transform:uppercase;letter-spacing:1px">Message from PAII Admissions</p>
        <p style="margin:0;font-size:14px;color:#134e4a;line-height:1.6">${opts.message}</p>
      </div>
      <p style="margin:0 0 8px;font-size:15px;color:#64748b;line-height:1.6">Sign in, open your application, upload the requested files, and press <strong>Submit documents</strong>.</p>
      <div style="text-align:center;margin:28px 0">
        <a href="${opts.uploadUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Upload documents →</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">Questions? Reply to this email or write to <a href="mailto:support@paii.ca" style="color:#0d9488">support@paii.ca</a>.</p>
    `;
  }

  private applicationRejectedBody(opts: { firstName: string; certTitle: string; certAcronym: string; reason: string | null }): string {
    const reasonSection = opts.reason
      ? `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px"><p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#dc2626;text-transform:uppercase;letter-spacing:0.5px">Reason for Decision</p><p style="margin:0;font-size:13px;color:#7f1d1d;line-height:1.6">${opts.reason}</p></div>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Application Update — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">After careful review, we are unable to approve your application for the <strong>${opts.certAcronym} — ${opts.certTitle}</strong> certification at this time.</p>
      ${reasonSection}
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">If you have questions about this decision or believe you meet the eligibility requirements, please contact us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>. You may reapply once the noted requirements are met.</p>
    `;
  }

  private institutionApplicationReceivedBody(opts: { firstName: string; institutionName: string; referenceNumber: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Thanks, ${opts.firstName}!</p>
      <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6">We received <strong>${opts.institutionName}</strong>'s Academic Partnerships application. Our team reviews every application personally — we'll follow up at this email once we've taken a look.</p>
      <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:14px 20px;margin:0 0 24px"><p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#0d9488;text-transform:uppercase;letter-spacing:0.5px">Reference Number</p><p style="margin:0;font-size:15px;color:#134e4a;font-weight:700">${opts.referenceNumber}</p></div>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">Questions in the meantime? Reach us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a> and mention your reference number.</p>
    `;
  }

  private institutionApplicationRejectedBody(opts: { firstName: string; institutionName: string; reason: string | null }): string {
    const reasonSection = opts.reason
      ? `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px"><p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#dc2626;text-transform:uppercase;letter-spacing:0.5px">Reason</p><p style="margin:0;font-size:13px;color:#7f1d1d;line-height:1.6">${opts.reason}</p></div>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Application Update — ${opts.firstName}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">After review, we're unable to approve <strong>${opts.institutionName}</strong>'s Academic Partnerships application at this time.</p>
      ${reasonSection}
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">Questions about this decision? Reach us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a> — you're welcome to reapply once any noted concerns are addressed.</p>
    `;
  }

  private institutionApplicationApprovedBody(opts: { firstName: string; institutionName: string; referenceNumber: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Welcome aboard, ${opts.firstName}!</p>
      <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6"><strong>${opts.institutionName}</strong>'s Academic Partnerships application (${opts.referenceNumber}) has been approved. A separate email is on its way with your academia.paii.ca sign-in details — that's where you'll manage your institution's PAII access.</p>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">Questions? Reach us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>.</p>
    `;
  }

  private institutionApplicationInfoRequestedBody(opts: { firstName: string; institutionName: string; referenceNumber: string; message: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">One more thing, ${opts.firstName}</p>
      <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6">Before we can finish reviewing <strong>${opts.institutionName}</strong>'s application (${opts.referenceNumber}), we need a bit more information:</p>
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:16px 20px;margin:0 0 24px"><p style="margin:0;font-size:14px;color:#78350f;line-height:1.6">${opts.message}</p></div>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">Just reply to this email at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a> with the details and we'll continue the review.</p>
    `;
  }

  private affiliateInviteBody(senderName: string, recipientName: string, inviteLink: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${recipientName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6"><strong>${senderName}</strong> has personally invited you to join the Professional Artificial Intelligence Institute (PAII) — where professionals earn industry-recognized AI certifications that set them apart.</p>
      <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #fcd34d;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
        <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:1px">You're Invited</p>
        <p style="margin:0;font-size:15px;color:#78350f;line-height:1.5">Create your free account and start your AI certification journey today.</p>
      </div>
      <div style="text-align:center;margin:32px 0">
        <a href="${inviteLink}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Create My Account →</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">This invitation was sent by ${senderName}. If you didn't expect this email, you can safely ignore it.</p>
    `;
  }

  private affiliateApprovedBody(firstName: string, referralCode: string, dashboardLink: string): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Congratulations, ${firstName}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your application to become a PAII Sales Rep has been approved. You can now start referring students and earning commission on every certification they purchase.</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
        <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:1px">Your Referral Code</p>
        <p style="margin:0;font-size:22px;font-weight:900;color:#0f172a;letter-spacing:1px">${referralCode}</p>
      </div>
      <div style="text-align:center;margin:32px 0">
        <a href="${dashboardLink}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Go to Your Dashboard →</a>
      </div>
      <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">From your dashboard you can share your referral link, track leads, and view your commission earnings.</p>
    `;
  }

  private eventRegisteredBody(opts: {
    name: string; eventTitle: string; eventDate: string; location: string; meetingLink?: string;
    amountPaid?: number; currency?: string; receiptUrl?: string | null;
  }): string {
    const linkRow = opts.meetingLink
      ? `<tr><td style="font-size:13px;color:#64748b;padding:5px 0">Meeting Link</td><td style="font-size:13px;text-align:right;padding:5px 0"><a href="${opts.meetingLink}" style="color:#3b82f6">Join Session</a></td></tr>`
      : "";
    const amountRow = opts.amountPaid
      ? `<tr><td style="font-size:13px;color:#64748b;padding:5px 0">Amount Paid</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">${new Intl.NumberFormat("en-US", { style: "currency", currency: (opts.currency ?? "usd").toUpperCase() }).format(opts.amountPaid)}</td></tr>`
      : "";
    const receiptRow = opts.receiptUrl
      ? `<p style="margin:24px 0 0;text-align:center"><a href="${opts.receiptUrl}" style="display:inline-block;background:#f8fafc;color:#0f172a;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:10px;border:1px solid #e2e8f0">View Receipt →</a></p>`
      : "";
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You're Registered, ${opts.name}!</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your spot for <strong>${opts.eventTitle}</strong> is confirmed. Here are the details:</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="font-size:13px;color:#64748b;padding:5px 0">When</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">${opts.eventDate}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Where</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">${opts.location}</td></tr>
          ${linkRow}
          ${amountRow}
        </table>
      </div>
      ${receiptRow}
      <p style="margin:24px 0 0;font-size:13px;color:#94a3b8;line-height:1.6">We'll send any updates about this event to this email address. See you there!</p>
    `;
  }

  private eventAnnouncementBody(opts: { firstName: string; eventTitle: string; eventDate: string; eventSummary: string; registerUrl: string }): string {
    return `
      <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi ${opts.firstName},</p>
      <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">We're hosting a new event you might be interested in:</p>
      <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #fcd34d;border-radius:12px;padding:24px;margin:0 0 24px">
        <p style="margin:0 0 6px;font-size:19px;font-weight:900;color:#78350f">${opts.eventTitle}</p>
        <p style="margin:0 0 10px;font-size:13px;color:#92400e">${opts.eventDate}</p>
        ${opts.eventSummary ? `<p style="margin:0;font-size:14px;color:#78350f;line-height:1.5">${opts.eventSummary}</p>` : ""}
      </div>
      <div style="text-align:center;margin:32px 0">
        <a href="${opts.registerUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Register Now →</a>
      </div>
    `;
  }

  // ─── Shell wrapper ────────────────────────────────────────────────────────────

  // Shared chrome for every default (non-admin-customized) transactional
  // email. Falls back to the marketing site's white logo asset when no
  // custom site_logo_url is configured — a bare relative path (the
  // frontend's own fallback) can't resolve inside an email client, so this
  // always needs an absolute URL.
  private async wrapper(body: string): Promise<string> {
    const all = await this.settings.getAll();
    const configuredLogo = all["site_logo_url"];
    const logoUrl = configuredLogo?.startsWith("http") ? configuredLogo : "https://www.paii.ca/paii.logo.white.png";
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f7f8fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden">
        <tr><td style="background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);padding:32px 40px;text-align:center">
          <img src="${logoUrl}" alt="Professional Artificial Intelligence Institute" height="32" style="height:32px;width:auto;display:inline-block;border:0" />
          <p style="margin:8px 0 0;color:rgba(255,255,255,0.5);font-size:13px">paii.ca</p>
        </td></tr>
        <tr><td style="padding:40px">${body}</td></tr>
        <tr><td style="padding:20px 40px;border-top:1px solid #f1f5f9;text-align:center">
          <p style="margin:0;font-size:12px;color:#cbd5e1">© ${new Date().getFullYear()} Professional Artificial Intelligence Institute. All rights reserved.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  }
}
