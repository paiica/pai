"use client";

import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Clock, Loader2, Timer } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// Wraps a quiz with a time limit (lesson.time_limit_minutes). Shared by
// both players. Untimed quizzes render as before.
//
// The server owns the clock (backend common/utils/quiz-timer.ts): Start
// records the attempt's start time there, and reloading the page picks the
// same attempt back up with the time it has left. The countdown uses the
// server's "seconds left", not the device clock. At zero it calls onTimeUp,
// which submits whatever has been answered. Answers arriving after the
// limit (plus a minute of grace) aren't counted by the server.

type TimerView = {
  time_limit_minutes: number;
  started_at: string | null;
  deadline: string | null;
  remaining_seconds: number | null;
};

function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export default function TimedQuizGate({
  timeLimitMinutes, timerUrl, token, attemptsLeft, onTimeUp, children,
}: {
  timeLimitMinutes?: number | null;
  /** GET = the running attempt's clock, POST = start it. */
  timerUrl: string;
  token?: string;
  /** Shown on the start card, when the quiz limits attempts. */
  attemptsLeft?: number | null;
  /** Submit what has been answered so far. */
  onTimeUp: () => void;
  children: React.ReactNode;
}) {
  const timed = !!timeLimitMinutes && timeLimitMinutes > 0;
  const [phase, setPhase] = useState<"loading" | "ready" | "running">(timed ? "loading" : "running");
  const [starting, setStarting] = useState(false);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const firedRef = useRef(false);
  const onTimeUpRef = useRef(onTimeUp);
  onTimeUpRef.current = onTimeUp;

  function run(view: TimerView | null) {
    if (!view || view.remaining_seconds === null) { setPhase("ready"); return; }
    // Seconds left by the server's clock, counted down on this device.
    setEndsAt(Date.now() + view.remaining_seconds * 1000);
    setNow(Date.now());
    setPhase("running");
  }

  useEffect(() => {
    if (!timed || !token) return;
    let cancelled = false;
    api.get<any>(timerUrl, token)
      .then((r: any) => { if (!cancelled) run((r?.data ?? r) as TimerView | null); })
      .catch(() => { if (!cancelled) setPhase("ready"); });
    return () => { cancelled = true; };
  }, [timed, timerUrl, token]);

  useEffect(() => {
    if (phase !== "running" || endsAt === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [phase, endsAt]);

  const remaining = endsAt === null ? null : (endsAt - now) / 1000;

  useEffect(() => {
    if (remaining === null || remaining > 0 || firedRef.current) return;
    firedRef.current = true;
    toast("Time is up. Submitting your answers.", { icon: "⏱️" });
    onTimeUpRef.current();
  }, [remaining]);

  async function start() {
    if (!token || starting) return;
    setStarting(true);
    try {
      const r: any = await api.post<any>(timerUrl, {}, token);
      run((r?.data ?? r) as TimerView);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not start the quiz");
    } finally {
      setStarting(false);
    }
  }

  if (!timed) return <>{children}</>;

  if (phase === "loading") {
    return (
      <div className="p-8 flex items-center justify-center text-slate-400">
        <Loader2 size={18} className="animate-spin" />
      </div>
    );
  }

  if (phase === "ready") {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-navy-50 text-navy-700 flex items-center justify-center mx-auto">
          <Timer size={22} />
        </div>
        <div>
          <p className="font-bold text-navy-900">This quiz is timed: {timeLimitMinutes} minute{timeLimitMinutes === 1 ? "" : "s"}</p>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            The timer starts when you press Start and keeps running if you leave or reload the page.
            When it reaches zero, your answers are submitted automatically.
          </p>
          {attemptsLeft !== null && attemptsLeft !== undefined && (
            <p className="text-xs text-slate-400 mt-2">
              {attemptsLeft} attempt{attemptsLeft === 1 ? "" : "s"} left
            </p>
          )}
        </div>
        <button
          onClick={start}
          disabled={starting}
          className="btn-primary inline-flex items-center gap-2 disabled:opacity-60"
        >
          {starting ? <Loader2 size={14} className="animate-spin" /> : <Clock size={14} />} Start quiz
        </button>
      </div>
    );
  }

  const low = remaining !== null && remaining <= 60;
  return (
    <div className="space-y-4">
      <div
        role="timer"
        aria-live={low ? "assertive" : "off"}
        className={cn(
          "sticky top-2 z-10 flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-sm font-semibold shadow-sm",
          low ? "bg-red-50 border-red-200 text-red-700" : "bg-white border-slate-200 text-navy-900",
        )}
      >
        <span className="flex items-center gap-2"><Clock size={14} /> Time left</span>
        <span className="tabular-nums text-base">{remaining === null ? "" : formatClock(remaining)}</span>
      </div>
      {children}
    </div>
  );
}
