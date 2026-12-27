import { ExamAttemptStatus, Prisma, PrismaClient } from "@prisma/client";

// ─── Exam attempt cycles ──────────────────────────────────────────────────
//
// A student can register for the same certification more than once (after
// failing every attempt, or after their registration/retake window lapses).
// There's only ever one Enrollment row per student per certification (the
// [user_id, certification_id] unique constraint), so each new registration
// re-uses that row and resets Enrollment.enrolled_at (and paid_retakes).
//
// Every attempt-cap / retake / "attempts left" calculation therefore counts
// only the attempts started on or after enrolled_at — the current cycle.
// Earlier attempts are kept as history (scores, admin views) but no longer
// count against the student once they've registered again.

type Db = PrismaClient | Prisma.TransactionClient;

export function cycleAttemptsWhere(enrollment: { id: string; enrolled_at: Date }): Prisma.ExamAttemptWhereInput {
  return { enrollment_id: enrollment.id, started_at: { gte: enrollment.enrolled_at } };
}

export async function countCycleAttempts(db: Db, enrollmentId: string): Promise<number> {
  const enrollment = await db.enrollment.findUnique({ where: { id: enrollmentId }, select: { id: true, enrolled_at: true } });
  if (!enrollment) return 0;
  return db.examAttempt.count({ where: cycleAttemptsWhere(enrollment) });
}

export interface AttemptCycleState {
  attemptsUsed: number;
  maxAttempts: number;
  passed: boolean;
  // Every attempt in this cycle is used up and all of them were graded as
  // failed — the student has to register again to continue.
  exhausted: boolean;
  // The latest attempt failed and another attempt is still allowed in this
  // cycle (a retake), so registering again from scratch isn't needed.
  retakeAvailable: boolean;
}

export async function getAttemptCycleState(db: Db, enrollmentId: string): Promise<AttemptCycleState | null> {
  const enrollment = await db.enrollment.findUnique({
    where: { id: enrollmentId },
    select: { id: true, enrolled_at: true, certification: { select: { max_retakes_included: true } } },
  });
  if (!enrollment) return null;

  const where = cycleAttemptsWhere(enrollment);
  const [attemptsUsed, passedCount, failedCount, latest] = await Promise.all([
    db.examAttempt.count({ where }),
    db.examAttempt.count({ where: { ...where, passed: true } }),
    db.examAttempt.count({ where: { ...where, status: ExamAttemptStatus.failed } }),
    db.examAttempt.findFirst({ where, orderBy: { started_at: "desc" }, select: { status: true } }),
  ]);

  const maxAttempts = enrollment.certification.max_retakes_included + 1;
  const passed = passedCount > 0;
  const exhausted = !passed && attemptsUsed >= maxAttempts && failedCount === attemptsUsed;
  const retakeAvailable = !passed && !exhausted && attemptsUsed < maxAttempts && latest?.status === ExamAttemptStatus.failed;

  return { attemptsUsed, maxAttempts, passed, exhausted, retakeAvailable };
}

// Enrollment states from which the student may register (and pay) for the
// same certification again, starting a fresh attempt cycle.
export const REREGISTRABLE_STATUSES = ["registration_expired", "retake_expired", "expired"] as const;

// Resolves whether a student with this existing enrollment can register for
// the certification again. Returns null when they can, or the reason (shown
// to the student) when they can't.
export async function reRegistrationBlockReason(
  db: Db,
  enrollment: { id: string; status: string },
): Promise<string | null> {
  if (enrollment.status === "completed") return "You have already earned this certification.";
  if ((REREGISTRABLE_STATUSES as readonly string[]).includes(enrollment.status)) return null;
  if (enrollment.status === "suspended") return null; // access paused — registering again is how they resume

  // active: only once every attempt in this cycle is used and failed
  const state = await getAttemptCycleState(db, enrollment.id);
  if (!state || state.exhausted) return null;
  if (state.passed) return "You have already passed this certification's exam.";
  if (state.retakeAvailable) return "You still have a retake available for this certification — purchase a retake from your certification page instead of registering again.";
  return "You are already enrolled in this certification.";
}

// Data to apply to an existing enrollment when a new registration is
// approved/paid — starts a fresh attempt cycle. A past expires_at is
// cleared too, otherwise the nightly expiry job would immediately flip the
// re-activated enrollment back to "expired".
export function freshCycleData(existing: { expires_at: Date | null }, now: Date = new Date()) {
  return {
    status: "active" as const,
    enrolled_at: now,
    paid_retakes: 0,
    completed_at: null,
    ...(existing.expires_at && existing.expires_at < now ? { expires_at: null } : {}),
  };
}
