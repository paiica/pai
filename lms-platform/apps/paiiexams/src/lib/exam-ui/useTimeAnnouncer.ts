"use client";

import { useEffect, useRef, useState } from "react";

// Moments (in seconds left) worth interrupting a screen reader user for.
// Announcing every second would drown out the questions themselves.
const THRESHOLDS: { at: number; text: string }[] = [
  { at: 600, text: "10 minutes remaining." },
  { at: 300, text: "5 minutes remaining." },
  { at: 60, text: "1 minute remaining." },
];

// Returns the latest announcement for a visually hidden aria-live="polite"
// region. Only fires when the countdown *crosses* a threshold, so reopening
// the exam with 4 minutes left doesn't announce "10 minutes remaining".
export function useTimeAnnouncer(timeLeft: number, active: boolean) {
  const [message, setMessage] = useState("");
  const prevRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) { prevRef.current = null; return; }
    const prev = prevRef.current;
    prevRef.current = timeLeft;
    if (prev === null || timeLeft >= prev) return;

    if (timeLeft === 0 && prev > 0) {
      setMessage("Time is up. Your exam is being submitted.");
      return;
    }
    // Lowest threshold crossed wins if the clock jumped past several at once.
    const crossed = THRESHOLDS.filter((t) => prev > t.at && timeLeft <= t.at);
    if (crossed.length) setMessage(crossed[crossed.length - 1].text);
  }, [timeLeft, active]);

  return message;
}
