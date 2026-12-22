"use client";

import { useEffect, useRef, useState } from "react";

// Client-side pacing only — the overall exam deadline is what's actually
// enforced server-side at submit time (see ExamsService.submitStructuredExam).
// A section timer hitting zero just auto-advances the student and logs a
// violation; it never blocks final submission.
export function useSectionTimer(
  sectionId: string | null,
  timeLimitMinutes: number | null,
  onExpire: () => void,
  submitted: boolean,
) {
  const [sectionTimeLeft, setSectionTimeLeft] = useState<number | null>(
    timeLimitMinutes ? timeLimitMinutes * 60 : null,
  );
  const activeSectionRef = useRef(sectionId);
  const onExpireRef = useRef(onExpire);
  useEffect(() => { onExpireRef.current = onExpire; }, [onExpire]);

  useEffect(() => {
    if (sectionId !== activeSectionRef.current) {
      activeSectionRef.current = sectionId;
      setSectionTimeLeft(timeLimitMinutes ? timeLimitMinutes * 60 : null);
    }
  }, [sectionId, timeLimitMinutes]);

  useEffect(() => {
    if (submitted || sectionTimeLeft === null || sectionTimeLeft <= 0) return;
    const id = setInterval(() => setSectionTimeLeft((t) => (t !== null ? Math.max(0, t - 1) : null)), 1000);
    return () => clearInterval(id);
  }, [submitted, sectionTimeLeft]);

  useEffect(() => {
    if (sectionTimeLeft === 0) onExpireRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionTimeLeft]);

  return { sectionTimeLeft };
}
