// Pure helpers for an exam attempt's time limit and server-side deadline.
// Kept free of Nest/Prisma so the arithmetic can be unit-tested directly and
// every start/submit path (self-serve, booked session, exam link) shares one
// definition instead of repeating `minutes * 60 + grace` inline.

// Buffer added on top of the stored time limit to absorb network/render latency
// around the moment a client submits — NOT extra thinking time. The deadline is
// derived from `started_at` (server-set, immutable), so it cannot be extended by
// tampering with the client-side countdown.
export const EXAM_GRACE_SECONDS = 60;

// Upper bound for an approved accommodation on a single booking. Generous
// enough for double time on a two-hour exam; anything beyond that is almost
// certainly a typo (e.g. seconds entered as minutes).
export const MAX_EXTRA_TIME_MINUTES = 240;

// Coerces whatever is stored on a booking into a safe whole number of
// minutes in [0, MAX_EXTRA_TIME_MINUTES]. Missing/garbage values become 0, so
// a booking created before the column existed behaves exactly as before.
export function normalizeExtraTimeMinutes(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_EXTRA_TIME_MINUTES, Math.floor(n));
}

// The attempt's full allowed time, in seconds: the session/certification
// duration plus any per-candidate extra time. This is the value stored in
// ExamAttempt.time_limit_seconds, which every deadline check reads.
export function attemptTimeLimitSeconds(baseSeconds: number, extraTimeMinutes: unknown = 0): number {
  return baseSeconds + normalizeExtraTimeMinutes(extraTimeMinutes) * 60;
}

// Latest moment (epoch ms) a submission still counts as on time. `null`
// limit means an untimed attempt.
export function attemptDeadlineMs(
  startedAt: Date,
  limitSeconds: number | null | undefined,
  graceSeconds: number = EXAM_GRACE_SECONDS,
): number {
  if (limitSeconds == null) return Infinity;
  return startedAt.getTime() + (limitSeconds + graceSeconds) * 1000;
}

export function isPastDeadline(
  startedAt: Date,
  limitSeconds: number | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  return nowMs > attemptDeadlineMs(startedAt, limitSeconds);
}

// Seconds the candidate has left on the visible countdown (no grace), never
// negative. `null` for an untimed attempt. Computed server-side so a reload
// resumes the countdown where it really is, rather than restarting it at the
// full limit or trusting the candidate's clock.
export function remainingSeconds(
  startedAt: Date,
  limitSeconds: number | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (limitSeconds == null) return null;
  const elapsed = Math.floor((nowMs - startedAt.getTime()) / 1000);
  return Math.max(0, limitSeconds - elapsed);
}

// Booked-session exam links expire at the end of the session window. A
// candidate with extra time must be able to reopen their link for the whole
// of their own window, so the extension moves the link's expiry too.
export function sessionLinkExpiryMs(
  scheduledAt: Date | string,
  durationMinutes: number,
  extraTimeMinutes: unknown,
  graceMinutes: number,
): number {
  const totalMinutes = durationMinutes + normalizeExtraTimeMinutes(extraTimeMinutes) + graceMinutes;
  return new Date(scheduledAt).getTime() + totalMinutes * 60 * 1000;
}
