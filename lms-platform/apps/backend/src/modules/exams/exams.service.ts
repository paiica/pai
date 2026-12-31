import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { ExamAttemptStatus, Prisma } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { PrismaService } from "../prisma/prisma.service";
import { countCycleAttempts } from "./attempt-cycle";
import { PAUSED_MESSAGE } from "../proctoring/proctoring-rules";
import { MailService } from "../mail/mail.service";
import { CertificatesService } from "../certificates/certificates.service";
import { PrepCoursesService } from "../prep-courses/prep-courses.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { SiteSettingsService } from "../site-settings/site-settings.service";
import {
  MANUAL_REVIEW_TYPES,
  gradeAutoAnswer,
  seededShuffle,
} from "./structured-exam-grading";

import {
  attemptDeadlineMs,
  attemptTimeLimitSeconds,
  isPastDeadline,
  normalizeExtraTimeMinutes,
  remainingSeconds,
} from "./exam-timing";

@Injectable()
export class ExamsService {
  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private certificates: CertificatesService,
    private prepCourses: PrepCoursesService,
    private auditLog: AuditLogService,
    private siteSettings: SiteSettingsService,
  ) {}

  async startExam(userId: string, enrollmentId: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, user_id: userId },
      include: { certification: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (enrollment.progress_percentage < 100) {
      throw new BadRequestException("You must complete all lessons before taking the exam");
    }

    const missingRequired = await this.prepCourses.getIncompleteRequiredCourses(userId, enrollment.certification_id, enrollmentId);
    if (missingRequired.length) {
      throw new BadRequestException(`Complete the following required course(s) before taking the exam: ${missingRequired.join(", ")}`);
    }

    const inProgress = await this.prisma.examAttempt.findFirst({
      where: { enrollment_id: enrollmentId, status: ExamAttemptStatus.in_progress },
    });
    if (inProgress) {
      // time_limit_seconds already includes any extra-time accommodation
      // (folded in at creation), so this one check covers both.
      if (Date.now() <= attemptDeadlineMs(inProgress.started_at, inProgress.time_limit_seconds)) return inProgress;
      // Time ran out and it was never submitted — close it out so the student can start a fresh attempt.
      await this.prisma.examAttempt.update({
        where: { id: inProgress.id },
        data: { status: ExamAttemptStatus.abandoned, submitted_at: new Date() },
      });
    }

    // Sample questions from exam bank up front — this read doesn't need to be
    // inside the serializable transaction below.
    const bankQuestions = await this.prisma.examBank.findMany({
      where: { certification_id: enrollment.certification_id, is_active: true },
      take: enrollment.certification.exam_questions_count,
      orderBy: { created_at: "asc" },
    });

    if (bankQuestions.length < enrollment.certification.exam_questions_count) {
      throw new BadRequestException("Exam bank not ready. Contact support.");
    }

    const questions = this.shuffleArray(bankQuestions).map(q => ({
      id: q.id,
      question_text: q.question_text,
      options: q.options,
      topic_tag: q.topic_tag,
    }));

    return this.createAttemptSerialized(userId, enrollmentId, enrollment, questions);
  }

  // Shared by both the self-serve start path (above) and the booked-session
  // start path (ExamSessionsService.startExamFromBooking) so the two can't
  // race each other into creating two simultaneously in_progress attempts —
  // or into both reading the same existing-attempt count and both slipping
  // past the retake cap. The attempt-count check and the insert happen inside
  // one SERIALIZABLE transaction: Postgres detects the conflict between any
  // two concurrent transactions touching the same enrollment's attempt rows
  // and aborts one with error 40001, regardless of which code path started
  // it, which we catch below and turn into a clean rejection.
  // Shared by createAttemptSerialized and createStructuredAttempt — both
  // start brand-new attempts and must enforce the same retake cap/payment/
  // no-double-start rules inside the same serializable transaction as the
  // insert, or the two code paths could drift out of sync.
  private async checkRetakeCapTx(
    tx: Prisma.TransactionClient,
    enrollmentId: string,
    enrollment: { paid_retakes: number; certification: { max_retakes_included: number } },
  ): Promise<number> {
    // Current registration cycle only — see attempt-cycle.ts.
    const existingAttempts = await countCycleAttempts(tx, enrollmentId);

    const maxAttempts = enrollment.certification.max_retakes_included + 1;
    if (existingAttempts >= maxAttempts) {
      throw new BadRequestException("Maximum exam attempts reached. You'll need to register again to continue toward this certification.");
    }
    // Attempt 1 is included in the enrollment fee. Every attempt after that
    // is a retake, and each one requires its own paid retake credit — the
    // original attempt failing doesn't automatically grant a free retry.
    if (existingAttempts >= 1 && enrollment.paid_retakes < existingAttempts) {
      throw new BadRequestException("This retake requires payment. Purchase a retake to continue.");
    }

    const stillInProgress = await tx.examAttempt.count({
      where: { enrollment_id: enrollmentId, status: ExamAttemptStatus.in_progress },
    });
    if (stillInProgress > 0) {
      throw new BadRequestException("An exam attempt is already in progress for this enrollment.");
    }
    return existingAttempts;
  }

  async createAttemptSerialized(
    userId: string,
    enrollmentId: string,
    enrollment: { paid_retakes: number; certification: { max_retakes_included: number; exam_questions_count: number; passing_score: number; exam_duration_minutes: number } },
    questions: any[],
    durationSecondsOverride?: number,
    // Per-candidate accommodation from the booking (ExamBooking.extra_time_minutes).
    // Self-serve starts have no booking and pass nothing.
    extraTimeMinutes: number = 0,
    // The booked session this attempt starts from (live proctoring roster).
    examSessionId: string | null = null,
  ) {
    const extra = normalizeExtraTimeMinutes(extraTimeMinutes);
    const baseSeconds = durationSecondsOverride ?? enrollment.certification.exam_duration_minutes * 60;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingAttempts = await this.checkRetakeCapTx(tx, enrollmentId, enrollment);

        return tx.examAttempt.create({
          data: {
            user_id: userId,
            enrollment_id: enrollmentId,
            attempt_number: existingAttempts + 1,
            status: ExamAttemptStatus.in_progress,
            total_questions: questions.length,
            passing_score: enrollment.certification.passing_score,
            time_limit_seconds: attemptTimeLimitSeconds(baseSeconds, extra),
            extra_time_minutes: extra,
            exam_session_id: examSessionId,
            answers: { questions },
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      // Postgres serialization failure (40001) — a concurrent start request for
      // this same enrollment won the race.
      throw new BadRequestException("Please try again — another request for this exam was already being processed.");
    }
  }

  // Real student path for a structured exam attached to a booked session
  // (see AuthService.verifyExamLink / ExamSessionsService.startExamFromBooking).
  // Stores only a small marker on `answers` — not a frozen question
  // snapshot — since questions are reconstructed live via
  // shapeStructuredExamForStudent on every read, seeded by this attempt's
  // own id so the shuffle stays stable across reloads without duplicating
  // all question/option content into JSON.
  async createStructuredAttempt(
    userId: string,
    enrollmentId: string,
    enrollment: { paid_retakes: number; certification: { max_retakes_included: number } },
    structuredExam: { id: string; passing_score: number; sections: Array<{ questions: Array<{ id: string }> }> },
    durationSecondsOverride: number,
    extraTimeMinutes: number = 0,
    examSessionId: string | null = null,
  ) {
    const extra = normalizeExtraTimeMinutes(extraTimeMinutes);
    const totalQuestions = structuredExam.sections.reduce((sum, s) => sum + s.questions.length, 0);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingAttempts = await this.checkRetakeCapTx(tx, enrollmentId, enrollment);

        return tx.examAttempt.create({
          data: {
            user_id: userId,
            enrollment_id: enrollmentId,
            attempt_number: existingAttempts + 1,
            status: ExamAttemptStatus.in_progress,
            total_questions: totalQuestions,
            passing_score: structuredExam.passing_score,
            time_limit_seconds: attemptTimeLimitSeconds(durationSecondsOverride, extra),
            extra_time_minutes: extra,
            exam_session_id: examSessionId,
            answers: { is_structured: true, exam_id: structuredExam.id, timed_out: false },
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException("Please try again — another request for this exam was already being processed.");
    }
  }

  // Debounced client-side autosave — lets the exam room restore the
  // student's in-progress picks after a crash/disconnect. Scoped to the
  // owning student and only while the attempt is still in_progress, so a
  // finished/expired attempt can't be tampered with after the fact. Body
  // shape is widened to `unknown` values because a structured attempt's
  // answers are string/string[]/Record<string,string> depending on question
  // type, not just a flat MCQ option index.
  async autosaveAnswers(userId: string, attemptId: string, answers: Record<string, unknown>) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, user_id: userId, status: ExamAttemptStatus.in_progress },
      select: { id: true, paused_at: true },
    });
    if (!attempt) throw new NotFoundException("Active exam attempt not found");
    if (attempt.paused_at) throw new BadRequestException(PAUSED_MESSAGE);

    await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: { in_progress_answers: answers as Prisma.InputJsonValue },
    });
    return { saved: true };
  }

  async submitExam(userId: string, attemptId: string, answers: Record<string, unknown>) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, user_id: userId, status: ExamAttemptStatus.in_progress },
    });
    if (!attempt) throw new NotFoundException("Active exam attempt not found");
    if (attempt.paused_at) throw new BadRequestException(PAUSED_MESSAGE);

    const attemptMeta = attempt.answers as any;
    if (attemptMeta?.is_structured) {
      return this.submitStructuredExam(userId, attempt, attemptMeta.exam_id, answers);
    }

    const questions = attemptMeta.questions as any[];

    // Server-side deadline, derived from the immutable started_at + time_limit_seconds
    // stored at attempt creation — the client's own countdown is never trusted.
    // time_limit_seconds already includes the candidate's extra time, if any.
    const now = Date.now();
    const elapsedSeconds = Math.floor((now - attempt.started_at.getTime()) / 1000);
    const timedOut = isPastDeadline(attempt.started_at, attempt.time_limit_seconds, now);
    // Record the true elapsed time rather than clamping to the limit — the grace
    // window is only meant to forgive submission latency for the pass/fail cutoff
    // above, not to hide how much time was actually used from the stored record.
    const timeUsedSeconds = elapsedSeconds;

    // Grade
    const bankQuestions = await this.prisma.examBank.findMany({
      where: { id: { in: questions.map((q: any) => q.id) } },
    });

    const questionMap = new Map(bankQuestions.map(q => [q.id, q]));
    let correct = 0;

    for (const q of questions) {
      const bank = questionMap.get(q.id);
      if (bank && answers[q.id] === bank.correct_index) {
        correct++;
      }
    }

    const scorePercentage = Math.round((correct / questions.length) * 100);
    // A submission that arrives after the time limit (+ grace) always fails, regardless
    // of score, so a manipulated client-side timer can never buy extra attempt time.
    const passed = !timedOut && scorePercentage >= attempt.passing_score;

    // Atomic status transition, guarded on status still being in_progress in the
    // WHERE clause: if two submit requests race for the same attempt (a network
    // retry, a double-fire), only the one that actually flips in_progress -> a
    // final status gets `count: 1` and proceeds to issue a certificate and send
    // the result email. The loser gets `count: 0` and is rejected below instead
    // of re-grading and re-triggering those side effects a second time.
    const { count } = await this.prisma.examAttempt.updateMany({
      where: { id: attemptId, user_id: userId, status: ExamAttemptStatus.in_progress },
      data: {
        status: passed ? ExamAttemptStatus.passed : ExamAttemptStatus.failed,
        correct_answers: correct,
        score_percentage: scorePercentage,
        passed,
        submitted_at: new Date(),
        time_used_seconds: timeUsedSeconds,
        answers: { questions, submitted_answers: answers, timed_out: timedOut } as Prisma.InputJsonValue,
      },
    });
    if (count === 0) {
      throw new BadRequestException("This exam attempt was already submitted");
    }

    if (passed) {
      // tryAutoIssue (not issue) — a passing exam is necessary but no longer
      // sufficient under Pricing Model B (free course, paid certification):
      // it only issues once the certification fee is also paid or waived.
      await this.certificates.tryAutoIssue(attempt.enrollment_id, scorePercentage).catch(() => {
        // Already issued (e.g. duplicate submit race) — safe to ignore, the certificate exists.
      });
    }

    // Send exam result email (fire-and-forget)
    this.sendExamResultEmail(userId, attempt.enrollment_id, scorePercentage, passed).catch(() => {});

    return { passed, score: scorePercentage, correct_answers: correct, total_questions: questions.length, timed_out: timedOut };
  }

  private async sendExamResultEmail(userId: string, enrollmentId: string, score: number, passed: boolean) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        user: { select: { email: true, profile: { select: { first_name: true } } } },
        certification: { select: { title: true, max_retakes_included: true } },
      },
    });
    if (!enrollment) return;
    const { user, certification } = enrollment;
    const firstName = user.profile?.first_name ?? "there";
    if (passed) {
      await this.mail.sendExamPassed({ to: user.email, firstName, certTitle: certification.title, score });
    } else {
      const totalAttempts = await countCycleAttempts(this.prisma, enrollmentId);
      const maxAttempts = certification.max_retakes_included + 1;
      const attemptsLeft = Math.max(0, maxAttempts - totalAttempts);
      await this.mail.sendExamFailed({ to: user.email, firstName, certTitle: certification.title, score, attemptsLeft });
    }
  }

  // Structured-exam-only counterpart to sendExamResultEmail above — used
  // for the two states a flat exam never has: "submitted, awaiting manual
  // review" (no score yet) and "a staff member finished reviewing it"
  // (distinct copy from the instant-result emails, since the student
  // already knows they submitted a while ago).
  private async sendExamPendingGradingEmail(enrollmentId: string, attemptId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
        certification: { select: { title: true } },
      },
    });
    if (!enrollment) return;
    const { user, certification } = enrollment;
    await this.mail.sendExamPendingGrading({
      to: user.email, firstName: user.profile?.first_name ?? "there", certTitle: certification.title,
    });

    // Opt-in staff alert — only fires if an admin has configured a
    // notification address in Settings → Operational Notifications.
    const settings = await this.siteSettings.getAll();
    const staffEmail = settings["exam_grading_queue_notification_email"]?.trim();
    if (staffEmail) {
      const studentName = `${user.profile?.first_name ?? ""} ${user.profile?.last_name ?? ""}`.trim() || user.email;
      await this.mail.sendGradingQueueAlert({ to: staffEmail, studentName, certTitle: certification.title, attemptId });
    }
  }

  private async sendExamGradedEmail(userId: string, enrollmentId: string, score: number, passed: boolean) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        user: { select: { email: true, profile: { select: { first_name: true } } } },
        certification: { select: { title: true, max_retakes_included: true } },
      },
    });
    if (!enrollment) return;
    const { user, certification } = enrollment;
    const firstName = user.profile?.first_name ?? "there";
    const totalAttempts = await countCycleAttempts(this.prisma, enrollmentId);
    const maxAttempts = certification.max_retakes_included + 1;
    const attemptsLeft = Math.max(0, maxAttempts - totalAttempts);
    await this.mail.sendExamGraded({ to: user.email, firstName, certTitle: certification.title, score, passed, attemptsLeft });
  }

  async getMyAttempts(userId: string, enrollmentId: string) {
    return this.prisma.examAttempt.findMany({
      where: { user_id: userId, enrollment_id: enrollmentId },
      // started_at, not attempt_number — numbering restarts with each
      // registration cycle, so it no longer orders attempts across cycles.
      orderBy: { started_at: "asc" },
    });
  }

  async getRetakeStatus(userId: string, enrollmentId: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, user_id: userId },
      include: { certification: { select: { max_retakes_included: true, retake_fee: true } } },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const attemptsUsed = await countCycleAttempts(this.prisma, enrollmentId);
    const maxAttempts = enrollment.certification.max_retakes_included + 1;
    const exhausted = attemptsUsed >= maxAttempts;
    const needsPayment = !exhausted && attemptsUsed >= 1 && enrollment.paid_retakes < attemptsUsed;

    return {
      attempts_used: attemptsUsed,
      max_attempts: maxAttempts,
      paid_retakes: enrollment.paid_retakes,
      retake_fee: enrollment.certification.retake_fee,
      needs_payment: needsPayment,
      exhausted,
    };
  }

  async getAttempt(userId: string, attemptId: string) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, user_id: userId },
      include: { enrollment: { include: { certification: { select: { title: true, acronym: true, passing_score: true } } } } },
    });
    if (!attempt) throw new NotFoundException("Exam attempt not found");

    // Server-computed so a reload resumes the countdown where it really is
    // instead of restarting at the full limit (or trusting the client clock).
    const withTiming = {
      ...attempt,
      // While a proctor has the attempt paused, the clock stands still at the
      // moment it was paused.
      remaining_seconds: remainingSeconds(attempt.started_at, attempt.time_limit_seconds, attempt.paused_at?.getTime() ?? Date.now()),
    };

    const meta = attempt.answers as any;
    if (meta?.is_structured) {
      return this.getStructuredAttemptView(withTiming, meta.exam_id);
    }
    return withTiming;
  }

  // ── Structured exams: real student submission & grading ──────────────────

  // Shapes a published StructuredExam's sections/questions/options into the
  // student-safe view used both at attempt-start and on every GET of an
  // in-progress structured attempt. Deliberately a clean-room
  // implementation — NOT a reuse of AuthService.verifyPreviewLink's admin-
  // only shaping, which intentionally keeps `match_text` and `is_correct`
  // since admins are allowed to see the answer key. Those two fields must
  // never reach a real student.
  private shapeStructuredExamForStudent(
    exam: {
      sections: Array<{
        id: string; title: string; description: string | null;
        time_limit_minutes: number | null; instructions: string | null; sort_order: number;
        questions: Array<{
          id: string; type: string; question_text: string; points: number; metadata: any;
          images: Array<{ id: string; url: string; alt_text: string | null; caption: string | null; sort_order: number }>;
          options: Array<{ id: string; text: string; sort_order: number; is_correct: boolean; match_text: string | null }>;
        }>;
      }>;
    },
    attemptId: string,
  ) {
    const sections = [...exam.sections]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => {
        const shuffledQuestions = seededShuffle(s.questions, `${attemptId}:${s.id}`);
        return {
          id: s.id,
          title: s.title,
          description: s.description,
          time_limit_minutes: s.time_limit_minutes,
          instructions: s.instructions,
          questions: shuffledQuestions.map((q) => {
            // `ordering` questions must never be presented already in their
            // correct order — that would hand the answer away. Every other
            // type keeps the builder's authored option order.
            const orderedOptions = q.type === "ordering"
              ? seededShuffle(q.options, `${attemptId}:${q.id}`)
              : [...q.options].sort((a, b) => a.sort_order - b.sort_order);
            // `matching` questions need a pool of right-side values for the
            // student to pick from, but the pool must not reveal which
            // value pairs with which left item — so it's a shuffled list of
            // bare strings, not tied back to any option id.
            const matchChoices = q.type === "matching"
              ? seededShuffle(q.options.map((o) => o.match_text).filter((v): v is string => !!v), `${attemptId}:${q.id}:choices`)
              : undefined;
            return {
              id: q.id,
              type: q.type,
              question_text: q.question_text,
              points: q.points,
              metadata: q.metadata,
              images: q.images,
              options: orderedOptions.map((o) => ({ id: o.id, text: o.text, sort_order: o.sort_order })),
              match_choices: matchChoices,
            };
          }),
        };
      });
    return { sections };
  }

  private async getStructuredAttemptView(attempt: any, examId: string) {
    const exam = await this.prisma.structuredExam.findUnique({
      where: { id: examId },
      include: {
        sections: {
          orderBy: { sort_order: "asc" },
          include: {
            questions: {
              orderBy: { sort_order: "asc" },
              include: {
                options: { orderBy: { sort_order: "asc" } },
                images: { orderBy: { sort_order: "asc" } },
              },
            },
          },
        },
      },
    });
    if (!exam) throw new NotFoundException("Structured exam not found");

    const { sections } = this.shapeStructuredExamForStudent(exam, attempt.id);

    // Merge any already-submitted StudentAnswer rows back in, so a reload
    // (or a post-submit review) restores the student's own picks.
    const existingAnswers = await this.prisma.studentAnswer.findMany({ where: { attempt_id: attempt.id } });
    const mergedAnswers: Record<string, unknown> = { ...(attempt.in_progress_answers as any) };
    for (const a of existingAnswers) {
      mergedAnswers[a.question_id] = a.selected_option_ids ?? a.answer_json ?? a.answer_text ?? null;
    }

    return { ...attempt, is_structured: true, sections, in_progress_answers: mergedAnswers };
  }

  private async submitStructuredExam(
    userId: string,
    attempt: { id: string; enrollment_id: string; started_at: Date; time_limit_seconds: number | null },
    examId: string,
    answers: Record<string, unknown>,
  ) {
    const exam = await this.prisma.structuredExam.findUnique({
      where: { id: examId },
      include: { sections: { include: { questions: { include: { options: true } } } } },
    });
    if (!exam) throw new NotFoundException("Structured exam not found");

    const allQuestions = exam.sections.flatMap((s) => s.questions);

    // Same server-side deadline pattern as the flat path — only the overall
    // exam deadline is enforced; per-section timers are client-side pacing.
    const now = Date.now();
    const elapsedSeconds = Math.floor((now - attempt.started_at.getTime()) / 1000);
    const timedOut = isPastDeadline(attempt.started_at, attempt.time_limit_seconds, now);
    const timeUsedSeconds = elapsedSeconds;

    const studentAnswerRows: Prisma.StudentAnswerCreateManyInput[] = [];
    let autoEarnedPoints = 0;
    let hasManualQuestions = false;

    for (const q of allQuestions) {
      const rawAnswer = (answers as any)[q.id] ?? null;
      if (MANUAL_REVIEW_TYPES.has(q.type)) {
        hasManualQuestions = true;
        studentAnswerRows.push({
          attempt_id: attempt.id,
          question_id: q.id,
          answer_text: typeof rawAnswer === "string" ? rawAnswer : null,
          answer_json: typeof rawAnswer === "string" || rawAnswer == null ? undefined : rawAnswer,
          is_correct: null,
          points_awarded: null,
        });
      } else {
        const grade = gradeAutoAnswer(
          {
            id: q.id,
            type: q.type,
            points: q.points,
            options: q.options.map((o) => ({ id: o.id, text: o.text, is_correct: o.is_correct, sort_order: o.sort_order, match_text: o.match_text })),
          },
          rawAnswer,
        );
        autoEarnedPoints += grade.points_awarded ?? 0;
        studentAnswerRows.push({
          attempt_id: attempt.id,
          question_id: q.id,
          selected_option_ids: Array.isArray(rawAnswer) ? rawAnswer : undefined,
          answer_text: typeof rawAnswer === "string" ? rawAnswer : null,
          answer_json: rawAnswer != null && typeof rawAnswer === "object" && !Array.isArray(rawAnswer) ? rawAnswer : undefined,
          is_correct: grade.is_correct,
          points_awarded: grade.points_awarded,
        });
      }
    }

    const totalPoints = allQuestions.reduce((sum, q) => sum + q.points, 0);
    const correctCount = studentAnswerRows.filter((a) => a.is_correct === true).length;

    try {
      if (hasManualQuestions) {
        await this.prisma.$transaction(async (tx) => {
          await tx.studentAnswer.createMany({ data: studentAnswerRows });
          const result = await tx.examAttempt.updateMany({
            where: { id: attempt.id, user_id: userId, status: ExamAttemptStatus.in_progress },
            data: {
              status: ExamAttemptStatus.pending_grading,
              total_questions: allQuestions.length,
              correct_answers: correctCount,
              submitted_at: new Date(),
              time_used_seconds: timeUsedSeconds,
              answers: { is_structured: true, exam_id: examId, timed_out: timedOut },
            },
          });
          if (result.count === 0) throw new BadRequestException("This exam attempt was already submitted");
        });

        // No certificate, no result email yet — those fire only once a staff
        // member finalizes grading via adminSubmitManualGrades.
        this.sendExamPendingGradingEmail(attempt.enrollment_id, attempt.id).catch(() => {});
        return { passed: null, score: null, pending_grading: true, total_questions: allQuestions.length };
      }

      const scorePercentage = totalPoints > 0 ? Math.round((autoEarnedPoints / totalPoints) * 100) : 0;
      const passed = !timedOut && scorePercentage >= exam.passing_score;

      await this.prisma.$transaction(async (tx) => {
        await tx.studentAnswer.createMany({ data: studentAnswerRows });
        const result = await tx.examAttempt.updateMany({
          where: { id: attempt.id, user_id: userId, status: ExamAttemptStatus.in_progress },
          data: {
            status: passed ? ExamAttemptStatus.passed : ExamAttemptStatus.failed,
            total_questions: allQuestions.length,
            correct_answers: correctCount,
            score_percentage: scorePercentage,
            passed,
            submitted_at: new Date(),
            time_used_seconds: timeUsedSeconds,
            answers: { is_structured: true, exam_id: examId, timed_out: timedOut },
          },
        });
        if (result.count === 0) throw new BadRequestException("This exam attempt was already submitted");
      });

      if (passed) {
        await this.certificates.tryAutoIssue(attempt.enrollment_id, scorePercentage).catch(() => {});
      }
      this.sendExamResultEmail(userId, attempt.enrollment_id, scorePercentage, passed).catch(() => {});

      return { passed, score: scorePercentage, correct_answers: correctCount, total_questions: allQuestions.length, timed_out: timedOut };
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      // Concurrent double-submit: the winning request's StudentAnswer rows
      // already exist, so this request's createMany hits the
      // @@unique([attempt_id, question_id]) constraint (P2002) and the whole
      // transaction rolls back cleanly.
      if (e?.code === "P2002") throw new BadRequestException("This exam attempt was already submitted");
      throw e;
    }
  }

  // ── Admin: Manual Grading Queue (admin-exam.paii.ca) ──────────────────────

  async adminListPendingGrading(query: { page?: number; limit?: number; certificationId?: string }) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, query.limit ?? 20);
    const where: Prisma.ExamAttemptWhereInput = {
      status: ExamAttemptStatus.pending_grading,
      ...(query.certificationId ? { enrollment: { certification_id: query.certificationId } } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.examAttempt.findMany({
        where,
        include: {
          user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
          enrollment: { include: { certification: { select: { title: true, acronym: true } } } },
        },
        orderBy: { submitted_at: "asc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.examAttempt.count({ where }),
    ]);
    return { data: items, meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) } };
  }

  async adminGetGradingDetail(attemptId: string) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, status: ExamAttemptStatus.pending_grading },
      include: {
        user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
        enrollment: { include: { certification: { select: { title: true, acronym: true, passing_score: true } } } },
        student_answers: {
          include: { question: { include: { options: { orderBy: { sort_order: "asc" } } } } },
        },
      },
    });
    if (!attempt) throw new NotFoundException("Pending-grading attempt not found");
    return attempt;
  }

  async adminSubmitManualGrades(
    attemptId: string,
    adminId: string,
    dto: { grades: Array<{ student_answer_id: string; points_awarded: number }> },
  ) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, status: ExamAttemptStatus.pending_grading },
      include: { student_answers: { include: { question: { select: { type: true, points: true } } } } },
    });
    if (!attempt) throw new NotFoundException("Pending-grading attempt not found");

    const manualAnswers = attempt.student_answers.filter((a) => MANUAL_REVIEW_TYPES.has(a.question.type));
    const gradeMap = new Map((dto.grades ?? []).map((g) => [g.student_answer_id, g.points_awarded]));

    // Reject partial grading outright — silently defaulting an ungraded
    // manual answer to zero would fail a student on a staff oversight, not
    // on their own performance.
    for (const a of manualAnswers) {
      if (!gradeMap.has(a.id)) {
        throw new BadRequestException("Every manual-review answer must be graded before finalizing this attempt.");
      }
      const points = gradeMap.get(a.id);
      if (typeof points !== "number" || !Number.isFinite(points) || points < 0 || points > a.question.points) {
        throw new BadRequestException(`points_awarded must be between 0 and ${a.question.points}`);
      }
    }

    const meta = attempt.answers as any;
    const timedOut = meta?.timed_out === true;

    const updated = await this.prisma.$transaction(async (tx) => {
      for (const a of manualAnswers) {
        const points = gradeMap.get(a.id)!;
        await tx.studentAnswer.update({
          where: { id: a.id },
          data: { points_awarded: points, is_correct: points >= a.question.points },
        });
      }
      const allAnswers = await tx.studentAnswer.findMany({
        where: { attempt_id: attemptId },
        include: { question: { select: { points: true } } },
      });
      const totalPoints = allAnswers.reduce((sum, a) => sum + a.question.points, 0);
      const earnedPoints = allAnswers.reduce((sum, a) => sum + (a.points_awarded ?? 0), 0);
      const scorePercentage = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
      // Mirrors the flat path's `passed = !timedOut && score >= passing_score`
      // exactly — a late submission can't be rescued by generous grading.
      const passed = !timedOut && scorePercentage >= attempt.passing_score;

      return tx.examAttempt.update({
        where: { id: attemptId },
        data: {
          status: passed ? ExamAttemptStatus.passed : ExamAttemptStatus.failed,
          passed,
          score_percentage: scorePercentage,
          correct_answers: allAnswers.filter((a) => a.is_correct).length,
          graded_by: adminId,
          graded_at: new Date(),
        },
      });
    });

    await this.auditLog.log({
      userId: adminId,
      action: "exam_attempt.manually_graded",
      entityType: "ExamAttempt",
      entityId: attemptId,
      newValue: { score_percentage: updated.score_percentage, passed: updated.passed },
    });

    if (updated.passed) {
      await this.certificates.tryAutoIssue(updated.enrollment_id, Number(updated.score_percentage)).catch(() => {});
    }
    this.sendExamGradedEmail(updated.user_id, updated.enrollment_id, Number(updated.score_percentage), updated.passed!).catch(() => {});

    return updated;
  }

  // ── Admin: Exam Versions (Exam Bank) ──────────────────────────────────────

  async adminListExams(certificationId: string) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT e.*, COUNT(b.id)::int AS question_count
       FROM lms.exams e
       LEFT JOIN lms.exam_bank b ON b.exam_id = e.id
       WHERE e.certification_id = $1
       GROUP BY e.id
       ORDER BY e.created_at ASC`,
      certificationId,
    );
    return rows;
  }

  async adminGetExam(examId: string) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.exams WHERE id = $1`, examId,
    );
    if (!rows.length) throw new NotFoundException("Exam not found");
    return rows[0];
  }

  async adminCreateExam(certificationId: string, dto: { title: string; version?: string; description?: string }) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `INSERT INTO lms.exams (certification_id, title, version, description)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      certificationId, dto.title, dto.version ?? null, dto.description ?? null,
    );
    return rows[0];
  }

  async adminUpdateExam(examId: string, dto: { title?: string; version?: string; description?: string; is_active?: boolean }) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `UPDATE lms.exams SET
         title = COALESCE($2, title),
         version = COALESCE($3, version),
         description = COALESCE($4, description),
         is_active = COALESCE($5, is_active),
         updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      examId, dto.title ?? null, dto.version ?? null, dto.description ?? null, dto.is_active ?? null,
    );
    if (!rows.length) throw new NotFoundException("Exam not found");
    return rows[0];
  }

  async adminDeleteExam(examId: string) {
    await this.prisma.$executeRawUnsafe(`DELETE FROM lms.exams WHERE id = $1`, examId);
    return { deleted: true };
  }

  // ── Admin: Exam Bank CRUD ──────────────────────────────────────────────────

  async adminListExamBank(certificationId: string, examId?: string) {
    if (examId) {
      return this.prisma.$queryRawUnsafe<any[]>(
        `SELECT * FROM lms.exam_bank WHERE certification_id = $1 AND exam_id = $2::uuid ORDER BY topic_tag ASC NULLS LAST, created_at ASC`,
        certificationId, examId,
      );
    }
    return this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.exam_bank WHERE certification_id = $1 ORDER BY topic_tag ASC NULLS LAST, created_at ASC`,
      certificationId,
    );
  }

  private normalizeDifficulty(d: unknown): number {
    if (d === "easy"   || d === 1) return 1;
    if (d === "hard"   || d === 3) return 3;
    if (typeof d === "number") return d;
    return 2; // default: medium
  }

  async adminCreateExamBankQuestion(dto: {
    certification_id: string;
    exam_id?: string;
    question_text: string;
    options: string[];
    correct_index: number;
    explanation?: string;
    topic_tag?: string;
    difficulty?: number | string;
  }) {
    const id = uuidv4();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `INSERT INTO lms.exam_bank (id, certification_id, exam_id, question_text, options, correct_index, explanation, topic_tag, difficulty, updated_at)
       VALUES ($1, $2, $3::uuid, $4, $5::jsonb, $6, $7, $8, $9, NOW()) RETURNING *`,
      id,
      dto.certification_id,
      dto.exam_id ?? null,
      dto.question_text,
      JSON.stringify(dto.options),
      Number(dto.correct_index),
      dto.explanation ?? null,
      dto.topic_tag ?? null,
      this.normalizeDifficulty(dto.difficulty),
    );
    return rows[0];
  }

  async adminUpdateExamBankQuestion(id: string, dto: Partial<{
    question_text: string; options: string[]; correct_index: number;
    explanation: string; topic_tag: string; difficulty: number | string; is_active: boolean;
  }>) {
    const q = await this.prisma.examBank.findUnique({ where: { id } });
    if (!q) throw new NotFoundException("Question not found");
    const data: any = { ...dto };
    if (dto.difficulty !== undefined) data.difficulty = this.normalizeDifficulty(dto.difficulty);
    if (dto.correct_index !== undefined) data.correct_index = Number(dto.correct_index);
    return this.prisma.examBank.update({ where: { id }, data });
  }

  async adminDeleteExamBankQuestion(id: string) {
    const q = await this.prisma.examBank.findUnique({ where: { id } });
    if (!q) throw new NotFoundException("Question not found");
    return this.prisma.examBank.delete({ where: { id } });
  }

  async adminGetAttemptDetail(attemptId: string) {
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
        enrollment: { include: { certification: { select: { title: true, acronym: true, passing_score: true } } } },
      },
    });
    if (!attempt) throw new NotFoundException("Attempt not found");

    const attemptData = attempt.answers as any;
    const questions = (attemptData?.questions ?? []) as any[];
    const submittedAnswers = (attemptData?.submitted_answers ?? {}) as Record<string, number>;

    if (!questions.length) return { ...attempt, sections: [] };

    const bankQuestions = await this.prisma.examBank.findMany({
      where: { id: { in: questions.map((q: any) => q.id) } },
    });
    const bankMap = new Map(bankQuestions.map((q) => [q.id, q]));

    const enriched = questions.map((q: any) => {
      const bank = bankMap.get(q.id);
      const studentAnswer = submittedAnswers[q.id] ?? null;
      const correctIndex = bank?.correct_index ?? null;
      const isCorrect = studentAnswer !== null && studentAnswer === correctIndex;
      return {
        id: q.id,
        question_text: q.question_text,
        options: q.options as string[],
        topic_tag: q.topic_tag ?? "General",
        student_answer: studentAnswer,
        correct_index: correctIndex,
        is_correct: isCorrect,
        explanation: bank?.explanation ?? null,
      };
    });

    const sectionMap = new Map<string, typeof enriched>();
    for (const q of enriched) {
      if (!sectionMap.has(q.topic_tag)) sectionMap.set(q.topic_tag, []);
      sectionMap.get(q.topic_tag)!.push(q);
    }

    const sections = Array.from(sectionMap.entries()).map(([tag, qs]) => {
      const correct = qs.filter((q) => q.is_correct).length;
      const total = qs.length;
      const sectionScore = total > 0 ? Math.round((correct / total) * 100) : 0;
      return { tag, questions: qs, total, correct, score: sectionScore, passed: sectionScore >= 70 };
    });

    return { ...attempt, sections };
  }

  async adminOverrideScore(
    attemptId: string,
    adminId: string,
    dto: { score_percentage: number; passed: boolean; override_reason: string },
  ) {
    if (typeof dto.score_percentage !== "number" || !Number.isFinite(dto.score_percentage) || dto.score_percentage < 0 || dto.score_percentage > 100) {
      throw new BadRequestException("score_percentage must be a number between 0 and 100");
    }
    if (typeof dto.passed !== "boolean") {
      throw new BadRequestException("passed must be a boolean");
    }
    if (typeof dto.override_reason !== "string" || dto.override_reason.trim().length === 0) {
      throw new BadRequestException("override_reason is required — this action issues/revokes a certification and must be justified for the audit trail");
    }

    const attempt = await this.prisma.examAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) throw new NotFoundException("Attempt not found");
    const updated = await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        score_percentage: dto.score_percentage,
        passed: dto.passed,
        status: dto.passed ? ExamAttemptStatus.passed : ExamAttemptStatus.failed,
        overridden_by: adminId,
        overridden_at: new Date(),
        override_reason: dto.override_reason.trim(),
      },
    });

    // An override to "passed" must still result in a certificate — same
    // contract as a normal passing submission in submitExam(), subject to
    // the same certification-fee eligibility gate via tryAutoIssue.
    if (dto.passed) {
      await this.certificates.tryAutoIssue(attempt.enrollment_id, dto.score_percentage).catch(() => {
        // Already issued — safe to ignore.
      });
    }

    return updated;
  }

  async adminGetAllAttempts() {
    return this.prisma.examAttempt.findMany({
      include: {
        user: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
        enrollment: {
          include: { certification: { select: { title: true } } },
        },
      },
      orderBy: { created_at: "desc" },
      take: 200,
    });
  }

  async adminGetProctorEvents(attemptId: string) {
    return this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.proctor_events WHERE attempt_id = $1 ORDER BY created_at ASC`,
      attemptId,
    );
  }

  async adminGetSnapshots(attemptId: string) {
    return this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.proctor_snapshots WHERE attempt_id = $1 ORDER BY created_at ASC`,
      attemptId,
    );
  }

  // ── Student: Proctor logging ───────────────────────────────────────────────

  async logProctorEvent(userId: string, attemptId: string, dto: { event_type: string; severity?: string; detail?: any }) {
    const attempt = await this.prisma.examAttempt.findFirst({ where: { id: attemptId, user_id: userId } });
    if (!attempt) throw new NotFoundException("Exam attempt not found");
    await this.prisma.$queryRawUnsafe(
      `INSERT INTO lms.proctor_events (attempt_id, event_type, severity, detail) VALUES ($1, $2, $3, $4::jsonb)`,
      attemptId, dto.event_type, dto.severity ?? "warning", JSON.stringify(dto.detail ?? {}),
    );
    return { recorded: true };
  }

  async logSnapshot(userId: string, attemptId: string, snapshotUrl: string, faceDetected: boolean | null) {
    const attempt = await this.prisma.examAttempt.findFirst({ where: { id: attemptId, user_id: userId } });
    if (!attempt) throw new NotFoundException("Exam attempt not found");
    await this.prisma.$queryRawUnsafe(
      `INSERT INTO lms.proctor_snapshots (attempt_id, snapshot_url, face_detected) VALUES ($1, $2, $3)`,
      attemptId, snapshotUrl, faceDetected,
    );
    return { recorded: true };
  }

  // ── Admin: Structured Exams ───────────────────────────────────────────────

  async adminListStructuredExams(certificationId: string) {
    return this.prisma.structuredExam.findMany({
      where: { certification_id: certificationId },
      include: {
        sections: {
          select: { id: true, _count: { select: { questions: true } } },
        },
      },
      orderBy: { created_at: "asc" },
    });
  }

  async adminGetStructuredExam(examId: string) {
    const exam = await this.prisma.structuredExam.findUnique({
      where: { id: examId },
      include: {
        sections: {
          orderBy: { sort_order: "asc" },
          include: {
            instruction_pages: { orderBy: { sort_order: "asc" } },
            questions: {
              orderBy: { sort_order: "asc" },
              include: {
                options: { orderBy: { sort_order: "asc" } },
                images: { orderBy: { sort_order: "asc" } },
              },
            },
          },
        },
      },
    });
    if (!exam) throw new NotFoundException("Structured exam not found");
    return exam;
  }

  async adminCreateStructuredExam(adminId: string, dto: {
    certification_id: string;
    title: string;
    description?: string;
    version?: string;
    passing_score?: number;
  }) {
    return this.prisma.structuredExam.create({
      data: {
        certification_id: dto.certification_id,
        title: dto.title,
        description: dto.description,
        version: dto.version,
        passing_score: dto.passing_score ?? 70,
        created_by: adminId,
      },
    });
  }

  async adminUpdateStructuredExam(examId: string, dto: {
    title?: string;
    description?: string;
    version?: string;
    passing_score?: number;
    status?: "draft" | "published" | "archived";
  }) {
    return this.prisma.structuredExam.update({ where: { id: examId }, data: dto });
  }

  async adminDeleteStructuredExam(examId: string) {
    await this.prisma.structuredExam.delete({ where: { id: examId } });
    return { deleted: true };
  }

  // ── Admin: Sections ───────────────────────────────────────────────────────

  async adminCreateSection(examId: string, dto: {
    title: string;
    description?: string;
    time_limit_minutes?: number;
    instructions?: string;
    sort_order?: number;
  }) {
    const maxOrder = await this.prisma.examSection.aggregate({
      where: { exam_id: examId },
      _max: { sort_order: true },
    });
    return this.prisma.examSection.create({
      data: {
        exam_id: examId,
        title: dto.title,
        description: dto.description,
        time_limit_minutes: dto.time_limit_minutes,
        instructions: dto.instructions,
        sort_order: dto.sort_order ?? (maxOrder._max.sort_order ?? -1) + 1,
      },
    });
  }

  async adminUpdateSection(sectionId: string, dto: {
    title?: string;
    description?: string;
    time_limit_minutes?: number | null;
    instructions?: string;
    sort_order?: number;
    is_required?: boolean;
    passing_score?: number;
  }) {
    return this.prisma.examSection.update({ where: { id: sectionId }, data: dto });
  }

  async adminDeleteSection(sectionId: string) {
    await this.prisma.examSection.delete({ where: { id: sectionId } });
    return { deleted: true };
  }

  // ── Admin: Instruction Pages ──────────────────────────────────────────────

  async adminCreateInstructionPage(sectionId: string, dto: { title?: string; content: string; sort_order?: number }) {
    const maxOrder = await this.prisma.sectionInstructionPage.aggregate({
      where: { section_id: sectionId },
      _max: { sort_order: true },
    });
    return this.prisma.sectionInstructionPage.create({
      data: {
        section_id: sectionId,
        title: dto.title,
        content: dto.content,
        sort_order: dto.sort_order ?? (maxOrder._max.sort_order ?? -1) + 1,
      },
    });
  }

  async adminUpdateInstructionPage(pageId: string, dto: { title?: string; content?: string; sort_order?: number }) {
    return this.prisma.sectionInstructionPage.update({ where: { id: pageId }, data: dto });
  }

  async adminDeleteInstructionPage(pageId: string) {
    await this.prisma.sectionInstructionPage.delete({ where: { id: pageId } });
    return { deleted: true };
  }

  // ── Admin: Questions ──────────────────────────────────────────────────────

  private normalizeQuestionType(raw: string): string {
    const t = (raw ?? "").toLowerCase().trim().replace(/-/g, "_");
    const aliases: Record<string, string> = {
      // mcq_single
      multiple_choice: "mcq_single", single_choice: "mcq_single",
      single_answer: "mcq_single", mcq: "mcq_single", radio: "mcq_single",
      // mcq_multiple
      multiple_answer: "mcq_multiple", multiple_answers: "mcq_multiple",
      multi_choice: "mcq_multiple", checkbox: "mcq_multiple",
      // true_false
      boolean: "true_false", yes_no: "true_false", tf: "true_false",
      // open_short
      short_answer: "open_short", short: "open_short",
      brief_answer: "open_short", open: "open_short",
      // open_long
      long_answer: "open_long", long: "open_long", extended_answer: "open_long",
      // fill_blank
      fill_in_blank: "fill_blank", fill_in_the_blank: "fill_blank",
      fill_blanks: "fill_blank", cloze: "fill_blank", blank: "fill_blank",
      // matching
      match: "matching", match_pairs: "matching", pair_matching: "matching",
      // ordering
      order: "ordering", sequence: "ordering", arrangement: "ordering",
      sequencing: "ordering",
      // dropdown
      select: "dropdown", drop_down: "dropdown", select_one: "dropdown",
      // code / html
      code_question: "code", programming: "code",
      html_question: "html", interactive: "html",
    };
    const valid = new Set([
      "mcq_single","mcq_multiple","true_false","open_short","open_long",
      "essay","fill_blank","matching","ordering","dropdown","code","html",
    ]);
    return valid.has(aliases[t] ?? t) ? (aliases[t] ?? t) : "mcq_single";
  }

  async adminCreateQuestion(sectionId: string, dto: {
    type: string;
    question_text: string;
    explanation?: string;
    points?: number;
    sort_order?: number;
    metadata?: any;
    options?: Array<{ text: string; is_correct: boolean; sort_order?: number; match_text?: string }>;
  }) {
    const maxOrder = await this.prisma.examQuestion.aggregate({
      where: { section_id: sectionId },
      _max: { sort_order: true },
    });
    return this.prisma.examQuestion.create({
      data: {
        section_id: sectionId,
        type: this.normalizeQuestionType(dto.type) as any,
        question_text: dto.question_text,
        explanation: dto.explanation,
        points: dto.points ?? 1,
        sort_order: dto.sort_order ?? (maxOrder._max.sort_order ?? -1) + 1,
        metadata: dto.metadata,
        options: dto.options
          ? { create: dto.options.map((o, i) => ({ ...o, sort_order: o.sort_order ?? i })) }
          : undefined,
      },
      include: { options: { orderBy: { sort_order: "asc" } } },
    });
  }

  async adminUpdateQuestion(questionId: string, dto: {
    type?: string;
    question_text?: string;
    explanation?: string | null;
    points?: number;
    sort_order?: number;
    is_required?: boolean;
    metadata?: any;
  }) {
    const data: any = { ...dto };
    if (data.type) data.type = this.normalizeQuestionType(data.type);
    return this.prisma.examQuestion.update({
      where: { id: questionId },
      data,
      include: { options: { orderBy: { sort_order: "asc" } } },
    });
  }

  async adminDeleteQuestion(questionId: string) {
    await this.prisma.examQuestion.delete({ where: { id: questionId } });
    return { deleted: true };
  }

  async adminReplaceOptions(questionId: string, options: Array<{
    text: string;
    is_correct: boolean;
    sort_order?: number;
    match_text?: string;
  }>) {
    await this.prisma.$transaction([
      this.prisma.questionOption.deleteMany({ where: { question_id: questionId } }),
      this.prisma.questionOption.createMany({
        data: options.map((o, i) => ({
          question_id: questionId,
          text: o.text,
          is_correct: o.is_correct,
          sort_order: o.sort_order ?? i,
          match_text: o.match_text,
        })),
      }),
    ]);
    return this.prisma.questionOption.findMany({
      where: { question_id: questionId },
      orderBy: { sort_order: "asc" },
    });
  }

  // ── Admin: Question Images ────────────────────────────────────────────────

  async adminAddQuestionImage(questionId: string, dto: { url: string; alt_text?: string }) {
    const maxOrder = await this.prisma.questionImage.aggregate({
      where: { question_id: questionId },
      _max: { sort_order: true },
    });
    return this.prisma.questionImage.create({
      data: {
        question_id: questionId,
        url: dto.url,
        alt_text: dto.alt_text ?? null,
        sort_order: (maxOrder._max.sort_order ?? -1) + 1,
      },
    });
  }

  async adminDeleteQuestionImage(imageId: string) {
    await this.prisma.questionImage.delete({ where: { id: imageId } });
    return { deleted: true };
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
