import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ExamAttemptStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { remainingSeconds } from "../exams/exam-timing";
import { answeredCount, cleanMessage, proctorIceServers, resumedTimeLimitSeconds } from "./proctoring-rules";

// Signals are only needed while a connection is being set up; anything older
// than this is never read again and is cleared out opportunistically.
const SIGNAL_TTL_MS = 60 * 60 * 1000;
// Without a `since` cursor, only signals this recent are returned.
const SIGNAL_LOOKBACK_MS = 2 * 60 * 1000;
const MAX_SIGNAL_BYTES = 32 * 1024;
const MAX_EVENTS_PER_STUDENT = 25;

type SignalDto = { proctor_id?: string; kind?: string; payload?: unknown };

@Injectable()
export class ProctoringService {
  private readonly logger = new Logger(ProctoringService.name);

  constructor(private prisma: PrismaService, private auditLog: AuditLogService) {}

  iceServers() {
    return { ice_servers: proctorIceServers() };
  }

  // ── Proctor: live view of a session ─────────────────────────────────────

  async liveSession(sessionId: string, proctorId: string, since?: string) {
    const session = await this.prisma.examSession.findUnique({
      where: { id: sessionId },
      include: {
        certification: { select: { title: true, acronym: true } },
        bookings: {
          where: { status: "confirmed" },
          include: { user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } } },
          orderBy: { booked_at: "asc" },
        },
      },
    });
    if (!session) throw new NotFoundException("Exam session not found");

    const enrollmentIds = session.bookings.map((b) => b.enrollment_id);
    // Attempts started from this session, plus (for attempts that started
    // before sessions were recorded on attempts) a booked candidate's attempt
    // that began around the session's start.
    const windowStart = new Date(new Date(session.scheduled_at).getTime() - 30 * 60 * 1000);
    const attempts = await this.prisma.examAttempt.findMany({
      where: {
        OR: [
          { exam_session_id: sessionId },
          ...(enrollmentIds.length
            ? [{ exam_session_id: null, enrollment_id: { in: enrollmentIds }, started_at: { gte: windowStart } }]
            : []),
        ],
      },
      orderBy: { started_at: "desc" },
      select: {
        id: true, user_id: true, enrollment_id: true, status: true, started_at: true, submitted_at: true,
        time_limit_seconds: true, extra_time_minutes: true, paused_at: true, terminated_at: true,
        termination_reason: true, total_questions: true, in_progress_answers: true, score_percentage: true, passed: true,
      },
    });

    const latestByUser = new Map<string, (typeof attempts)[number]>();
    for (const a of attempts) if (!latestByUser.has(a.user_id)) latestByUser.set(a.user_id, a);
    const attemptIds = [...latestByUser.values()].map((a) => a.id);

    const [events, actions, signals] = await Promise.all([
      this.recentEvents(attemptIds),
      this.prisma.proctorAction.findMany({ where: { attempt_id: { in: attemptIds } }, orderBy: { created_at: "asc" } }),
      this.prisma.proctorSignal.findMany({
        where: { attempt_id: { in: attemptIds }, direction: "to_proctor", proctor_id: proctorId, created_at: { gt: this.sinceDate(since) } },
        orderBy: { created_at: "asc" },
      }),
    ]);
    this.pruneSignals();

    const now = Date.now();
    const students = session.bookings.map((b) => {
      const a = latestByUser.get(b.user_id) ?? null;
      const name = [b.user.profile?.first_name, b.user.profile?.last_name].filter(Boolean).join(" ").trim();
      const attemptEvents = a ? events.filter((e) => e.attempt_id === a.id) : [];
      return {
        booking_id: b.id,
        user_id: b.user_id,
        name: name || b.user.email,
        email: b.user.email,
        extra_time_minutes: b.extra_time_minutes ?? 0,
        attempt: a && {
          id: a.id,
          status: a.status,
          started_at: a.started_at,
          submitted_at: a.submitted_at,
          paused: !!a.paused_at,
          paused_at: a.paused_at,
          terminated: !!a.terminated_at,
          termination_reason: a.termination_reason,
          remaining_seconds: a.status === ExamAttemptStatus.in_progress
            ? remainingSeconds(a.started_at, a.time_limit_seconds, a.paused_at?.getTime() ?? now)
            : null,
          answered: answeredCount(a.in_progress_answers),
          total_questions: a.total_questions,
          score_percentage: a.score_percentage,
          passed: a.passed,
        },
        events: attemptEvents.slice(0, MAX_EVENTS_PER_STUDENT),
        event_count: attemptEvents.length,
        actions: a ? actions.filter((x) => x.attempt_id === a.id) : [],
      };
    });

    return {
      server_time: new Date(now).toISOString(),
      session: {
        id: session.id,
        title: session.title,
        scheduled_at: session.scheduled_at,
        duration_minutes: session.duration_minutes,
        certification: session.certification,
      },
      students,
      signals: signals.map((s) => ({ id: s.id, attempt_id: s.attempt_id, kind: s.kind, payload: s.payload, created_at: s.created_at })),
    };
  }

  // The student exam room's existing violation log (tab switches, no face,
  // fullscreen exits…). Read defensively: the live view must keep working
  // even if that log can't be read.
  private async recentEvents(attemptIds: string[]) {
    if (!attemptIds.length) return [] as Array<{ attempt_id: string; event_type: string; severity: string | null; created_at: Date }>;
    try {
      const rows = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT attempt_id::text AS attempt_id, event_type, severity, created_at
           FROM lms.proctor_events
          WHERE attempt_id::text = ANY($1::text[])
          ORDER BY created_at DESC
          LIMIT 2000`,
        attemptIds,
      );
      return rows.map((r) => ({ attempt_id: String(r.attempt_id), event_type: String(r.event_type), severity: r.severity ?? null, created_at: r.created_at }));
    } catch (e: any) {
      this.logger.warn(`Couldn't read proctor events for the live view: ${e?.message ?? e}`);
      return [];
    }
  }

  // ── Proctor: actions ────────────────────────────────────────────────────

  async warn(proctorId: string, attemptId: string, message: unknown) {
    const text = cleanMessage(message, true, "a message")!;
    await this.liveAttempt(attemptId);
    const action = await this.prisma.proctorAction.create({
      data: { attempt_id: attemptId, kind: "warning", message: text, created_by: proctorId },
    });
    return { action };
  }

  async pause(proctorId: string, attemptId: string, message: unknown) {
    const text = cleanMessage(message, false, "a message");
    const attempt = await this.liveAttempt(attemptId);
    if (attempt.paused_at) throw new BadRequestException("This exam is already paused.");
    const { count } = await this.prisma.examAttempt.updateMany({
      where: { id: attemptId, status: ExamAttemptStatus.in_progress, paused_at: null },
      data: { paused_at: new Date() },
    });
    if (count === 0) throw new BadRequestException("This exam has already ended or is already paused.");
    const action = await this.prisma.proctorAction.create({
      data: { attempt_id: attemptId, kind: "pause", message: text, created_by: proctorId },
    });
    return { action };
  }

  async resume(proctorId: string, attemptId: string) {
    const attempt = await this.liveAttempt(attemptId);
    if (!attempt.paused_at) throw new BadRequestException("This exam isn't paused.");
    const newLimit = resumedTimeLimitSeconds(attempt.time_limit_seconds, attempt.paused_at);
    // Guarded on the same paused_at, so two proctors resuming at once can't
    // add the paused time twice.
    const { count } = await this.prisma.examAttempt.updateMany({
      where: { id: attemptId, status: ExamAttemptStatus.in_progress, paused_at: attempt.paused_at },
      data: { paused_at: null, time_limit_seconds: newLimit },
    });
    if (count === 0) throw new BadRequestException("This exam was already resumed or has ended.");
    const action = await this.prisma.proctorAction.create({
      data: { attempt_id: attemptId, kind: "resume", created_by: proctorId },
    });
    return { action, time_limit_seconds: newLimit };
  }

  // Ends the attempt for good, as failed. It counts as one of the student's
  // attempts like any other failed attempt; an admin can still correct it
  // afterwards with the existing score override.
  async terminate(proctorId: string, attemptId: string, reason: unknown) {
    const text = cleanMessage(reason, true, "the reason")!;
    const attempt = await this.liveAttempt(attemptId);
    const now = new Date();
    const { count } = await this.prisma.examAttempt.updateMany({
      where: { id: attemptId, status: ExamAttemptStatus.in_progress },
      data: {
        status: ExamAttemptStatus.failed,
        passed: false,
        score_percentage: 0,
        correct_answers: 0,
        submitted_at: now,
        time_used_seconds: Math.max(0, Math.floor((now.getTime() - attempt.started_at.getTime()) / 1000)),
        paused_at: null,
        terminated_at: now,
        terminated_by: proctorId,
        termination_reason: text,
      },
    });
    if (count === 0) throw new BadRequestException("This exam has already ended.");
    const action = await this.prisma.proctorAction.create({
      data: { attempt_id: attemptId, kind: "terminate", message: text, created_by: proctorId },
    });
    await this.auditLog.log({
      userId: proctorId,
      action: "exam_attempt.terminated_by_proctor",
      entityType: "exam_attempt",
      entityId: attemptId,
      newValue: { reason: text, student_id: attempt.user_id },
    }).catch(() => {});
    return { action };
  }

  async proctorSignal(proctorId: string, attemptId: string, dto: SignalDto) {
    if (dto.kind !== "offer") throw new BadRequestException("Unsupported signal");
    const payload = this.checkPayload(dto.payload);
    await this.liveAttempt(attemptId);
    await this.prisma.proctorSignal.create({
      data: { attempt_id: attemptId, proctor_id: proctorId, direction: "to_student", kind: "offer", payload },
    });
    return { sent: true };
  }

  async attemptActions(attemptId: string) {
    return this.prisma.proctorAction.findMany({ where: { attempt_id: attemptId }, orderBy: { created_at: "asc" } });
  }

  // ── Student: exam room ──────────────────────────────────────────────────

  async studentInbox(userId: string, attemptId: string, since?: string) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, user_id: userId },
      select: {
        id: true, status: true, started_at: true, time_limit_seconds: true, paused_at: true,
        terminated_at: true, termination_reason: true,
      },
    });
    if (!attempt) throw new NotFoundException("Exam attempt not found");

    const live = attempt.status === ExamAttemptStatus.in_progress;
    const [warnings, lastPause, signals] = await Promise.all([
      this.prisma.proctorAction.findMany({
        where: { attempt_id: attemptId, kind: "warning", acknowledged_at: null },
        orderBy: { created_at: "asc" },
        select: { id: true, message: true, created_at: true },
      }),
      attempt.paused_at
        ? this.prisma.proctorAction.findFirst({ where: { attempt_id: attemptId, kind: "pause" }, orderBy: { created_at: "desc" }, select: { message: true } })
        : Promise.resolve(null),
      live
        ? this.prisma.proctorSignal.findMany({
            where: { attempt_id: attemptId, direction: "to_student", created_at: { gt: this.sinceDate(since) } },
            orderBy: { created_at: "asc" },
            select: { id: true, proctor_id: true, kind: true, payload: true, created_at: true },
          })
        : Promise.resolve([]),
    ]);

    return {
      server_time: new Date().toISOString(),
      status: attempt.status,
      paused: !!attempt.paused_at,
      pause_message: lastPause?.message ?? null,
      terminated: !!attempt.terminated_at,
      termination_reason: attempt.terminated_at ? attempt.termination_reason : null,
      remaining_seconds: live
        ? remainingSeconds(attempt.started_at, attempt.time_limit_seconds, attempt.paused_at?.getTime() ?? Date.now())
        : null,
      warnings,
      signals,
    };
  }

  async acknowledgeWarning(userId: string, attemptId: string, actionId: string) {
    const attempt = await this.prisma.examAttempt.findFirst({ where: { id: attemptId, user_id: userId }, select: { id: true } });
    if (!attempt) throw new NotFoundException("Exam attempt not found");
    await this.prisma.proctorAction.updateMany({
      where: { id: actionId, attempt_id: attemptId, kind: "warning", acknowledged_at: null },
      data: { acknowledged_at: new Date() },
    });
    return { acknowledged: true };
  }

  async studentSignal(userId: string, attemptId: string, dto: SignalDto) {
    if (dto.kind !== "answer") throw new BadRequestException("Unsupported signal");
    if (typeof dto.proctor_id !== "string" || !dto.proctor_id) throw new BadRequestException("Missing proctor");
    const payload = this.checkPayload(dto.payload);
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, user_id: userId, status: ExamAttemptStatus.in_progress },
      select: { id: true },
    });
    if (!attempt) throw new NotFoundException("Active exam attempt not found");
    // Only answer a proctor who actually offered a connection to this attempt.
    const offered = await this.prisma.proctorSignal.findFirst({
      where: { attempt_id: attemptId, proctor_id: dto.proctor_id, direction: "to_student", kind: "offer" },
      select: { id: true },
    });
    if (!offered) throw new BadRequestException("No proctor connection to answer");
    await this.prisma.proctorSignal.create({
      data: { attempt_id: attemptId, proctor_id: dto.proctor_id, direction: "to_proctor", kind: "answer", payload },
    });
    return { sent: true };
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private async liveAttempt(attemptId: string) {
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, user_id: true, status: true, started_at: true, time_limit_seconds: true, paused_at: true },
    });
    if (!attempt) throw new NotFoundException("Exam attempt not found");
    if (attempt.status !== ExamAttemptStatus.in_progress) throw new BadRequestException("This exam has already ended.");
    return attempt;
  }

  private checkPayload(payload: unknown): Prisma.InputJsonValue {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new BadRequestException("Invalid signal");
    const p = payload as Record<string, unknown>;
    if (typeof p.offer_id !== "string" || typeof p.sdp !== "string" || typeof p.type !== "string") {
      throw new BadRequestException("Invalid signal");
    }
    if (JSON.stringify(p).length > MAX_SIGNAL_BYTES) throw new BadRequestException("Signal too large");
    return { offer_id: p.offer_id, type: p.type, sdp: p.sdp };
  }

  private sinceDate(since?: string): Date {
    const parsed = since ? new Date(since) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) return parsed;
    return new Date(Date.now() - SIGNAL_LOOKBACK_MS);
  }

  private pruneSignals() {
    this.prisma.proctorSignal
      .deleteMany({ where: { created_at: { lt: new Date(Date.now() - SIGNAL_TTL_MS) } } })
      .catch(() => {});
  }
}
