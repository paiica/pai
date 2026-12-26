"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle, Clock, Flag, Loader2 } from "lucide-react";
import { cn, fmtSpokenDuration, fmtTimer, FOCUS_RING } from "./question-types";

// ── Timer ────────────────────────────────────────────────────────────────────
// role="timer" is not live by default, so screen readers read it only when
// the candidate moves to it — the spoken label is in words, not "41:59".
// The periodic announcements live in a separate polite live region (see
// useTimeAnnouncer), so the countdown never chatters every second.

export function ExamTimer({
  timeLeft, label = "Time remaining", urgent, size = "md",
}: { timeLeft: number; label?: string; urgent: boolean; size?: "sm" | "md" }) {
  return (
    <div
      role="timer"
      aria-label={`${label}: ${fmtSpokenDuration(timeLeft)}`}
      className={cn(
        "flex items-center gap-1.5 rounded-lg font-mono font-bold",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1 text-sm",
        urgent ? "bg-red-900 text-red-200 animate-pulse motion-reduce:animate-none" : "bg-slate-800 text-white",
      )}
    >
      <Clock size={size === "sm" ? 11 : 13} aria-hidden="true" className={urgent ? "text-red-300" : "text-slate-400"} />
      <span aria-hidden="true">{fmtTimer(timeLeft)}</span>
    </div>
  );
}

export function LiveAnnouncer({ message }: { message: string }) {
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}

// ── Question navigator ───────────────────────────────────────────────────────
// State is shown by icon as well as colour: a check for answered, a flag
// for flagged. The accessible name spells out the same state in words.

export function questionStateLabel(base: string, answered: boolean, flagged: boolean) {
  return `${base}, ${answered ? "answered" : "not answered"}${flagged ? ", flagged for review" : ""}`;
}

export function QuestionNavButton({
  number, answered, flagged, current, onClick, labelPrefix = "Question",
}: {
  number: number; answered: boolean; flagged: boolean; current: boolean;
  onClick: () => void; labelPrefix?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={questionStateLabel(`${labelPrefix} ${number}`, answered, flagged)}
      aria-current={current ? "step" : undefined}
      className={cn(
        "relative w-full aspect-square rounded text-[11px] font-bold transition-colors",
        FOCUS_RING,
        current ? "bg-navy-600 text-white ring-1 ring-white/70" :
        answered ? "bg-emerald-900 text-emerald-200 hover:bg-emerald-800" :
        "bg-slate-800 text-slate-300 hover:bg-slate-700",
        flagged && !current && "border border-amber-400",
      )}
    >
      <span aria-hidden="true">{number}</span>
      {answered && (
        <Check size={9} strokeWidth={3} aria-hidden="true" className="absolute bottom-0.5 right-0.5" />
      )}
      {flagged && (
        <Flag size={9} strokeWidth={2.5} aria-hidden="true" className="absolute top-0.5 right-0.5 text-amber-300 fill-amber-300" />
      )}
    </button>
  );
}

export function NavigatorLegend() {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400" aria-label="Navigator key">
      <li className="flex items-center gap-1"><Check size={10} strokeWidth={3} aria-hidden="true" className="text-emerald-300" /> Answered</li>
      <li className="flex items-center gap-1"><Flag size={10} aria-hidden="true" className="text-amber-300 fill-amber-300" /> Flagged</li>
      <li className="flex items-center gap-1"><span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-800 border border-slate-600" /> Not answered</li>
    </ul>
  );
}

// ── Flag toggle ──────────────────────────────────────────────────────────────

export function FlagButton({ flagged, onToggle }: { flagged: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={flagged}
      className={cn(
        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors shrink-0",
        FOCUS_RING,
        flagged
          ? "border-amber-400 bg-amber-950 text-amber-200"
          : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white",
      )}
    >
      <Flag size={12} aria-hidden="true" className={flagged ? "fill-amber-300 text-amber-300" : ""} />
      {flagged ? "Flagged for review" : "Flag for review"}
    </button>
  );
}

// ── Review before submit ─────────────────────────────────────────────────────

export interface ReviewItem {
  key: string;
  label: string;      // e.g. "Question 4" or "Ethics — Question 2"
  answered: boolean;
  flagged: boolean;
  onJump: () => void;
}

function JumpList({ title, icon, items, onJump }: {
  title: string; icon: ReactNode; items: ReviewItem[]; onJump: (item: ReviewItem) => void;
}) {
  const headingId = `review-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="flex items-center gap-1.5 text-sm font-semibold text-white mb-2">
        {icon} {title} ({items.length})
      </h3>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              onClick={() => onJump(item)}
              className={cn("px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium", FOCUS_RING)}
            >
              Go to {item.label}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ReviewDialog({
  open, items, submitting, onClose, onConfirm,
}: {
  open: boolean;
  items: ReviewItem[];
  submitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    headingRef.current?.focus();
    return () => { openerRef.current?.focus?.(); };
  }, [open]);

  if (!open) return null;

  const unanswered = items.filter((i) => !i.answered);
  const flagged = items.filter((i) => i.flagged);
  const answeredCount = items.length - unanswered.length;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    if (e.key !== "Tab" || !dialogRef.current) return;
    // Keep keyboard focus inside the dialog while it is open.
    const focusables = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex='-1']"),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function jump(item: ReviewItem) {
    // Don't hand focus back to the Submit button — the jump target takes it.
    openerRef.current = null;
    item.onJump();
  }

  return (
    <div className="fixed inset-0 z-[55] bg-slate-950/80 flex items-center justify-center p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-dialog-title"
        aria-describedby="review-dialog-summary"
        onKeyDown={onKeyDown}
        className="w-full max-w-lg max-h-[85vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-xl p-6 space-y-5"
      >
        <div>
          <h2 id="review-dialog-title" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-white focus:outline-none">
            Review before you submit
          </h2>
          <p id="review-dialog-summary" className="text-sm text-slate-300 mt-1">
            You have answered {answeredCount} of {items.length} question{items.length === 1 ? "" : "s"}.
            {unanswered.length === 0 && flagged.length === 0 && " Every question is answered and none are flagged."}
          </p>
        </div>

        {unanswered.length > 0 && (
          <JumpList
            title="Not answered"
            icon={<AlertTriangle size={14} aria-hidden="true" className="text-red-300" />}
            items={unanswered}
            onJump={jump}
          />
        )}
        {flagged.length > 0 && (
          <JumpList
            title="Flagged for review"
            icon={<Flag size={14} aria-hidden="true" className="text-amber-300 fill-amber-300" />}
            items={flagged}
            onJump={jump}
          />
        )}

        <p className="text-xs text-slate-400">You can&apos;t change your answers after you submit.</p>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className={cn("px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium", FOCUS_RING)}
          >
            Back to exam
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            className={cn("flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-sm font-bold", FOCUS_RING)}
          >
            {submitting ? <Loader2 size={14} aria-hidden="true" className="animate-spin" /> : <CheckCircle size={14} aria-hidden="true" />}
            {submitting ? "Submitting…" : "Submit exam"}
          </button>
        </div>
      </div>
    </div>
  );
}
