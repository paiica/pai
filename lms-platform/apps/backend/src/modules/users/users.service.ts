import { Injectable, NotFoundException, BadRequestException, ConflictException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Role } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { EmailService } from "../email/email.service";
import { MailService } from "../mail/mail.service";
import { CertificatesService } from "../certificates/certificates.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { SupportService } from "../support/support.service";
import { toCsv } from "../../common/utils/csv";
import { STUDENT_VISIBLE_COURSE_STATUSES, STUDENT_VISIBLE_COURSE_STATUSES_SQL, courseCompletionSql, courseCompletionInfo } from "../../common/utils/required-course-progress";

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private email: EmailService,
    private config: ConfigService,
    private mail: MailService,
    private certificates: CertificatesService,
    private auditLog: AuditLogService,
    private support: SupportService,
  ) {}

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true, email: true, role: true, is_active: true,
        email_verified: true, last_login_at: true,
        created_at: true, updated_at: true,
        last_organization: { select: { id: true, name: true } },
      },
    });
    if (!user) throw new NotFoundException("User not found");

    // Use raw SQL so new schema columns (nationality, addresses, etc.) are always returned
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.profiles WHERE "user_id" = $1`,
      id,
    );
    return { ...user, profile: rows[0] ?? null };
  }

  // Module-by-module progress for the admin student profile's "Courses &
  // Learning" tab: for each certification enrollment (its own modules) and
  // each course the student can study (direct enrollments plus free
  // required courses bundled into an active certification), the published
  // modules and lessons the student sees in the player, which lessons are
  // complete and when, and the last time they touched any of them.
  // LessonProgress is one row per student and lesson, so progress is read
  // by user and lesson whichever player recorded it.
  async adminGetStudentLearningProgress(userId: string) {
    const [enrollments, courseEnrollments] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { user_id: userId },
        select: { id: true, certification_id: true, status: true },
      }),
      this.prisma.courseEnrollment.findMany({
        where: { user_id: userId },
        select: { course_id: true },
      }),
    ]);

    const activeCertIds = [...new Set(enrollments.filter((e) => e.status === "active").map((e) => e.certification_id))];
    const bundled = activeCertIds.length
      ? await this.prisma.courseCertRecommendation.findMany({
          where: { certification_id: { in: activeCertIds }, is_required: true, is_free: true, course: { status: { in: [...STUDENT_VISIBLE_COURSE_STATUSES] } } },
          select: { course_id: true },
        })
      : [];

    const certIds = [...new Set(enrollments.map((e) => e.certification_id))];
    const courseIds = [...new Set([...courseEnrollments.map((c) => c.course_id), ...bundled.map((b) => b.course_id)])];
    if (!certIds.length && !courseIds.length) return { certifications: {}, courses: {} };

    const modules = await this.prisma.module.findMany({
      where: {
        is_published: true,
        OR: [
          ...(certIds.length ? [{ certification_id: { in: certIds } }] : []),
          ...(courseIds.length ? [{ course_id: { in: courseIds } }] : []),
        ],
      },
      orderBy: { sort_order: "asc" },
      select: {
        id: true, title: true, certification_id: true, course_id: true,
        lessons: {
          where: { is_published: true, visible_in_structure: true },
          orderBy: { sort_order: "asc" },
          select: { id: true, title: true, type: true },
        },
      },
    });

    const lessonIds = modules.flatMap((m) => m.lessons.map((l) => l.id));
    const progressRows = lessonIds.length
      ? await this.prisma.lessonProgress.findMany({
          where: { user_id: userId, lesson_id: { in: lessonIds } },
          select: { lesson_id: true, completed: true, completed_at: true, updated_at: true },
        })
      : [];
    const progressByLesson = new Map(progressRows.map((p) => [p.lesson_id, p]));

    const summarize = (mods: typeof modules) => {
      let completedLessons = 0;
      let totalLessons = 0;
      let lastActivity: Date | null = null;
      const outModules = mods.map((m) => {
        const lessons = m.lessons.map((l) => {
          const p = progressByLesson.get(l.id);
          if (p?.updated_at && (!lastActivity || p.updated_at > lastActivity)) lastActivity = p.updated_at;
          return {
            id: l.id, title: l.title, type: l.type,
            completed: !!p?.completed,
            completed_at: p?.completed ? p.completed_at : null,
            opened: !!p,
          };
        });
        const done = lessons.filter((l) => l.completed).length;
        completedLessons += done;
        totalLessons += lessons.length;
        return { id: m.id, title: m.title, completed_count: done, total_count: lessons.length, lessons };
      });
      return {
        completed_lessons: completedLessons,
        total_lessons: totalLessons,
        last_activity_at: lastActivity as Date | null,
        modules: outModules,
      };
    };

    const certifications: Record<string, ReturnType<typeof summarize>> = {};
    for (const e of enrollments) {
      certifications[e.id] = summarize(modules.filter((m) => m.certification_id === e.certification_id));
    }
    const courses: Record<string, ReturnType<typeof summarize>> = {};
    for (const courseId of courseIds) {
      courses[courseId] = summarize(modules.filter((m) => m.course_id === courseId));
    }
    return { certifications, courses };
  }

  // Full cross-domain view of one student for the admin "Students" tab —
  // certification enrollments (+ certificate/renewal, exam attempts,
  // bookings, assignments), prep-course enrollments (+ assignments),
  // and payment history, all in one call.
  async adminGetStudentDetail(userId: string) {
    const base = await this.findById(userId);

    const [enrollments, courseEnrollments, payments, applications, labSandboxAccess, affiliationRows, notifications, supportTickets, emails] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { user_id: userId },
        include: {
          certification: {
            select: {
              id: true, acronym: true, title: true, level: true,
              validity_years: true, renewal_pdu_required: true,
              renewal_window_days: true, renewal_grace_period_days: true,
              renewal_fee: true,
            },
          },
          application: {
            select: { id: true, status: true, payment_status: true, amount_paid: true, paid_at: true, reviewed_at: true, rejection_reason: true },
          },
          organization: { select: { id: true, name: true } },
          certificate: true,
          exam_attempts: { orderBy: { started_at: "desc" }, take: 5 },
          exam_bookings: {
            include: { exam_session: { select: { id: true, title: true, scheduled_at: true } } },
            orderBy: { booked_at: "desc" },
          },
          assignment_submissions: {
            include: { lesson: { select: { title: true } } },
            orderBy: { submitted_at: "desc" },
          },
        },
        orderBy: { enrolled_at: "desc" },
      }),
      this.prisma.courseEnrollment.findMany({
        where: { user_id: userId },
        include: {
          course: { select: { id: true, title: true, slug: true, pdu_value: true, certification_id: true, status: true } },
          assignment_submissions: {
            include: { lesson: { select: { title: true } } },
            orderBy: { submitted_at: "desc" },
          },
        },
        orderBy: { enrolled_at: "desc" },
      }),
      this.prisma.payment.findMany({ where: { user_id: userId }, orderBy: { created_at: "desc" } }),
      // Standalone list — distinct from the summary already nested under
      // each Enrollment above, this is every Application row regardless of
      // whether it ever resulted in an enrollment, with its uploaded
      // documents, for the profile's own Applications tab.
      this.prisma.application.findMany({
        where: { user_id: userId },
        include: {
          certification: { select: { id: true, acronym: true, title: true } },
          documents: true,
        },
        orderBy: { created_at: "desc" },
      }),
      this.prisma.labSandboxAccess.findUnique({ where: { user_id: userId } }),
      // Same subquery shape as the admin students LIST query — a student's
      // own institution/org membership, most recent, name only.
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT
          (SELECT name FROM (
             SELECT o.name, e2.enrolled_at AS ts FROM lms.enrollments e2
             JOIN lms.organizations o ON o.id = e2.organization_id
             WHERE e2.user_id = $1 AND e2.organization_id IS NOT NULL
             UNION ALL
             SELECT o2.name, om.created_at AS ts FROM lms.organization_memberships om
             JOIN lms.organizations o2 ON o2.id = om.organization_id
             WHERE om.user_id = $1
           ) combined ORDER BY ts DESC LIMIT 1) AS organization_name,
          (SELECT i.name FROM lms.institution_memberships im
           JOIN lms.institutions i ON i.id = im.institution_id
           WHERE im.user_id = $1 AND im.role = 'student' AND im.status = 'active'
           ORDER BY im.created_at DESC LIMIT 1) AS institution_name
      `, userId),
      // In-app notifications (the bell in the student portal).
      this.prisma.notification.findMany({ where: { user_id: userId }, orderBy: { created_at: "desc" }, take: 100 }),
      this.support.listForUser(userId),
      // Emails sent to this student, from the email log (MailService.send).
      // Matched by account or by address, so emails sent to the address
      // before it was linked to the account show too.
      this.prisma.emailLog.findMany({
        where: { OR: [{ user_id: userId }, ...(base?.email ? [{ to_email: String(base.email).toLowerCase() }] : [])] },
        orderBy: { created_at: "desc" },
        take: 200,
        select: { id: true, to_email: true, template: true, subject: true, status: true, error: true, created_at: true },
      }),
    ]);

    // Attach PDU-earned + eligibility to each issued certificate — same
    // computation CertificatesService.getRenewalProgress uses, scoped the
    // same way (only activity since the certificate was last renewed, or
    // issued if never renewed, counts).
    const enrollmentsWithRenewal = await Promise.all(
      enrollments.map(async (e) => {
        if (!e.certificate || !e.certification) return e;
        const sinceDate = e.certificate.renewed_at ?? e.certificate.issued_at;
        const pduEarned = await this.certificates.computePduEarned(userId, e.certification.id, sinceDate);
        const pduRequired = e.certification.renewal_pdu_required;
        const windowOpensAt = new Date(e.certificate.expires_at);
        windowOpensAt.setDate(windowOpensAt.getDate() - e.certification.renewal_window_days);
        const hardDeadline = new Date(e.certificate.expires_at);
        hardDeadline.setDate(hardDeadline.getDate() + e.certification.renewal_grace_period_days);
        const now = new Date();
        const eligible =
          pduRequired > 0 &&
          e.certificate.status !== "lapsed" && e.certificate.status !== "revoked" &&
          now >= windowOpensAt && now <= hardDeadline && pduEarned >= pduRequired;

        return {
          ...e,
          certificate: {
            ...e.certificate,
            pdu_earned: pduEarned,
            pdu_required: pduRequired,
            renewal_window_opens_at: windowOpensAt,
            renewal_hard_deadline: hardDeadline,
            renewal_eligible: eligible,
          },
        };
      }),
    );

    // Free required courses bundled into an active certification merge their
    // lessons directly into that certification's player instead of getting
    // their own CourseEnrollment row (see getMyAllCourses in
    // prep-courses.service.ts for the student-facing equivalent of this same
    // stitch) — without this, a student's bundled courses were invisible on
    // their admin profile even though they have real access to them.
    const bundledCourseEnrollments = await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT
        'bundled-' || e.id || '-' || c.id AS id,
        c.id AS course_id, c.title, c.slug, c.pdu_value, c.status,
        cert.acronym AS cert_acronym,
        e.enrolled_at,
        ${courseCompletionSql("e.user_id", "c.id")},
        (
          SELECT COUNT(*) FROM lms.lessons l
          JOIN lms.modules m ON m.id = l.module_id
          WHERE m.course_id = c.id AND l.is_published = true
        )::int AS total_lessons,
        (
          SELECT COUNT(*) FROM lms.lessons l
          JOIN lms.modules m ON m.id = l.module_id
          JOIN lms.lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = e.user_id AND lp.completed = true
          WHERE m.course_id = c.id AND l.is_published = true
        )::int AS completed_lessons,
        (
          SELECT MAX(lp.completed_at) FROM lms.lessons l
          JOIN lms.modules m ON m.id = l.module_id
          JOIN lms.lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = e.user_id AND lp.completed = true
          WHERE m.course_id = c.id AND l.is_published = true
        ) AS last_completed_at
      FROM lms.enrollments e
      JOIN lms.certifications cert ON cert.id = e.certification_id
      JOIN lms.course_cert_recommendations ccr
        ON ccr.certification_id = e.certification_id AND ccr.is_required = true AND ccr.is_free = true
      JOIN lms.courses c ON c.id = ccr.course_id
      WHERE e.user_id = $1 AND e.status = 'active' AND c.status IN ${STUDENT_VISIBLE_COURSE_STATUSES_SQL}
      ORDER BY e.enrolled_at DESC
    `, userId);

    const directCourseIds = new Set(courseEnrollments.map((ce) => ce.course_id));
    const bundledMapped = bundledCourseEnrollments
      .filter((b) => !directCourseIds.has(b.course_id))
      .map((b) => {
        const total = b.total_lessons ?? 0;
        const completedCount = b.completed_lessons ?? 0;
        const progress_percentage = total > 0 ? Math.round((completedCount / total) * 100) : 0;
        return {
          id: b.id,
          enrolled_at: b.enrolled_at,
          // Finished stays finished even if lessons were added later.
          ...courseCompletionInfo(b, progress_percentage === 100 ? b.last_completed_at : null),
          progress_percentage,
          amount_paid: 0,
          source: "certification" as const,
          cert_acronym: b.cert_acronym,
          course: { id: b.course_id, title: b.title, slug: b.slug, pdu_value: b.pdu_value, status: b.status },
          assignment_submissions: [],
        };
      });

    // Direct enrollments that duplicate a bundled course keep their own row
    // (it's what holds their progress, and admins can delete it), but carry
    // the certification so the profile still shows "Included with …".
    const includedBy = new Map<string, string>();
    for (const b of bundledCourseEnrollments) if (!includedBy.has(b.course_id)) includedBy.set(b.course_id, b.cert_acronym);
    const directWithInclusion = courseEnrollments.map((ce) => ({
      ...ce,
      included_with_acronym: includedBy.get(ce.course_id) ?? null,
    }));

    const allCourseEnrollments = [...directWithInclusion, ...bundledMapped];

    // Real timeline — every event is a timestamp already captured elsewhere
    // in this same payload, just reorganized newest-first. No new tracking,
    // and deliberately does NOT include login events, page views, or video
    // watches, because PAII doesn't record those today (see
    // activity_tracking_gaps below, surfaced rather than invented).
    const timeline = this.buildActivityTimeline(enrollmentsWithRenewal, allCourseEnrollments, payments, notifications);
    const mostRecentActivityAt = timeline[0]?.at ?? null;
    const engagement = this.classifyEngagement(base.last_login_at, mostRecentActivityAt);

    return {
      ...base,
      enrollments: enrollmentsWithRenewal,
      course_enrollments: allCourseEnrollments,
      payments,
      applications,
      lab_sandbox_access: labSandboxAccess,
      affiliation: {
        organization_name: affiliationRows[0]?.organization_name ?? null,
        institution_name: affiliationRows[0]?.institution_name ?? null,
      },
      notifications,
      support_tickets: supportTickets,
      emails,
      activity_timeline: timeline,
      engagement,
      // Explicit, not a UI afterthought — the spec this was built against
      // asked that unavailable tracking be reported rather than implied to
      // exist. These are genuinely absent from the schema today.
      activity_tracking_gaps: [
        "Individual login events (only the single most-recent login timestamp is kept)",
        "Page views and session history",
        "Video watch / lesson open-without-complete tracking",
      ],
    };
  }

  // Builds the Behaviour & Activity timeline purely by re-sorting timestamps
  // that already exist on rows this method already fetched — see the
  // comment at its call site for why this intentionally excludes anything
  // not actually tracked.
  private buildActivityTimeline(
    enrollments: any[], courseEnrollments: any[], payments: any[], notifications: any[],
  ): { at: Date; type: string; description: string; related?: string }[] {
    const events: { at: Date; type: string; description: string; related?: string }[] = [];

    for (const e of enrollments) {
      const certTitle = e.certification?.title;
      if (e.enrolled_at) events.push({ at: e.enrolled_at, type: "enrollment_created", description: `Enrolled in ${certTitle ?? "a certification"}`, related: certTitle });
      if (e.completed_at) events.push({ at: e.completed_at, type: "enrollment_completed", description: `Completed ${certTitle ?? "a certification"}`, related: certTitle });
      if (e.certificate?.issued_at) events.push({ at: e.certificate.issued_at, type: "certificate_issued", description: `Certificate issued — ${e.certificate.certificate_number}`, related: certTitle });
      if (e.certificate?.revoked_at) events.push({ at: e.certificate.revoked_at, type: "certificate_revoked", description: `Certificate revoked — ${e.certificate.certificate_number}`, related: certTitle });
      for (const attempt of e.exam_attempts ?? []) {
        if (attempt.submitted_at) events.push({ at: attempt.submitted_at, type: "exam_attempt", description: `Exam attempt #${attempt.attempt_number} — ${attempt.status}`, related: certTitle });
      }
      for (const sub of e.assignment_submissions ?? []) {
        if (sub.submitted_at) events.push({ at: sub.submitted_at, type: "assignment_submitted", description: `Assignment submitted — ${sub.lesson?.title ?? certTitle ?? ""}`, related: certTitle });
      }
    }

    for (const ce of courseEnrollments) {
      const courseTitle = ce.course?.title;
      if (ce.enrolled_at) events.push({ at: ce.enrolled_at, type: "course_enrollment_created", description: `Enrolled in ${courseTitle ?? "a course"}`, related: courseTitle });
      if (ce.completed_at) events.push({ at: ce.completed_at, type: "course_completed", description: `Completed ${courseTitle ?? "a course"}`, related: courseTitle });
    }

    for (const p of payments) {
      const at = p.succeeded_at ?? p.created_at;
      events.push({ at, type: "payment", description: `Payment ${p.status} — ${p.currency} ${p.amount}${p.description ? ` (${p.description})` : ""}` });
      if (p.refunded_at) events.push({ at: p.refunded_at, type: "payment_refunded", description: `Refund issued — ${p.currency} ${p.refund_amount ?? p.amount}` });
    }

    for (const n of notifications) {
      if (n.created_at) events.push({ at: n.created_at, type: "notification", description: n.title });
    }

    return events
      .filter((ev) => ev.at != null)
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }

  // Transparent, documented rule (not an AI guess) — the spec explicitly
  // required the classification logic be visible, not inferred. `rule`
  // is returned alongside `label` so the UI can show exactly why.
  private classifyEngagement(lastLoginAt: Date | null, mostRecentActivityAt: Date | null): { label: string; rule: string } {
    const daysSince = (d: Date | null) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000) : Infinity);
    const loginDays = daysSince(lastLoginAt);
    const activityDays = daysSince(mostRecentActivityAt);

    if (loginDays <= 7 && activityDays <= 30) {
      return { label: "Highly Active", rule: "Logged in within the last 7 days and has recorded activity within the last 30 days." };
    }
    if (loginDays <= 30) {
      return { label: "Active", rule: "Logged in within the last 30 days." };
    }
    if (loginDays <= 90) {
      return { label: "At Risk of Disengagement", rule: "Last login was 31-90 days ago." };
    }
    return { label: "Inactive", rule: lastLoginAt ? "Last login was more than 90 days ago." : "Has never logged in." };
  }

  async findAll({ page = 1, limit = 25, q, role, status }: {
    page: number; limit: number; q?: string; role?: string; status?: string;
  }) {
    const skip = (page - 1) * limit;
    const conditions: string[] = [];
    const params: unknown[] = [];
    let p = 1;

    if (q) {
      conditions.push(`(u.email ILIKE $${p} OR p.first_name ILIKE $${p} OR p.last_name ILIKE $${p} OR p.pai_id ILIKE $${p})`);
      params.push(`%${q}%`);
      p++;
    }
    if (role) {
      conditions.push(`u.role::text = $${p}`);
      params.push(role);
      p++;
    }
    if (status === "active")   { conditions.push(`u.is_active = true`); }
    if (status === "inactive") { conditions.push(`u.is_active = false`); }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT u.id, u.email, u.role, u.is_active, u.email_verified, u.last_login_at, u.created_at,
               u.can_view_exam_answers,
               p.first_name, p.last_name, p.avatar_url, p.phone, p.country, p.date_of_birth, p.pai_id,
               p.industry, p.job_title, p.company, p.university, p.degree_program,
               p.addresses, p.education_entries, p.experience_entries,
               EXISTS (SELECT 1 FROM lms.affiliate_profiles ap WHERE ap.user_id = u.id) AS has_affiliate,
               oa.organization_id AS organization_admin_org_id,
               (SELECT name FROM (
                  SELECT o.name, e2.enrolled_at AS ts FROM lms.enrollments e2
                  JOIN lms.organizations o ON o.id = e2.organization_id
                  WHERE e2.user_id = u.id AND e2.organization_id IS NOT NULL
                  UNION ALL
                  SELECT o2.name, om.created_at AS ts FROM lms.organization_memberships om
                  JOIN lms.organizations o2 ON o2.id = om.organization_id
                  WHERE om.user_id = u.id
                ) combined ORDER BY ts DESC LIMIT 1) AS enrolled_via_organization,
               lo.id AS previously_organization_id,
               lo.name AS previously_organization_name,
               -- A student's own membership (not staff roles) at an institution —
               -- same "most recent, name only" shape as enrolled_via_organization
               -- above, so the two can render identically in the admin UI.
               (SELECT i.name FROM lms.institution_memberships im
                JOIN lms.institutions i ON i.id = im.institution_id
                WHERE im.user_id = u.id AND im.role = 'student' AND im.status = 'active'
                ORDER BY im.created_at DESC LIMIT 1) AS enrolled_via_institution,
               -- "Effectively active" PAII membership — same derived check
               -- (status + not-yet-expired) used everywhere else membership
               -- eligibility is computed, rather than trusting the stored
               -- status column alone (it's only refreshed by a daily cron).
               (SELECT mp.name FROM lms.user_memberships um
                JOIN lms.membership_plans mp ON mp.id = um.plan_id
                WHERE um.user_id = u.id AND um.status = 'active'
                  AND (um.expires_at IS NULL OR um.expires_at > now())
                ORDER BY um.created_at DESC LIMIT 1) AS paii_membership_plan_name
        FROM lms.users u
        LEFT JOIN lms.profiles p ON p.user_id = u.id
        LEFT JOIN lms.organization_admins oa ON oa.user_id = u.id
        LEFT JOIN lms.organizations lo ON lo.id = u.last_organization_id
        ${where}
        ORDER BY u.created_at DESC
        LIMIT $${p} OFFSET $${p + 1}
      `, ...params, limit, skip),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COUNT(*)::int AS count
        FROM lms.users u
        LEFT JOIN lms.profiles p ON p.user_id = u.id
        ${where}
      `, ...params),
    ]);

    const total = countRows[0]?.count ?? 0;
    return { data: rows, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async deleteUser(userId: string, actorUserId?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    // User.enrollments/certificates/payments/course_enrollments are all
    // onDelete: Cascade — a plain delete would never throw the FK violation
    // this method used to rely on catching; it would just silently cascade
    // and permanently destroy certificates and financial/payment history.
    // Must check up front instead.
    const [enrollmentCount, certificateCount, paymentCount, courseEnrollmentCount] = await Promise.all([
      this.prisma.enrollment.count({ where: { user_id: userId } }),
      this.prisma.certificate.count({ where: { user_id: userId } }),
      this.prisma.payment.count({ where: { user_id: userId } }),
      this.prisma.courseEnrollment.count({ where: { user_id: userId } }),
    ]);
    if (enrollmentCount || certificateCount || paymentCount || courseEnrollmentCount) {
      throw new BadRequestException(
        "Cannot delete a user with enrollments, certificates, course enrollments, or payment history. Disable their access instead.",
      );
    }

    // Logged before the delete — entity_id is a plain string, not an
    // enforced FK, so the audit row survives the user row being gone,
    // which is the point (a record that this account existed and was
    // removed, by whom and when).
    await this.auditLog.log({
      userId: actorUserId, action: "user.deleted", entityType: "User", entityId: userId,
      oldValue: { email: user.email, role: user.role },
    });
    await this.prisma.user.delete({ where: { id: userId } });
    return { deleted: true };
  }

  // baseUrl lets a caller point the reset link at a different app than the
  // student frontend (e.g. academia.paii.ca for an institution invite) —
  // defaults to MailService's own frontendUrl when omitted. The return
  // value reflects whether the email actually sent, rather than always
  // claiming success — callers surface this instead of assuming it worked.
  async requirePasswordReset(userId: string, baseUrl?: string, actorUserId?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });
    if (!user) throw new NotFoundException("User not found");

    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await this.prisma.passwordReset.create({
      data: { user_id: user.id, token_hash: tokenHash, expires_at: expiresAt },
    });

    const result = await this.mail.sendPasswordResetEmail(
      user.email,
      user.profile?.first_name ?? "there",
      token,
      baseUrl,
    );
    await this.auditLog.log({
      userId: actorUserId, action: "user.password_reset_required", entityType: "User", entityId: userId,
    });
    return {
      sent: result.sent,
      reason: result.reason,
      message: result.sent ? "Password reset email sent" : `Password reset created, but the email failed to send: ${result.reason}`,
    };
  }

  async exportCsv({ q, role, status }: { q?: string; role?: string; status?: string }) {
    const { data } = await this.findAll({ page: 1, limit: 10000, q, role, status });
    const headers = [
      "PAII ID", "ID", "Email", "First Name", "Last Name", "Role", "Status",
      "Phone", "Country", "City", "Full Address", "Date of Birth",
      "Occupation", "Job Title", "Work History", "Education",
      "Email Verified", "Registered", "Last Login",
    ];
    const rows = (data as any[]).map((u) => {
      const addresses = Array.isArray(u.addresses) ? u.addresses : [];
      const educationEntries = Array.isArray(u.education_entries) ? u.education_entries : [];
      const experienceEntries = Array.isArray(u.experience_entries) ? u.experience_entries : [];
      const primaryAddress = addresses[0];
      const city = primaryAddress?.city ?? "";
      const fullAddress = primaryAddress
        ? [primaryAddress.line1, primaryAddress.line2, primaryAddress.city, primaryAddress.state, primaryAddress.zip, primaryAddress.country]
            .filter(Boolean).join(", ")
        : "";
      const education = u.university || educationEntries[0]?.institution
        ? [u.university || educationEntries[0]?.institution, u.degree_program || educationEntries[0]?.degree].filter(Boolean).join(" — ")
        : "";
      const workHistory = experienceEntries.length > 0
        ? experienceEntries.map((e: any) => [e.title, e.company].filter(Boolean).join(" @ ")).join("; ")
        : [u.job_title, u.company].filter(Boolean).join(" @ ");
      return [
        u.pai_id ?? "",
        u.id,
        u.email,
        u.first_name ?? "",
        u.last_name ?? "",
        u.role,
        u.is_active ? "Active" : "Inactive",
        u.phone ?? "",
        u.country ?? "",
        city,
        fullAddress,
        u.date_of_birth ? new Date(u.date_of_birth).toISOString().split("T")[0] : "",
        u.industry ?? "",
        u.job_title ?? "",
        workHistory,
        education,
        u.email_verified ? "Yes" : "No",
        new Date(u.created_at).toISOString().split("T")[0],
        u.last_login_at ? new Date(u.last_login_at).toISOString().split("T")[0] : "",
      ];
    });
    return toCsv(headers, rows);
  }

  async updateProfile(userId: string, dto: Record<string, any>) {
    // Use raw SQL so new JSON/nullable columns work even before `prisma generate` reruns
    const colTypes: Record<string, 'text' | 'int' | 'date' | 'bool' | 'json'> = {
      first_name: 'text', last_name: 'text', display_name: 'text',
      avatar_url: 'text', bio: 'text', phone: 'text',
      date_of_birth: 'date', gender: 'text', country: 'text',
      timezone: 'text', language: 'text',
      career_status: 'text',
      job_title: 'text', company: 'text', industry: 'text',
      years_experience: 'int', linkedin_url: 'text',
      university: 'text', degree_program: 'text', graduation_year: 'int',
      nationality: 'text',
      education_entries: 'json', experience_entries: 'json', addresses: 'json',
      resume_url: 'text',
      email_notifications: 'bool', marketing_emails: 'bool',
      onboarding_tour_seen: 'bool',
    };

    const sets: string[] = [];
    const vals: unknown[] = [];
    let p = 1;

    for (const [col, type] of Object.entries(colTypes)) {
      if (!(col in dto)) continue;
      const raw = dto[col];
      if (type === 'json') {
        sets.push(`"${col}" = $${p}::jsonb`);
        vals.push(JSON.stringify(raw));
      } else if (type === 'int') {
        sets.push(`"${col}" = $${p}::int`);
        vals.push(raw !== null && raw !== '' ? parseInt(raw, 10) : null);
      } else if (type === 'date') {
        sets.push(`"${col}" = $${p}::timestamptz`);
        vals.push(raw ? new Date(raw).toISOString() : null);
      } else if (type === 'bool') {
        sets.push(`"${col}" = $${p}::boolean`);
        vals.push(Boolean(raw));
      } else if (col === 'career_status') {
        // Enum needs explicit cast from text parameter
        sets.push(raw ? `"${col}" = $${p}::lms."CareerStatus"` : `"${col}" = $${p}`);
        vals.push(raw ?? null);
      } else {
        sets.push(`"${col}" = $${p}`);
        vals.push(raw ?? null);
      }
      p++;
    }

    if (sets.length === 0) {
      return this.prisma.profile.findUnique({ where: { user_id: userId } });
    }

    sets.push(`"updated_at" = $${p++}::timestamptz`);
    vals.push(new Date().toISOString());
    vals.push(userId);

    await this.prisma.$executeRawUnsafe(
      `UPDATE lms.profiles SET ${sets.join(', ')} WHERE "user_id" = $${p}`,
      ...vals,
    );

    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.profiles WHERE "user_id" = $1`,
      userId,
    );
    return rows[0] ?? null;
  }

  async listAdminNotes(subjectUserId: string) {
    return this.prisma.userAdminNote.findMany({
      where: { subject_user_id: subjectUserId },
      include: { author: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
      orderBy: { created_at: "desc" },
    });
  }

  async addAdminNote(subjectUserId: string, authorId: string, body: string) {
    const trimmed = (body ?? "").trim();
    if (!trimmed) throw new BadRequestException("Note text is required");
    return this.prisma.userAdminNote.create({
      data: { subject_user_id: subjectUserId, author_id: authorId, body: trimmed },
      include: { author: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } } },
    });
  }

  // Resolves which app a change was requested from to that app's own base
  // URL, server-side only — never trusts a client-supplied redirect target
  // (that would be an open-redirect hole). Unrecognized/missing `app`
  // falls back to the student frontend, preserving the original behavior
  // for existing callers that don't pass one.
  private resolveAppUrl(app: string | null | undefined): string {
    switch (app) {
      case "academia": return this.config.get<string>("ACADEMIA_URL", "http://localhost:3008");
      case "affiliate": return this.config.get<string>("AFFILIATE_URL", "http://localhost:3006");
      default: return this.config.get<string>("FRONTEND_URL", "http://localhost:3001");
    }
  }

  private appProfilePath(app: string | null | undefined): string {
    return app === "academia" ? "/settings" : "/profile";
  }

  async requestEmailChange(userId: string, newEmail: string, currentPassword: string, app?: string) {
    const normalized = newEmail.toLowerCase().trim();

    // Same confirmation as changePassword — without it, a hijacked session
    // could redirect the recovery email to an attacker-controlled address
    // with nothing but a valid access token.
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");
    const valid = await bcrypt.compare(currentPassword ?? "", user.password_hash);
    if (!valid) throw new UnauthorizedException("Current password is incorrect");

    const conflict = await this.prisma.user.findFirst({
      where: { email: normalized, NOT: { id: userId } },
    });
    if (conflict) throw new BadRequestException("That email address is already in use");

    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    await this.prisma.$executeRawUnsafe(
      `UPDATE lms.users SET "pending_email" = $1, "email_change_token_hash" = $2, "email_change_expires_at" = $3, "email_change_app" = $4 WHERE "id" = $5`,
      normalized, tokenHash, expiresAt.toISOString(), app ?? null, userId,
    );

    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT p.first_name FROM lms.profiles p WHERE p.user_id = $1`, userId,
    );
    const firstName = rows[0]?.first_name ?? "there";

    // Hits the backend's own public API directly (a plain link navigation,
    // not a fetch/XHR, so CORS doesn't apply) instead of going through a
    // frontend's proxy route — that only ever existed for the student app,
    // and every other app would've needed its own equivalent proxy to work.
    const apiUrl = this.config.get<string>("API_BASE_URL", "http://localhost:4000/api/v1");
    const verifyUrl = `${apiUrl}/users/email-change/verify?token=${token}`;

    await this.email.sendEmailChangeVerification(normalized, verifyUrl, firstName);
    return { message: `Verification email sent to ${normalized}` };
  }

  async verifyEmailChange(token: string) {
    const tokenHash = createHash("sha256").update(token).digest("hex");

    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT id, pending_email, email_change_expires_at, email_change_app FROM lms.users WHERE email_change_token_hash = $1`,
      tokenHash,
    );

    if (!rows.length) throw new BadRequestException("Invalid or expired verification link");

    const user = rows[0];
    if (!user.pending_email) throw new BadRequestException("No pending email change found");
    if (new Date(user.email_change_expires_at) < new Date()) {
      throw new BadRequestException("Verification link has expired. Please request a new one.");
    }

    await this.prisma.$executeRawUnsafe(
      `UPDATE lms.users SET "email" = $1, "pending_email" = NULL, "email_change_token_hash" = NULL, "email_change_expires_at" = NULL, "email_change_app" = NULL WHERE "id" = $2`,
      user.pending_email, user.id,
    );

    return {
      message: "Email address updated successfully", email: user.pending_email,
      redirect_url: `${this.resolveAppUrl(user.email_change_app)}${this.appProfilePath(user.email_change_app)}?emailChanged=true`,
    };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");
    const valid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!valid) throw new UnauthorizedException("Current password is incorrect");
    if (newPassword.length < 8) throw new BadRequestException("Password must be at least 8 characters");
    const hash = await bcrypt.hash(newPassword, 12);
    await this.prisma.user.update({ where: { id: userId }, data: { password_hash: hash } });
    return { message: "Password changed successfully" };
  }

  async changeRole(userId: string, role: Role, affiliateAccess?: boolean, canViewExamAnswers?: boolean, organizationId?: string, actorUserId?: string) {
    // Fetched before the update so we can tell a genuine grant (wasn't
    // professor, now is) from an admin re-saving other fields on someone
    // who already holds the role — the latter must not re-send the email.
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, profile: { select: { first_name: true } } },
    });
    if (!before) throw new NotFoundException("User not found");

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        role,
        // Only touch this field when the caller explicitly set it — leaving
        // it undefined must not silently revoke an existing grant on every
        // unrelated role edit.
        ...(canViewExamAnswers !== undefined ? { can_view_exam_answers: canViewExamAnswers } : {}),
      },
      select: { id: true, email: true, role: true, can_view_exam_answers: true },
    });

    if (role === Role.professor && before.role !== Role.professor) {
      this.mail.sendProfessorGranted({ to: updated.email, firstName: before.profile?.first_name ?? "there" }).catch(() => {});
    } else if (before.role !== role) {
      const roleLabels: Record<string, string> = {
        super_admin: "Super Admin", admin: "Admin", professor: "Professor",
        student: "Student", sales_rep: "Sales Rep", org_admin: "Org Admin",
      };
      this.mail.sendRoleChanged({
        to: updated.email, firstName: before.profile?.first_name ?? "there", roleLabel: roleLabels[role] ?? role,
      }).catch(() => {});
    }
    await this.auditLog.log({
      userId: actorUserId, action: "user.role_changed", entityType: "User", entityId: userId,
      oldValue: { role: before.role }, newValue: { role },
    });

    const wantsAffiliate = affiliateAccess ?? (role === ("sales_rep" as Role));
    if (wantsAffiliate) {
      const existing = await this.prisma.affiliateProfile.findUnique({ where: { user_id: userId } });
      if (!existing) {
        await this.prisma.affiliateProfile.create({
          data: {
            user_id: userId,
            referral_code: randomBytes(4).toString("hex").toUpperCase(),
            status: "pending" as any,
          },
        });
      }
    }

    // Attaches org-admin capability for a specific organization to whatever
    // primary role this user already has — mirrors the affiliate flow above,
    // which grants sales_rep/affiliate access without forcing a role change.
    // Never revokes here (matches affiliate's grant-only behavior in this
    // shared modal); removal happens explicitly elsewhere.
    if (organizationId) {
      const existingOrgAdmin = await this.prisma.organizationAdmin.findUnique({ where: { user_id: userId } });
      if (!existingOrgAdmin) {
        await this.prisma.organizationAdmin.create({ data: { user_id: userId, organization_id: organizationId } });
      } else if (existingOrgAdmin.organization_id !== organizationId) {
        await this.prisma.organizationAdmin.update({ where: { user_id: userId }, data: { organization_id: organizationId } });
      }
    }

    return updated;
  }

  async setActive(userId: string, is_active: boolean, actorUserId?: string) {
    // A professor applicant registers with is_active: false (see
    // auth.service.ts's register()) and this activate toggle IS the
    // approval action for them — there's no separate "approve application"
    // endpoint. Fetch role/prior state first so a plain re-enable of some
    // other already-active-before user (or disabling someone) never fires
    // the "you've been approved" email, only a genuine inactive→active
    // transition for a professor does.
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, is_active: true, profile: { select: { first_name: true } } },
    });

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { is_active },
      select: { id: true, email: true, is_active: true },
    });

    if (is_active && before && !before.is_active && before.role === Role.professor) {
      this.mail.sendProfessorGranted({ to: updated.email, firstName: before.profile?.first_name ?? "there" }).catch(() => {});
    } else if (before && before.is_active !== is_active) {
      const firstName = before.profile?.first_name ?? "there";
      if (is_active) {
        this.mail.sendAccountReactivated({ to: updated.email, firstName }).catch(() => {});
      } else {
        this.mail.sendAccountDeactivated({ to: updated.email, firstName }).catch(() => {});
      }
    }
    await this.auditLog.log({
      userId: actorUserId, action: is_active ? "user.activated" : "user.deactivated", entityType: "User", entityId: userId,
      oldValue: { is_active: before?.is_active }, newValue: { is_active },
    });

    return updated;
  }

  async bulkSetActive(ids: string[], is_active: boolean) {
    const result = await this.prisma.user.updateMany({
      where: { id: { in: ids } },
      data: { is_active },
    });
    return { updated: result.count };
  }

  async bulkChangeRole(ids: string[], role: Role, affiliateAccess?: boolean) {
    // Same before/after check as changeRole, batched — only the users who
    // weren't already professors get the email.
    const newlyProfessor = role === Role.professor
      ? await this.prisma.user.findMany({
          where: { id: { in: ids }, role: { not: Role.professor } },
          select: { email: true, profile: { select: { first_name: true } } },
        })
      : [];

    const result = await this.prisma.user.updateMany({
      where: { id: { in: ids } },
      data: { role },
    });

    for (const u of newlyProfessor) {
      this.mail.sendProfessorGranted({ to: u.email, firstName: u.profile?.first_name ?? "there" }).catch(() => {});
    }

    if (affiliateAccess) {
      const existing = await this.prisma.affiliateProfile.findMany({
        where: { user_id: { in: ids } },
        select: { user_id: true },
      });
      const existingIds = new Set(existing.map((a) => a.user_id));
      const toCreate = ids.filter((id) => !existingIds.has(id));
      if (toCreate.length > 0) {
        await this.prisma.affiliateProfile.createMany({
          data: toCreate.map((user_id) => ({
            user_id,
            referral_code: randomBytes(4).toString("hex").toUpperCase(),
            status: "pending" as any,
          })),
        });
      }
    }

    return { updated: result.count };
  }

  async bulkRequirePasswordReset(ids: string[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      include: { profile: { select: { first_name: true } } },
    });

    const resets = users.map((user) => {
      const token = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      return { user, token, tokenHash, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) };
    });

    await this.prisma.passwordReset.createMany({
      data: resets.map(({ user, tokenHash, expiresAt }) => ({
        user_id: user.id, token_hash: tokenHash, expires_at: expiresAt,
      })),
    });

    for (const { user, token } of resets) {
      this.mail.sendPasswordResetEmail(user.email, user.profile?.first_name ?? "there", token).catch(() => {});
    }

    return { sent: resets.length };
  }

  async bulkDelete(ids: string[]) {
    // Same cascade issue as deleteUser() above — check up front rather than
    // relying on a FK violation that these relations' onDelete: Cascade
    // means will never actually happen.
    const [enrollmentCount, certificateCount, paymentCount, courseEnrollmentCount] = await Promise.all([
      this.prisma.enrollment.count({ where: { user_id: { in: ids } } }),
      this.prisma.certificate.count({ where: { user_id: { in: ids } } }),
      this.prisma.payment.count({ where: { user_id: { in: ids } } }),
      this.prisma.courseEnrollment.count({ where: { user_id: { in: ids } } }),
    ]);
    if (enrollmentCount || certificateCount || paymentCount || courseEnrollmentCount) {
      throw new BadRequestException(
        "One or more selected users have enrollments, certificates, course enrollments, or payment history and cannot be deleted.",
      );
    }

    const result = await this.prisma.user.deleteMany({ where: { id: { in: ids } } });
    return { deleted: result.count };
  }

  // ── Admin Permissions ────────────────────────────────────────────────────────

  async getAdminPermissions(userId: string) {
    const row = await this.prisma.adminPermission.findUnique({ where: { user_id: userId } });
    return { tabs: row?.tabs ?? [] };
  }

  async setAdminPermissions(userId: string, tabs: string[]) {
    await this.prisma.adminPermission.upsert({
      where: { user_id: userId },
      create: { user_id: userId, tabs },
      update: { tabs },
    });
    return { tabs };
  }

  async inviteAdmin(dto: { email: string; first_name: string; last_name: string; tabs: string[] }) {
    const { email, first_name, last_name, tabs } = dto;
    const normalized = email.toLowerCase().trim();

    const existing = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (existing) {
      throw new ConflictException(
        "A user with this email already exists. Change their role to Admin instead.",
      );
    }

    const tempPassword = randomBytes(16).toString("hex");
    const passwordHash = await bcrypt.hash(tempPassword, 12);
    const paiId = `PAII-${Math.floor(10000000 + Math.random() * 90000000)}`;

    const user = await this.prisma.user.create({
      data: {
        email: normalized,
        password_hash: passwordHash,
        role: Role.admin,
        email_verified: true,
        profile: {
          create: { first_name, last_name, display_name: `${first_name} ${last_name}`, pai_id: paiId },
        },
      },
    });

    if (tabs.length > 0) {
      await this.setAdminPermissions(user.id, tabs);
    }

    await this.requirePasswordReset(user.id);

    return { id: user.id, email: user.email, message: "Admin invited — password setup email sent." };
  }
}
