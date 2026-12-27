import { ExamsService } from "./exams.service";

// Prisma's generated enum object doesn't resolve reliably under ts-jest's
// isolatedModules transpilation — these mirror its known string values,
// which is what the enum is backed by at runtime regardless.
const ExamAttemptStatus = { in_progress: "in_progress", passed: "passed", failed: "failed" } as const;

describe("ExamsService — server-side exam integrity", () => {
  function buildService(attemptOverrides: Partial<any> = {}) {
    const now = Date.now();
    const attempt = {
      id: "attempt-1",
      user_id: "user-1",
      enrollment_id: "enrollment-1",
      status: ExamAttemptStatus.in_progress,
      started_at: new Date(now - 10 * 60 * 1000), // started 10 minutes ago
      time_limit_seconds: 5 * 60, // 5-minute exam — already expired
      passing_score: 70,
      answers: { questions: [{ id: "q1" }] },
      ...attemptOverrides,
    };

    const updateMock = jest.fn().mockResolvedValue(attempt);
    // submitExam does its state transition via updateMany (status: in_progress
    // guarded in the WHERE clause, so a concurrent duplicate submit gets
    // count: 0 instead of re-grading) — mock it as succeeding once, matching
    // the single-caller scenarios these tests exercise.
    const updateManyMock = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      examAttempt: {
        findFirst: jest.fn().mockResolvedValue(attempt),
        update: updateMock,
        updateMany: updateManyMock,
      },
      examBank: {
        findMany: jest.fn().mockResolvedValue([{ id: "q1", correct_index: 0 }]),
      },
    } as any;

    const certificates = { tryAutoIssue: jest.fn().mockResolvedValue({}) } as any;
    const mail = {} as any;
    const prepCourses = {} as any;
    const auditLog = { log: jest.fn().mockResolvedValue(undefined) } as any;
    const siteSettings = { getAll: jest.fn().mockResolvedValue({}) } as any;

    const service = new ExamsService(prisma, mail, certificates, prepCourses, auditLog, siteSettings);
    return { service, prisma, certificates, updateMock, updateManyMock, attempt };
  }

  it("fails a submission that arrives after the time limit even with a perfect score", async () => {
    const { service, updateManyMock, certificates } = buildService();

    const result = await service.submitExam("user-1", "attempt-1", { q1: 0 });

    expect(result.passed).toBe(false);
    expect(result.timed_out).toBe(true);
    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ passed: false, status: ExamAttemptStatus.failed }) }),
    );
    // A failed/timed-out attempt must never trigger certificate issuance.
    expect(certificates.tryAutoIssue).not.toHaveBeenCalled();
  });

  it("rejects a duplicate concurrent submit instead of re-grading or re-issuing a certificate", async () => {
    const { service, updateManyMock, certificates } = buildService({
      started_at: new Date(Date.now() - 60 * 1000),
    });
    // Simulate losing the race: another request already flipped this attempt
    // out of in_progress, so the WHERE-guarded updateMany matches zero rows.
    updateManyMock.mockResolvedValue({ count: 0 });

    await expect(service.submitExam("user-1", "attempt-1", { q1: 0 })).rejects.toThrow(
      "This exam attempt was already submitted",
    );
    expect(certificates.tryAutoIssue).not.toHaveBeenCalled();
  });

  it("passes and calls tryAutoIssue (not issue directly) when submitted within the time limit with a passing score", async () => {
    const { service, certificates } = buildService({
      started_at: new Date(Date.now() - 60 * 1000), // 1 minute ago, well inside the limit
    });

    const result = await service.submitExam("user-1", "attempt-1", { q1: 0 });

    expect(result.passed).toBe(true);
    expect(result.timed_out).toBe(false);
    expect(certificates.tryAutoIssue).toHaveBeenCalledWith("enrollment-1", 100);
  });

  it("still returns a passing result even when tryAutoIssue declines to issue (e.g. certification fee still unpaid)", async () => {
    const { service, certificates } = buildService({
      started_at: new Date(Date.now() - 60 * 1000),
    });
    certificates.tryAutoIssue.mockResolvedValue(null);

    const result = await service.submitExam("user-1", "attempt-1", { q1: 0 });

    expect(result.passed).toBe(true);
    expect(certificates.tryAutoIssue).toHaveBeenCalledWith("enrollment-1", 100);
  });

  it("accepts a submission past the base duration when the attempt's limit includes extra time", async () => {
    // 90-minute session + 30 minutes extra time, submitted at minute 100.
    const { service, certificates } = buildService({
      started_at: new Date(Date.now() - 100 * 60 * 1000),
      time_limit_seconds: 120 * 60,
      extra_time_minutes: 30,
    });

    const result = await service.submitExam("user-1", "attempt-1", { q1: 0 });

    expect(result.timed_out).toBe(false);
    expect(result.passed).toBe(true);
    expect(certificates.tryAutoIssue).toHaveBeenCalledWith("enrollment-1", 100);
  });

  it("returns the server-computed remaining time with the attempt so a reload resumes the countdown", async () => {
    const { service, prisma } = buildService({
      started_at: new Date(Date.now() - 10 * 60 * 1000),
      time_limit_seconds: 120 * 60,
      extra_time_minutes: 30,
    });
    prisma.examAttempt.findFirst.mockResolvedValue({
      ...(await prisma.examAttempt.findFirst()),
      enrollment: { certification: { title: "T", acronym: "T", passing_score: 70 } },
    });

    const view: any = await service.getAttempt("user-1", "attempt-1");

    expect(view.extra_time_minutes).toBe(30);
    // ~110 minutes left; allow a second of slack for the test's own runtime.
    expect(view.remaining_seconds).toBeGreaterThanOrEqual(110 * 60 - 1);
    expect(view.remaining_seconds).toBeLessThanOrEqual(110 * 60);
  });
});

describe("ExamsService — attempt creation with extra time", () => {
  function buildCreateService() {
    const create = jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: "a1", ...data }));
    const tx = {
      examAttempt: { count: jest.fn().mockResolvedValue(0), create },
      enrollment: { findUnique: jest.fn().mockResolvedValue({ id: "e1", enrolled_at: new Date(0) }) },
    };
    const prisma = { $transaction: jest.fn().mockImplementation((fn: any) => fn(tx)) } as any;
    const service = new ExamsService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    return { service, create };
  }
  const enrollment = {
    paid_retakes: 0,
    certification: { max_retakes_included: 1, exam_questions_count: 1, passing_score: 70, exam_duration_minutes: 60 },
  };

  it("folds a booking's extra time into a flat attempt's time limit and records the snapshot", async () => {
    const { service, create } = buildCreateService();
    await service.createAttemptSerialized("u1", "e1", enrollment, [{ id: "q1" }], 90 * 60, 30);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ time_limit_seconds: 120 * 60, extra_time_minutes: 30 }),
    }));
  });

  it("leaves a self-serve attempt at the certification duration with no extra time", async () => {
    const { service, create } = buildCreateService();
    await service.createAttemptSerialized("u1", "e1", enrollment, [{ id: "q1" }]);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ time_limit_seconds: 60 * 60, extra_time_minutes: 0 }),
    }));
  });

  it("folds extra time into a structured attempt's time limit", async () => {
    const { service, create } = buildCreateService();
    await service.createStructuredAttempt(
      "u1", "e1", { paid_retakes: 0, certification: { max_retakes_included: 1 } },
      { id: "x1", passing_score: 70, sections: [{ questions: [{ id: "q1" }] }] },
      90 * 60, 45,
    );
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ time_limit_seconds: 135 * 60, extra_time_minutes: 45 }),
    }));
  });
});
