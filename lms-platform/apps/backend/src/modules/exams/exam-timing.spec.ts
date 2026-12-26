import {
  EXAM_GRACE_SECONDS,
  MAX_EXTRA_TIME_MINUTES,
  attemptDeadlineMs,
  attemptTimeLimitSeconds,
  isPastDeadline,
  normalizeExtraTimeMinutes,
  remainingSeconds,
  sessionLinkExpiryMs,
} from "./exam-timing";

describe("exam timing with extra-time accommodations", () => {
  const startedAt = new Date("2026-12-25T10:00:00.000Z");
  const minutes = (m: number) => m * 60 * 1000;

  describe("normalizeExtraTimeMinutes", () => {
    it("treats missing, negative and non-numeric values as no extra time", () => {
      expect(normalizeExtraTimeMinutes(undefined)).toBe(0);
      expect(normalizeExtraTimeMinutes(null)).toBe(0);
      expect(normalizeExtraTimeMinutes(-15)).toBe(0);
      expect(normalizeExtraTimeMinutes("abc")).toBe(0);
    });

    it("keeps whole minutes and caps at the maximum", () => {
      expect(normalizeExtraTimeMinutes(30)).toBe(30);
      expect(normalizeExtraTimeMinutes(12.9)).toBe(12);
      expect(normalizeExtraTimeMinutes(MAX_EXTRA_TIME_MINUTES + 100)).toBe(MAX_EXTRA_TIME_MINUTES);
    });
  });

  it("adds extra time to the session duration when computing the attempt's limit", () => {
    expect(attemptTimeLimitSeconds(90 * 60)).toBe(90 * 60);
    expect(attemptTimeLimitSeconds(90 * 60, 0)).toBe(90 * 60);
    expect(attemptTimeLimitSeconds(90 * 60, 30)).toBe(120 * 60);
  });

  it("puts the deadline at start + limit (extra time included) + grace", () => {
    const limit = attemptTimeLimitSeconds(90 * 60, 30);
    expect(attemptDeadlineMs(startedAt, limit)).toBe(
      startedAt.getTime() + minutes(120) + EXAM_GRACE_SECONDS * 1000,
    );
    expect(attemptDeadlineMs(startedAt, null)).toBe(Infinity);
  });

  it("accepts a submit after the base duration when the candidate has extra time", () => {
    const at100Minutes = startedAt.getTime() + minutes(100);
    // Without extra time a 90-minute exam is late at minute 100…
    expect(isPastDeadline(startedAt, attemptTimeLimitSeconds(90 * 60, 0), at100Minutes)).toBe(true);
    // …with 30 minutes extra time it is still on time.
    expect(isPastDeadline(startedAt, attemptTimeLimitSeconds(90 * 60, 30), at100Minutes)).toBe(false);
  });

  it("still rejects a submit after the extended deadline plus grace", () => {
    const limit = attemptTimeLimitSeconds(90 * 60, 30);
    const justInsideGrace = startedAt.getTime() + minutes(120) + (EXAM_GRACE_SECONDS - 1) * 1000;
    const justPastGrace = startedAt.getTime() + minutes(120) + (EXAM_GRACE_SECONDS + 1) * 1000;
    expect(isPastDeadline(startedAt, limit, justInsideGrace)).toBe(false);
    expect(isPastDeadline(startedAt, limit, justPastGrace)).toBe(true);
  });

  it("reports remaining countdown time from the server clock, never below zero", () => {
    const limit = attemptTimeLimitSeconds(60 * 60, 15);
    expect(remainingSeconds(startedAt, limit, startedAt.getTime() + minutes(10))).toBe(65 * 60);
    expect(remainingSeconds(startedAt, limit, startedAt.getTime() + minutes(200))).toBe(0);
    expect(remainingSeconds(startedAt, null)).toBeNull();
  });

  it("extends a booked session's exam-link expiry by the candidate's extra time", () => {
    const scheduled = "2026-12-25T10:00:00.000Z";
    const base = sessionLinkExpiryMs(scheduled, 90, 0, 30);
    expect(sessionLinkExpiryMs(scheduled, 90, 45, 30) - base).toBe(minutes(45));
  });
});
