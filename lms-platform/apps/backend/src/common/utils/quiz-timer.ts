import { BadRequestException } from "@nestjs/common";
import type { PrismaService } from "../../modules/prisma/prisma.service";

// Timed lesson quizzes (lessons.time_limit_minutes). Shared by the
// certification player (learning.service) and the prep-course player
// (prep-courses.service) so both enforce the limit the same way.
//
// The server owns the clock: starting an attempt stores
// lesson_progress.quiz_attempt_started_at, and a submission is measured
// against that. Reloading the page, opening a second tab or changing the
// device clock never gives more time. The player counts down and submits
// by itself at zero. Answers that arrive later than the grace period
// below are not counted, so the attempt is graded as if nothing had been
// answered.

/** Room for a slow network on the automatic submit at zero. */
export const QUIZ_TIMER_GRACE_MS = 60_000;

export type QuizTimerView = {
  time_limit_minutes: number;
  started_at: string | null;
  deadline: string | null;
  /** Seconds left by the server's clock; null when not started. */
  remaining_seconds: number | null;
};

export function quizDeadline(startedAt: Date, limitMinutes: number): Date {
  return new Date(startedAt.getTime() + limitMinutes * 60_000);
}

export function quizTimerView(limitMinutes: number, startedAt: Date | null | undefined, now = new Date()): QuizTimerView {
  if (!startedAt) return { time_limit_minutes: limitMinutes, started_at: null, deadline: null, remaining_seconds: null };
  const deadline = quizDeadline(startedAt, limitMinutes);
  return {
    time_limit_minutes: limitMinutes,
    started_at: startedAt.toISOString(),
    deadline: deadline.toISOString(),
    remaining_seconds: Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / 1000)),
  };
}

/**
 * Checks a submission against the time limit. Untimed quizzes pass through.
 * A timed quiz must have been started; `late` means the answers arrived
 * after the deadline plus grace and must not be counted.
 */
export function checkTimedSubmission(
  limitMinutes: number | null | undefined,
  startedAt: Date | null | undefined,
  now = new Date(),
): { timed: boolean; late: boolean } {
  if (!limitMinutes) return { timed: false, late: false };
  if (!startedAt) throw new BadRequestException("This quiz is timed. Start it before submitting your answers.");
  return { timed: true, late: now.getTime() > quizDeadline(startedAt, limitMinutes).getTime() + QUIZ_TIMER_GRACE_MS };
}

/**
 * Starts the clock on a timed quiz attempt, or returns the attempt already
 * running (its clock keeps going). Refuses when no attempts are left.
 * `link` is the enrollment column the progress row belongs to.
 */
export async function startQuizAttempt(
  prisma: PrismaService,
  args: {
    userId: string;
    lessonId: string;
    limitMinutes: number;
    maxAttempts: number;
    link: { enrollment_id: string } | { course_enrollment_id: string };
  },
): Promise<QuizTimerView> {
  const where = { user_id_lesson_id: { user_id: args.userId, lesson_id: args.lessonId } };
  const existing = await prisma.lessonProgress.findUnique({ where });
  if ((existing?.quiz_attempts ?? 0) >= args.maxAttempts) {
    throw new BadRequestException(`Maximum attempts (${args.maxAttempts}) reached`);
  }
  if (existing?.quiz_attempt_started_at) return quizTimerView(args.limitMinutes, existing.quiz_attempt_started_at);

  const now = new Date();
  if (existing) {
    // Only sets the start if no attempt is running, so two tabs pressing
    // Start at once still share one clock.
    await prisma.lessonProgress.updateMany({
      where: { id: existing.id, quiz_attempt_started_at: null },
      data: { quiz_attempt_started_at: now },
    });
  } else {
    try {
      await prisma.lessonProgress.create({
        data: { user_id: args.userId, lesson_id: args.lessonId, ...args.link, quiz_attempt_started_at: now },
      });
    } catch (e: any) {
      if (e?.code !== "P2002") throw e;
      // Created by a parallel request: fall through and use its row.
      await prisma.lessonProgress.updateMany({
        where: { user_id: args.userId, lesson_id: args.lessonId, quiz_attempt_started_at: null },
        data: { quiz_attempt_started_at: now },
      });
    }
  }
  const row = await prisma.lessonProgress.findUnique({ where });
  return quizTimerView(args.limitMinutes, row?.quiz_attempt_started_at ?? now);
}
