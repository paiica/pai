import { ExamAttemptStatus } from "@prisma/client";
import { countCycleAttempts, freshCycleData, getAttemptCycleState, reRegistrationBlockReason } from "./attempt-cycle";

// Minimal in-memory stand-in for the two Prisma delegates the helpers use.
function buildDb(opts: {
  enrolledAt?: Date;
  maxRetakesIncluded?: number;
  attempts?: Array<{ started_at: Date; status: ExamAttemptStatus; passed?: boolean }>;
}) {
  const enrolledAt = opts.enrolledAt ?? new Date("2026-06-01");
  const attempts = opts.attempts ?? [];
  const inCycle = (where: any) =>
    attempts.filter((a) =>
      a.started_at >= where.started_at.gte &&
      (where.passed === undefined || !!a.passed === where.passed) &&
      (where.status === undefined || a.status === where.status));
  return {
    enrollment: {
      findUnique: jest.fn().mockResolvedValue({
        id: "enr-1",
        enrolled_at: enrolledAt,
        certification: { max_retakes_included: opts.maxRetakesIncluded ?? 1 },
      }),
    },
    examAttempt: {
      count: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(inCycle(where).length)),
      findFirst: jest.fn().mockImplementation(({ where }: any) => {
        const list = inCycle(where).sort((a, b) => b.started_at.getTime() - a.started_at.getTime());
        return Promise.resolve(list[0] ?? null);
      }),
    },
  } as any;
}

const failed = (d: string) => ({ started_at: new Date(d), status: ExamAttemptStatus.failed, passed: false });
const passed = (d: string) => ({ started_at: new Date(d), status: ExamAttemptStatus.passed, passed: true });

describe("attempt cycles", () => {
  it("counts only attempts started on or after the current registration date", async () => {
    const db = buildDb({ enrolledAt: new Date("2026-06-01"), attempts: [failed("2026-01-10"), failed("2026-02-10"), failed("2026-06-05")] });
    await expect(countCycleAttempts(db, "enr-1")).resolves.toBe(1);
  });

  it("is exhausted once every allowed attempt in the cycle has failed", async () => {
    const db = buildDb({ maxRetakesIncluded: 1, attempts: [failed("2026-06-02"), failed("2026-06-20")] });
    const state = await getAttemptCycleState(db, "enr-1");
    expect(state).toMatchObject({ attemptsUsed: 2, maxAttempts: 2, exhausted: true, retakeAvailable: false, passed: false });
  });

  it("offers a retake (not re-registration) after one failure with a retake left", async () => {
    const db = buildDb({ maxRetakesIncluded: 1, attempts: [failed("2026-06-02")] });
    const state = await getAttemptCycleState(db, "enr-1");
    expect(state).toMatchObject({ exhausted: false, retakeAvailable: true });
  });

  it("is not exhausted while the last attempt is still awaiting grading", async () => {
    const db = buildDb({
      maxRetakesIncluded: 1,
      attempts: [failed("2026-06-02"), { started_at: new Date("2026-06-20"), status: ExamAttemptStatus.pending_grading }],
    });
    const state = await getAttemptCycleState(db, "enr-1");
    expect(state?.exhausted).toBe(false);
  });
});

describe("reRegistrationBlockReason", () => {
  it("allows re-registering after every attempt failed", async () => {
    const db = buildDb({ maxRetakesIncluded: 1, attempts: [failed("2026-06-02"), failed("2026-06-20")] });
    await expect(reRegistrationBlockReason(db, { id: "enr-1", status: "active" })).resolves.toBeNull();
  });

  it("allows re-registering after the registration or retake window lapsed", async () => {
    const db = buildDb({});
    await expect(reRegistrationBlockReason(db, { id: "enr-1", status: "registration_expired" })).resolves.toBeNull();
    await expect(reRegistrationBlockReason(db, { id: "enr-1", status: "retake_expired" })).resolves.toBeNull();
    await expect(reRegistrationBlockReason(db, { id: "enr-1", status: "expired" })).resolves.toBeNull();
  });

  it("points to a retake when one is still available", async () => {
    const db = buildDb({ maxRetakesIncluded: 1, attempts: [failed("2026-06-02")] });
    await expect(reRegistrationBlockReason(db, { id: "enr-1", status: "active" })).resolves.toMatch(/retake available/);
  });

  it("blocks while enrolled with attempts left, and after passing or completing", async () => {
    await expect(reRegistrationBlockReason(buildDb({}), { id: "enr-1", status: "active" })).resolves.toMatch(/already enrolled/);
    await expect(reRegistrationBlockReason(buildDb({ attempts: [passed("2026-06-02")] }), { id: "enr-1", status: "active" })).resolves.toMatch(/already passed/);
    await expect(reRegistrationBlockReason(buildDb({}), { id: "enr-1", status: "completed" })).resolves.toMatch(/already earned/);
  });

  it("ignores failures from a previous registration once registered again", async () => {
    // Two failures before the new registration date, none since: enrolled with attempts left.
    const db = buildDb({ enrolledAt: new Date("2026-06-01"), maxRetakesIncluded: 1, attempts: [failed("2026-01-10"), failed("2026-02-10")] });
    await expect(reRegistrationBlockReason(db, { id: "enr-1", status: "active" })).resolves.toMatch(/already enrolled/);
  });
});

describe("freshCycleData", () => {
  const now = new Date("2026-12-27T12:00:00Z");

  it("resets the registration date and retake credits", () => {
    expect(freshCycleData({ expires_at: null }, now)).toEqual({ status: "active", enrolled_at: now, paid_retakes: 0, completed_at: null });
  });

  it("clears a past expiry date so the nightly job doesn't re-expire it", () => {
    expect(freshCycleData({ expires_at: new Date("2026-01-01") }, now)).toMatchObject({ expires_at: null });
    expect(freshCycleData({ expires_at: new Date("2027-06-01") }, now)).not.toHaveProperty("expires_at");
  });
});
