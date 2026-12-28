import { BadRequestException } from "@nestjs/common";
import { QUIZ_TIMER_GRACE_MS, checkTimedSubmission, quizTimerView, startQuizAttempt } from "./quiz-timer";

const start = new Date("2026-12-28T10:00:00.000Z");
const at = (ms: number) => new Date(start.getTime() + ms);

describe("quiz timer", () => {
  describe("checkTimedSubmission", () => {
    it("lets untimed quizzes through without a start", () => {
      expect(checkTimedSubmission(null, null)).toEqual({ timed: false, late: false });
      expect(checkTimedSubmission(0, null)).toEqual({ timed: false, late: false });
    });

    it("requires a timed quiz to have been started", () => {
      expect(() => checkTimedSubmission(30, null)).toThrow(BadRequestException);
    });

    it("counts answers up to the deadline plus grace, not after", () => {
      const limit = 30 * 60_000;
      expect(checkTimedSubmission(30, start, at(limit - 1)).late).toBe(false);
      expect(checkTimedSubmission(30, start, at(limit + QUIZ_TIMER_GRACE_MS)).late).toBe(false);
      expect(checkTimedSubmission(30, start, at(limit + QUIZ_TIMER_GRACE_MS + 1)).late).toBe(true);
    });
  });

  describe("quizTimerView", () => {
    it("reports not started", () => {
      expect(quizTimerView(20, null)).toEqual({ time_limit_minutes: 20, started_at: null, deadline: null, remaining_seconds: null });
    });

    it("counts down by the server clock and stops at zero", () => {
      expect(quizTimerView(20, start, at(5 * 60_000)).remaining_seconds).toBe(15 * 60);
      expect(quizTimerView(20, start, at(25 * 60_000)).remaining_seconds).toBe(0);
      expect(quizTimerView(20, start).deadline).toBe("2026-12-28T10:20:00.000Z");
    });
  });

  describe("startQuizAttempt", () => {
    function prismaWith(row: any) {
      let current = row;
      return {
        lessonProgress: {
          findUnique: jest.fn(async () => current),
          updateMany: jest.fn(async ({ data }: any) => { current = { ...current, ...data }; return { count: 1 }; }),
          create: jest.fn(async ({ data }: any) => { current = { id: "new", quiz_attempts: 0, ...data }; return current; }),
        },
      } as any;
    }
    const args = { userId: "u", lessonId: "l", limitMinutes: 30, maxAttempts: 1, link: { enrollment_id: "e" } };

    it("keeps the clock of an attempt already running (a reload doesn't reset it)", async () => {
      const prisma = prismaWith({ id: "p", quiz_attempts: 0, quiz_attempt_started_at: start });
      const view = await startQuizAttempt(prisma, args);
      expect(view.started_at).toBe(start.toISOString());
      expect(prisma.lessonProgress.updateMany).not.toHaveBeenCalled();
    });

    it("starts a new clock, only if none is running", async () => {
      const prisma = prismaWith({ id: "p", quiz_attempts: 0, quiz_attempt_started_at: null });
      const view = await startQuizAttempt(prisma, args);
      expect(view.started_at).not.toBeNull();
      expect(prisma.lessonProgress.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "p", quiz_attempt_started_at: null } }),
      );
    });

    it("creates the progress row on a first visit", async () => {
      const prisma = prismaWith(null);
      const view = await startQuizAttempt(prisma, args);
      expect(view.started_at).not.toBeNull();
      expect(prisma.lessonProgress.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ enrollment_id: "e", lesson_id: "l" }) }),
      );
    });

    it("refuses when no attempts are left", async () => {
      const prisma = prismaWith({ id: "p", quiz_attempts: 1, quiz_attempt_started_at: null });
      await expect(startQuizAttempt(prisma, args)).rejects.toThrow("Maximum attempts (1) reached");
    });
  });
});
