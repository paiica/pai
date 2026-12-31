import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { v4 as uuidv4 } from "uuid";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { PrepCoursesService } from "../prep-courses/prep-courses.service";
import { ExamsService } from "../exams/exams.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import {
  MAX_EXTRA_TIME_MINUTES,
  normalizeExtraTimeMinutes,
  sessionLinkExpiryMs,
} from "../exams/exam-timing";

@Injectable()
export class ExamSessionsService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
    private mail: MailService,
    private prepCourses: PrepCoursesService,
    private examsService: ExamsService,
    private auditLog: AuditLogService,
  ) {}

  // ── Admin: CRUD ────────────────────────────────────────────────────────────

  // Only a published structured exam may ever be attached to a real
  // session — previously only the admin UI's dropdown filtered to
  // published exams, nothing stopped a direct API call from attaching a
  // draft/archived one. `null` is a valid "detach" value and skips this.
  private async assertStructuredExamPublished(structuredExamId: string) {
    const exam = await this.prisma.structuredExam.findUnique({
      where: { id: structuredExamId },
      select: { status: true },
    });
    if (!exam) throw new NotFoundException("Structured exam not found");
    if (exam.status !== "published") {
      throw new BadRequestException("Only a published structured exam can be attached to a session");
    }
  }

  async adminCreate(
    adminId: string,
    dto: {
      certification_id: string;
      structured_exam_id?: string;
      title?: string;
      scheduled_at: string;
      duration_minutes?: number;
      max_seats?: number;
      meeting_link?: string;
      notes?: string;
      allow_late_cancellation?: boolean;
    },
  ) {
    if (dto.structured_exam_id) {
      await this.assertStructuredExamPublished(dto.structured_exam_id);
    }
    return (this.prisma as any).examSession.create({
      data: {
        certification_id: dto.certification_id,
        structured_exam_id: dto.structured_exam_id ?? null,
        title: dto.title,
        scheduled_at: new Date(dto.scheduled_at),
        duration_minutes: dto.duration_minutes ?? 90,
        max_seats: dto.max_seats ?? null,
        meeting_link: dto.meeting_link ?? null,
        notes: dto.notes ?? null,
        allow_late_cancellation: dto.allow_late_cancellation ?? false,
        created_by: adminId,
      },
      include: { _count: { select: { bookings: true } } },
    });
  }

  async adminList(certificationId?: string) {
    return (this.prisma as any).examSession.findMany({
      where: certificationId ? { certification_id: certificationId } : {},
      include: {
        certification: { select: { title: true, acronym: true } },
        structured_exam: { select: { id: true, title: true, status: true, version: true } },
        _count: { select: { bookings: true } },
      },
      orderBy: { scheduled_at: "asc" },
    });
  }

  async adminUpdate(
    id: string,
    dto: {
      structured_exam_id?: string | null;
      title?: string;
      scheduled_at?: string;
      duration_minutes?: number;
      max_seats?: number;
      meeting_link?: string;
      notes?: string;
      is_active?: boolean;
      allow_late_cancellation?: boolean;
    },
  ) {
    if (dto.structured_exam_id) {
      await this.assertStructuredExamPublished(dto.structured_exam_id);
    }
    const before = await this.findSessionOrThrow(id);
    const data: any = { ...dto };
    if (dto.scheduled_at) data.scheduled_at = new Date(dto.scheduled_at);
    const updated = await (this.prisma as any).examSession.update({ where: { id }, data });

    const isCancellation = dto.is_active === false && before.is_active !== false;
    const isReschedule = !!dto.scheduled_at && new Date(dto.scheduled_at).getTime() !== new Date(before.scheduled_at).getTime();
    if (isCancellation || isReschedule) {
      const [cert, affectedBookings] = await Promise.all([
        this.prisma.certification.findUnique({ where: { id: before.certification_id }, select: { title: true } }),
        (this.prisma as any).examBooking.findMany({
          where: { exam_session_id: id, status: "confirmed" },
          include: { user: { select: { email: true, profile: { select: { first_name: true } } } } },
        }),
      ]);
      const oldDateStr = new Date(before.scheduled_at).toLocaleString("en-CA", { dateStyle: "full", timeStyle: "short" });
      for (const booking of affectedBookings) {
        if (isCancellation) {
          this.mail.sendExamSessionCancelled({
            to: booking.user.email, firstName: booking.user.profile?.first_name ?? "there",
            certTitle: cert?.title ?? "your certification", scheduledAt: oldDateStr,
          }).catch(() => {});
        } else {
          const newDateStr = new Date(updated.scheduled_at).toLocaleString("en-CA", { dateStyle: "full", timeStyle: "short" });
          this.mail.sendExamSessionRescheduled({
            to: booking.user.email, firstName: booking.user.profile?.first_name ?? "there",
            certTitle: cert?.title ?? "your certification", oldDate: oldDateStr, newDate: newDateStr,
          }).catch(() => {});
        }
      }
    }

    return updated;
  }

  async adminGetById(id: string) {
    const session = await (this.prisma as any).examSession.findUnique({
      where: { id },
      include: {
        certification: { select: { id: true, title: true, acronym: true, exam_questions_count: true } },
        structured_exam: { select: { id: true, title: true, status: true, version: true } },
        _count: { select: { bookings: true } },
      },
    });
    if (!session) throw new NotFoundException("Exam session not found");
    return { ...session, cert_title: session.certification?.title };
  }

  async adminDelete(id: string) {
    await this.findSessionOrThrow(id);
    // ExamBooking.exam_session is onDelete: Cascade — a plain delete would
    // silently destroy every student's paid booking record for this
    // session with no trace. Block it if any booking exists.
    const bookingCount = await (this.prisma as any).examBooking.count({ where: { exam_session_id: id } });
    if (bookingCount > 0) {
      throw new BadRequestException(
        `Cannot delete an exam session with ${bookingCount} student booking(s). Cancel the session instead.`,
      );
    }
    return (this.prisma as any).examSession.delete({ where: { id } });
  }

  async adminGetBookings(sessionId: string) {
    await this.findSessionOrThrow(sessionId);
    return (this.prisma as any).examBooking.findMany({
      where: { exam_session_id: sessionId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            profile: { select: { first_name: true, last_name: true } },
          },
        },
      },
      orderBy: { booked_at: "asc" },
    });
  }

  // ── Student: list & book ───────────────────────────────────────────────────

  async listForStudent(certificationId: string, userId: string) {
    const now = new Date();
    const sessions = await (this.prisma as any).examSession.findMany({
      where: { certification_id: certificationId, is_active: true, scheduled_at: { gt: now } },
      include: { _count: { select: { bookings: { where: { status: "confirmed" } } } } },
      orderBy: { scheduled_at: "asc" },
    });

    const myBooking = await (this.prisma as any).examBooking.findFirst({
      where: {
        user_id: userId,
        exam_session: { certification_id: certificationId },
        status: "confirmed",
      },
      include: { exam_session: true },
    });

    return { sessions, myBooking: myBooking || null };
  }

  async book(sessionId: string, userId: string) {
    const session = await this.findSessionOrThrow(sessionId);
    if (!session.is_active) throw new BadRequestException("This session is no longer available");
    if (new Date(session.scheduled_at) <= new Date()) {
      throw new BadRequestException("Cannot book a session that has already started");
    }

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { user_id: userId, certification_id: session.certification_id, status: "active" },
    });
    if (!enrollment) throw new ForbiddenException("You must be enrolled to book an exam session");

    const missingRequired = await this.prepCourses.getIncompleteRequiredCourses(userId, session.certification_id, enrollment.id);
    if (missingRequired.length) {
      throw new BadRequestException(`Complete the following required course(s) before booking the exam: ${missingRequired.join(", ")}`);
    }

    // Check seat availability
    if (session.max_seats != null) {
      const booked = await (this.prisma as any).examBooking.count({
        where: { exam_session_id: sessionId, status: "confirmed" },
      });
      if (booked >= session.max_seats) throw new BadRequestException("This session is fully booked");
    }

    // Upsert: replace any cancelled booking
    const existing = await (this.prisma as any).examBooking.findUnique({
      where: { user_id_exam_session_id: { user_id: userId, exam_session_id: sessionId } },
    });

    if (existing) {
      if (existing.status === "confirmed") throw new BadRequestException("You already have a booking for this session");
      const updated = await (this.prisma as any).examBooking.update({
        where: { id: existing.id },
        data: { status: "confirmed", cancelled_at: null, booked_at: new Date() },
        include: { exam_session: { include: { certification: { select: { title: true } } } } },
      });
      this.sendExamBookedEmail(userId, updated.exam_session).catch(() => {});
      return updated;
    }

    const booking = await (this.prisma as any).examBooking.create({
      data: {
        user_id: userId,
        exam_session_id: sessionId,
        enrollment_id: enrollment.id,
        status: "confirmed",
      },
      include: { exam_session: { include: { certification: { select: { title: true } } } } },
    });
    this.sendExamBookedEmail(userId, booking.exam_session).catch(() => {});
    return booking;
  }

  private async sendExamBookedEmail(userId: string, session: any) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, profile: { select: { first_name: true } } },
    });
    if (!user) return;
    const examDate = new Date(session.scheduled_at).toLocaleString("en-CA", {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
      hour: "2-digit", minute: "2-digit", timeZoneName: "short",
    });
    await this.mail.sendExamBooked({
      to: user.email,
      firstName: user.profile?.first_name ?? "there",
      certTitle: session.certification?.title ?? "your certification",
      sessionTitle: session.title ?? `Exam Session`,
      examDate,
      meetingLink: session.meeting_link ?? null,
    });
  }

  async cancelBooking(sessionId: string, userId: string) {
    const booking = await (this.prisma as any).examBooking.findUnique({
      where: { user_id_exam_session_id: { user_id: userId, exam_session_id: sessionId } },
    });
    if (!booking || booking.status !== "confirmed") throw new NotFoundException("Active booking not found");

    const session = await this.findSessionOrThrow(sessionId);
    if (!session.allow_late_cancellation) {
      const cutoff = new Date(session.scheduled_at);
      cutoff.setHours(cutoff.getHours() - 24);
      if (new Date() > cutoff) {
        throw new BadRequestException("Cannot cancel within 24 hours of the exam");
      }
    }

    return (this.prisma as any).examBooking.update({
      where: { id: booking.id },
      data: { status: "cancelled", cancelled_at: new Date() },
    });
  }

  async getMyBooking(certificationId: string, userId: string) {
    const booking = await (this.prisma as any).examBooking.findFirst({
      where: {
        user_id: userId,
        exam_session: { certification_id: certificationId },
        status: "confirmed",
      },
      include: {
        exam_session: true,
        enrollment: {
          select: {
            exam_attempts: {
              orderBy: { started_at: "desc" },
              take: 1,
              select: { id: true, status: true, score_percentage: true, passed: true, submitted_at: true, extra_time_minutes: true },
            },
          },
        },
      },
    });
    if (!booking) return null;
    const { enrollment, ...rest } = booking;
    return { ...rest, latest_attempt: enrollment?.exam_attempts?.[0] ?? null };
  }

  async startExamFromBooking(bookingId: string, userId: string) {
    const booking = await (this.prisma as any).examBooking.findFirst({
      where: { id: bookingId, user_id: userId, status: "confirmed" },
      include: { exam_session: true, enrollment: { include: { certification: true } } },
    });
    if (!booking) throw new NotFoundException("Booking not found");

    const session = booking.exam_session;
    const now = new Date();
    const sessionStart = new Date(session.scheduled_at);
    const unlockAt = new Date(sessionStart.getTime() - 3 * 60 * 1000);

    if (now < unlockAt) {
      throw new BadRequestException("Exam link is not yet available. It unlocks 3 minutes before start.");
    }

    const enrollment = booking.enrollment;
    const cert = enrollment.certification;

    const existingInProgress = await this.prisma.examAttempt.findFirst({
      where: { enrollment_id: enrollment.id, status: "in_progress" },
    });
    if (existingInProgress) {
      // Resumed from this booking: make sure the session's live view lists it.
      if (!existingInProgress.exam_session_id) {
        await this.prisma.examAttempt.update({ where: { id: existingInProgress.id }, data: { exam_session_id: session.id } }).catch(() => {});
      }
      return { attemptId: existingInProgress.id };
    }

    // Same check book() enforces — re-checked here in case a required course
    // got added (or the student's completion got reset) after they booked.
    const missingRequired = await this.prepCourses.getIncompleteRequiredCourses(userId, cert.id, enrollment.id);
    if (missingRequired.length) {
      throw new BadRequestException(`Complete the following required course(s) before taking the exam: ${missingRequired.join(", ")}`);
    }

    // Same structured-exam branch as AuthService.verifyExamLink — this route
    // isn't currently called by any frontend button, but it's live, so it
    // must not silently hand a structured-exam session the flat question
    // bank instead.
    if (session.structured_exam_id) {
      const structuredExam = await this.prisma.structuredExam.findFirst({
        where: { id: session.structured_exam_id, status: "published" },
        include: { sections: { include: { questions: { select: { id: true } } } } },
      });
      if (structuredExam) {
        const attempt = await this.examsService.createStructuredAttempt(
          userId,
          enrollment.id,
          { paid_retakes: enrollment.paid_retakes, certification: { max_retakes_included: cert.max_retakes_included } },
          structuredExam,
          session.duration_minutes * 60,
          booking.extra_time_minutes ?? 0,
          session.id,
        );
        return { attemptId: attempt.id };
      }
    }

    const bankQuestions = await this.prisma.examBank.findMany({
      where: { certification_id: cert.id, is_active: true },
      take: cert.exam_questions_count,
      orderBy: { created_at: "asc" },
    });

    if (bankQuestions.length < cert.exam_questions_count) {
      throw new BadRequestException("Exam bank not ready. Contact support.");
    }

    const shuffled = this.shuffleArray(bankQuestions).map(q => ({
      id: q.id,
      question_text: q.question_text,
      options: q.options,
      topic_tag: q.topic_tag,
    }));

    // Delegates the retake-cap check + attempt insert to the same serialized
    // path startExam() uses (see ExamsService.createAttemptSerialized), so a
    // self-serve start and a booked-session start racing for the same
    // enrollment can't both slip past the cap or both create an in_progress
    // attempt. This also picks up the paid_retakes check that this booking
    // path was missing on its own — a booking-based retake previously wasn't
    // required to be a paid one the way startExam() requires.
    const attempt = await this.examsService.createAttemptSerialized(
      userId,
      enrollment.id,
      { paid_retakes: enrollment.paid_retakes, certification: cert },
      shuffled,
      session.duration_minutes * 60, // booked sessions use the session's own duration, not the cert default
      booking.extra_time_minutes ?? 0,
      session.id,
    );

    return { attemptId: attempt.id };
  }

  // ── Student: get exam link (T-3min gated) ────────────────────────────────

  async getStudentExamLink(bookingId: string, userId: string) {
    const booking = await (this.prisma as any).examBooking.findFirst({
      where: { id: bookingId, user_id: userId, status: "confirmed" },
      include: {
        exam_session: { include: { certification: { select: { marketing_meta: true } } } },
        user: { select: { id: true, email: true } },
      },
    });
    if (!booking) throw new NotFoundException("Booking not found");

    const session = booking.exam_session;
    const now = new Date();
    const unlockAt = new Date(new Date(session.scheduled_at).getTime() - 3 * 60 * 1000);
    if (now < unlockAt) {
      throw new BadRequestException("Exam link not yet available. It unlocks 3 minutes before start.");
    }

    const graceMinutes: number = (session.certification?.marketing_meta as any)?.link_grace_minutes ?? 30;
    const sessionEnd = sessionLinkExpiryMs(session.scheduled_at, session.duration_minutes, booking.extra_time_minutes, graceMinutes);
    const expiresAt = Math.floor(sessionEnd / 1000);

    const token = this.jwtService.sign(
      { sub: userId, type: "student_exam_link", booking_id: bookingId },
      { secret: this.config.get<string>("jwt.accessSecret"), expiresIn: expiresAt - Math.floor(Date.now() / 1000) },
    );

    const paiiexamsUrl = this.config.get<string>("PAIIEXAMS_URL") || "https://exams.paii.ca";
    return { url: `${paiiexamsUrl}/join?token=${token}` };
  }

  async adminPreviewLink(sessionId: string, adminId: string) {
    const session = await this.findSessionOrThrow(sessionId);

    // Capped to the session's own window (plus a small buffer for staff to
    // actually click through it) rather than a flat 4 hours regardless of
    // when the real session starts/ends — a link generated for pre-session
    // QA shouldn't still carry the answer-free preview content long after
    // that session is over. Floored at 15 minutes so a preview requested
    // right at/after the session's scheduled time still works at all.
    const bufferMs = 30 * 60 * 1000;
    const untilSessionEndMs = new Date(session.scheduled_at).getTime() + session.duration_minutes * 60 * 1000 + bufferMs - Date.now();
    const expiresInSeconds = Math.max(15 * 60, Math.min(4 * 60 * 60, Math.floor(untilSessionEndMs / 1000)));

    const token = this.jwtService.sign(
      { sub: adminId, type: "admin_exam_preview", session_id: sessionId, jti: uuidv4() },
      { secret: this.config.get<string>("jwt.accessSecret"), expiresIn: expiresInSeconds },
    );
    const paiiexamsUrl = this.config.get<string>("PAIIEXAMS_URL") || "https://exams.paii.ca";
    return { url: `${paiiexamsUrl}/preview?token=${token}` };
  }

  // ── Admin: add student to session ─────────────────────────────────────────

  async adminAddStudent(sessionId: string, userEmail: string) {
    const session = await this.findSessionOrThrow(sessionId);
    const user = await this.prisma.user.findUnique({
      where: { email: userEmail.toLowerCase() },
      select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } },
    });
    if (!user) throw new NotFoundException(`No user found with email: ${userEmail}`);

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { user_id: user.id, certification_id: session.certification_id, status: "active" },
    });
    if (!enrollment) throw new BadRequestException("Student is not enrolled in the certification for this session");

    const existing = await (this.prisma as any).examBooking.findUnique({
      where: { user_id_exam_session_id: { user_id: user.id, exam_session_id: sessionId } },
    });
    if (existing && existing.status === "confirmed") throw new BadRequestException("Student is already booked for this session");

    if (existing) {
      return (this.prisma as any).examBooking.update({
        where: { id: existing.id },
        data: { status: "confirmed", cancelled_at: null, booked_at: new Date() },
        include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } } },
      });
    }

    return (this.prisma as any).examBooking.create({
      data: { user_id: user.id, exam_session_id: sessionId, enrollment_id: enrollment.id, status: "confirmed" },
      include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } } },
    });
  }

  // ── Admin: generate unique student exam link ───────────────────────────────

  async generateStudentExamLink(bookingId: string) {
    const booking = await (this.prisma as any).examBooking.findUnique({
      where: { id: bookingId },
      include: { exam_session: true, user: { select: { id: true, email: true } } },
    });
    if (!booking) throw new NotFoundException("Booking not found");

    const session = booking.exam_session;
    const sessionEnd = sessionLinkExpiryMs(session.scheduled_at, session.duration_minutes, booking.extra_time_minutes, 30);
    const expiresAt = Math.floor(sessionEnd / 1000);

    const token = this.jwtService.sign(
      { sub: booking.user.id, type: "student_exam_link", booking_id: bookingId },
      { secret: this.config.get<string>("jwt.accessSecret"), expiresIn: expiresAt - Math.floor(Date.now() / 1000) },
    );

    const paiiexamsUrl = this.config.get<string>("PAIIEXAMS_URL") || "https://exams.paii.ca";
    return {
      token,
      url: `${paiiexamsUrl}/join?token=${token}`,
      expires_at: new Date(sessionEnd).toISOString(),
      student_email: booking.user.email,
    };
  }

  // ── Admin: cancel a booking (bypasses 24-hour rule) ──────────────────────

  async adminCancelBooking(bookingId: string) {
    const booking = await (this.prisma as any).examBooking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException("Booking not found");
    if (booking.status !== "confirmed") throw new BadRequestException("Booking is not confirmed");
    return (this.prisma as any).examBooking.update({
      where: { id: bookingId },
      data: { status: "cancelled", cancelled_at: new Date() },
    });
  }

  // ── Admin: per-candidate extra time (accommodation) ───────────────────────
  // Applies when the candidate's attempt is created (folded into that
  // attempt's time_limit_seconds), so set it before they start. An attempt
  // already in progress keeps the limit it started with: its countdown is
  // already running in the candidate's browser, and silently moving the
  // server deadline under it would let the client timer auto-submit early
  // while the server still allowed more time. The response says so, so
  // exam-admin can warn the staff member.
  async adminSetExtraTime(bookingId: string, extraTimeMinutes: number, adminId: string) {
    if (!Number.isInteger(extraTimeMinutes) || extraTimeMinutes < 0 || extraTimeMinutes > MAX_EXTRA_TIME_MINUTES) {
      throw new BadRequestException(`Extra time must be a whole number of minutes from 0 to ${MAX_EXTRA_TIME_MINUTES}`);
    }
    const booking = await (this.prisma as any).examBooking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException("Booking not found");
    if (booking.status !== "confirmed") throw new BadRequestException("Booking is not confirmed");

    const previous = normalizeExtraTimeMinutes(booking.extra_time_minutes);
    const updated = await (this.prisma as any).examBooking.update({
      where: { id: bookingId },
      data: { extra_time_minutes: extraTimeMinutes },
    });

    if (previous !== extraTimeMinutes) {
      // Student-affecting admin action — logged against the student, per
      // AuditLogService's convention, so it shows up in their history.
      await this.auditLog.log({
        userId: adminId,
        action: "exam_booking.extra_time_set",
        entityType: "User",
        entityId: booking.user_id,
        oldValue: { booking_id: bookingId, extra_time_minutes: previous },
        newValue: { booking_id: bookingId, extra_time_minutes: extraTimeMinutes },
      });
    }

    const inProgress = await this.prisma.examAttempt.findFirst({
      where: { enrollment_id: booking.enrollment_id, status: "in_progress" },
      select: { id: true, extra_time_minutes: true },
    });

    return {
      ...updated,
      in_progress_attempt: inProgress
        ? { id: inProgress.id, extra_time_minutes: inProgress.extra_time_minutes }
        : null,
    };
  }

  // ── Admin: get all bookings with attempt status ────────────────────────────

  async adminGetBookingsWithStatus(sessionId: string) {
    await this.findSessionOrThrow(sessionId);
    const bookings = await (this.prisma as any).examBooking.findMany({
      where: { exam_session_id: sessionId },
      include: {
        user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
        enrollment: {
          select: {
            id: true,
            exam_attempts: {
              orderBy: { started_at: "desc" },
              take: 1,
              select: { id: true, status: true, score_percentage: true, passed: true, submitted_at: true, extra_time_minutes: true },
            },
          },
        },
      },
      orderBy: { booked_at: "asc" },
    });
    return bookings.map((b: any) => ({
      ...b,
      latest_attempt: b.enrollment?.exam_attempts?.[0] ?? null,
    }));
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async findSessionOrThrow(id: string) {
    const session = await (this.prisma as any).examSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException("Exam session not found");
    return session;
  }

  private shuffleArray<T>(arr: T[]): T[] {
    const shuffled = [...arr];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }
}
