"use client";

import { useCallback, useEffect, useState } from "react";

// "Flag for review" marks are the candidate's own notes to self: they never
// affect grading, so they live only in this browser (localStorage, keyed by
// attempt) — a reload keeps them, nothing is sent to the server.
function storageKey(attemptId: string) {
  return `paiiexams:flags:${attemptId}`;
}

function read(attemptId: string): string[] {
  if (typeof window === "undefined" || !attemptId) return [];
  try {
    const raw = window.localStorage.getItem(storageKey(attemptId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function useQuestionFlags(attemptId: string) {
  const [flags, setFlags] = useState<Set<string>>(() => new Set());

  useEffect(() => { setFlags(new Set(read(attemptId))); }, [attemptId]);

  const persist = useCallback((next: Set<string>) => {
    try {
      window.localStorage.setItem(storageKey(attemptId), JSON.stringify([...next]));
    } catch { /* storage full/blocked — flags still work for this page view */ }
  }, [attemptId]);

  const toggleFlag = useCallback((questionId: string) => {
    setFlags((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId); else next.add(questionId);
      persist(next);
      return next;
    });
  }, [persist]);

  const clearFlags = useCallback(() => {
    setFlags(new Set());
    try { window.localStorage.removeItem(storageKey(attemptId)); } catch { /* ignore */ }
  }, [attemptId]);

  return { flags, toggleFlag, clearFlags };
}
