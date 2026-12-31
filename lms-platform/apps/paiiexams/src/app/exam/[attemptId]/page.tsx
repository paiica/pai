"use client";

import {
  useEffect, useRef, useState, useCallback, Suspense,
} from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  Shield, Mic, MicOff, Maximize,
  ChevronLeft, ChevronRight, Clock, CheckCircle, Loader2,
  XCircle, Flag, ListChecks, ShieldAlert, AlertTriangle, PauseCircle, Ban, Eye,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn, FOCUS_RING, isAnswered } from "@/lib/exam-ui/question-types";
import {
  ExamTimer, FlagButton, LiveAnnouncer, NavigatorLegend, QuestionNavButton,
  ReviewDialog, type ReviewItem,
} from "@/lib/exam-ui/ExamA11y";
import { useTimeAnnouncer } from "@/lib/exam-ui/useTimeAnnouncer";
import { useQuestionFlags } from "@/lib/exam-ui/useQuestionFlags";
import { ProctorCamera } from "@/lib/exam-ui/ProctorCamera";
import { useNoiseDetector } from "@/lib/exam-ui/useNoiseDetector";
import { useLiveProctoring } from "@/lib/exam-ui/useLiveProctoring";
import { ViolationBanner } from "@/lib/exam-ui/ViolationBanner";
import { StructuredExamRoom } from "./StructuredExamRoom";

// ── Exam Room ─────────────────────────────────────────────────────────────────

function ExamRoomContent() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { accessToken, user, setSession } = useAuthStore();

  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [isStructured, setIsStructured] = useState(false);
  const [sections, setSections] = useState<any[]>([]);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  // Where the student was navigated to last — restored on reload so a
  // crash/disconnect doesn't send them back to the very first question
  // despite their answers themselves already being safely restored below.
  const [structuredPosition, setStructuredPosition] = useState({ sectionIdx: 0, questionIdx: 0 });
  const [timeLeft, setTimeLeft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [violation, setViolation] = useState<string | null>(null);
  const [violations, setViolations] = useState<{ type: string; ts: number }[]>([]);
  const [timeUpNotice, setTimeUpNotice] = useState(false);
  // Review-before-submit screen (unanswered + flagged questions, then confirm).
  const [reviewOpen, setReviewOpen] = useState(false);
  // Bumped when the candidate jumps to a question from the review screen, so
  // focus lands on that question's text instead of being lost.
  const [focusRequest, setFocusRequest] = useState(0);
  const questionHeadingRef = useRef<HTMLHeadingElement>(null);
  const { flags, toggleFlag, clearFlags } = useQuestionFlags(attemptId);
  const isFullscreen = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Live proctoring: the camera stream the proctor watches, and whether the
  // proctor has paused the exam (the countdown stands still meanwhile).
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const livePausedRef = useRef(false);

  // ── Auth: exchange SSO token if present in URL ──────────────────────────────

  const exchangeToken = params.get("token");

  useEffect(() => {
    if (!exchangeToken) return;
    api.post<any>("/auth/exchange-exam-token", { exam_token: exchangeToken })
      .then((res) => {
        const data = res?.data ?? res;
        setSession(data.access_token, data.user);
      })
      .catch(() => router.replace("/?error=auth"));
  }, []);

  // ── Load attempt ────────────────────────────────────────────────────────────

  useEffect(() => {
    const token = accessToken;
    if (!token || !attemptId) return;
    api.get<any>(`/exams/attempts/${attemptId}`, token)
      .then((res) => {
        const data = res?.data ?? res;
        setAttempt(data);
        if (data.is_structured) {
          setIsStructured(true);
          setSections(data.sections ?? []);
        } else {
          const qs: any[] = (data.answers as any)?.questions ?? [];
          setQuestions(qs);
        }
        // Resume the countdown where it really is (server-computed) rather
        // than restarting it at the full limit after a reload.
        setTimeLeft(data.remaining_seconds ?? data.time_limit_seconds ?? 3600);
        // Restore any answers autosaved before a crash/disconnect on a
        // previous visit to this same in-progress attempt.
        if (data.in_progress_answers && typeof data.in_progress_answers === "object") {
          setAnswers(data.in_progress_answers);
          const pos = data.in_progress_answers.__position;
          if (pos && typeof pos === "object") {
            if (data.is_structured) {
              setStructuredPosition({ sectionIdx: pos.sectionIdx ?? 0, questionIdx: pos.questionIdx ?? 0 });
            } else if (typeof pos.currentIdx === "number") {
              setCurrentIdx(pos.currentIdx);
            }
          }
        }
        if (data.status !== "in_progress" && data.terminated_at) {
          setSubmitted(true);
          setResult({ terminated: true, reason: data.termination_reason ?? null });
        } else if (data.status !== "in_progress") {
          setSubmitted(true);
          setResult({
            passed: data.passed,
            score: data.score_percentage,
            correct_answers: data.correct_answers,
            total_questions: data.total_questions,
            pending_grading: data.status === "pending_grading",
          });
        } else {
          setReady(true);
        }
      })
      .catch(() => router.replace("/"));
  }, [accessToken, attemptId]);

  // Keep a `__position` marker riding along inside the same `answers` object
  // that's already autosaved below — so reopening this exam after a reload
  // lands back where the student actually was, not question 1.
  useEffect(() => {
    if (!ready || submitted) return;
    setAnswers((a) => ({ ...a, __position: isStructured ? structuredPosition : { currentIdx } }));
  }, [ready, submitted, isStructured, currentIdx, structuredPosition]);

  // ── Timer ────────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!ready || submitted) return;
    timerRef.current = setInterval(() => {
      setTimeLeft((t) => {
        if (livePausedRef.current) return t;
        if (t <= 1) {
          clearInterval(timerRef.current!);
          // A brief, non-dismissible notice before the attempt actually
          // submits — the manual last-question submit already confirms via
          // a dialog, but running out of time previously fired with zero
          // warning at all. The real deadline enforcement is still the
          // server's, not this timeout — delaying the request by two
          // seconds doesn't grant any extra time toward the score.
          setTimeUpNotice(true);
          setReviewOpen(false);
          setTimeout(() => handleSubmit(), 2000);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current!);
  }, [ready, submitted]);

  // Screen readers hear the time at 10, 5 and 1 minutes left and at zero —
  // not every second (see useTimeAnnouncer).
  const timeAnnouncement = useTimeAnnouncer(timeLeft, ready && !submitted);

  // Flat exams: after jumping from the review screen, put focus on the
  // question text. (StructuredExamRoom handles its own heading.)
  const handledFocusRef = useRef(0);
  useEffect(() => {
    // Only for a new jump request — ordinary Next/Previous keeps focus put.
    if (isStructured || focusRequest === handledFocusRef.current) return;
    handledFocusRef.current = focusRequest;
    questionHeadingRef.current?.focus();
  }, [focusRequest, currentIdx, isStructured]);

  // ── Autosave ──────────────────────────────────────────────────────────────────
  // Debounced save of in-progress answers so a crash/disconnect before final
  // submit doesn't lose the student's picks — restored on reload above.
  // Fire-and-forget, same as the proctoring calls below; a failed autosave
  // shouldn't interrupt the exam.

  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!ready || submitted) return;
    if (Object.keys(answers).length === 0) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      const token = accessToken;
      if (!token || !attemptId) return;
      api.patch(`/exams/attempts/${attemptId}/autosave`, { answers }, token).catch(() => {});
    }, 1500);
    return () => { if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current); };
  }, [answers, ready, submitted, accessToken, attemptId]);

  // Flush immediately when the tab is hidden — the debounce above might not
  // have fired yet if the student switches away right after answering.
  useEffect(() => {
    if (!ready || submitted) return;
    function onVisibility() {
      if (document.hidden) {
        const token = accessToken;
        if (!token || !attemptId || Object.keys(answers).length === 0) return;
        api.patch(`/exams/attempts/${attemptId}/autosave`, { answers }, token).catch(() => {});
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [answers, ready, submitted, accessToken, attemptId]);

  // ── Fullscreen ────────────────────────────────────────────────────────────────

  function enterFullscreen() {
    document.documentElement.requestFullscreen().catch(() => {});
  }

  useEffect(() => {
    enterFullscreen();
    function onFsChange() {
      isFullscreen.current = !!document.fullscreenElement;
      if (!document.fullscreenElement && ready && !submitted) {
        logViolation("fullscreen_exit", "critical", { msg: "Exited fullscreen" });
        setViolation("You exited fullscreen! Return immediately or your exam may be flagged.");
        setTimeout(enterFullscreen, 2000);
      }
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [ready, submitted]);

  // ── Tab / focus detection ─────────────────────────────────────────────────────

  useEffect(() => {
    if (!ready || submitted) return;
    function onBlur() {
      logViolation("focus_lost", "warning", { msg: "Window lost focus" });
      setViolation("Tab switching detected! Stay on this page during the exam.");
    }
    function onVisibility() {
      if (document.hidden) {
        logViolation("tab_switch", "critical", { msg: "Tab hidden" });
        setViolation("You switched tabs! This violation has been recorded.");
      }
    }
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ready, submitted]);

  // ── Copy/paste/right-click ────────────────────────────────────────────────────

  useEffect(() => {
    if (!ready || submitted) return;
    function block(e: Event) { e.preventDefault(); }
    document.addEventListener("copy", block);
    document.addEventListener("cut", block);
    document.addEventListener("paste", block);
    document.addEventListener("contextmenu", block);
    function blockKeys(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && ["c", "v", "x", "a", "p"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        logViolation("copy_paste", "warning", { key: e.key });
      }
    }
    document.addEventListener("keydown", blockKeys);
    return () => {
      document.removeEventListener("copy", block);
      document.removeEventListener("cut", block);
      document.removeEventListener("paste", block);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("keydown", blockKeys);
    };
  }, [ready, submitted]);

  // ── Proctoring helpers ────────────────────────────────────────────────────────

  function logViolation(type: string, severity: string, detail?: any) {
    const token = accessToken;
    if (!token || !attemptId) return;
    setViolations((v) => [...v, { type, ts: Date.now() }]);
    api.post(`/exams/attempts/${attemptId}/proctor-events`, { event_type: type, severity, detail }, token)
      .catch(() => {});
  }

  function handleSnapshot(url: string, faceDetected: boolean) {
    const token = accessToken;
    if (!token || !attemptId) return;
    api.post(`/exams/attempts/${attemptId}/snapshots`, { snapshot_url: url, face_detected: faceDetected }, token)
      .catch(() => {});
    if (!faceDetected) {
      logViolation("face_missing", "critical", { snapshot_url: url });
      setViolation("Face not detected! Please ensure you are visible on camera.");
    }
  }

  const handleNoFace = useCallback(() => {
    setViolation("Face not detected in your webcam — please reposition.");
    logViolation("face_missing", "warning", {});
  }, [attemptId, accessToken]);

  const handleNoise = useCallback(() => {
    setViolation("Background noise detected. Please ensure a quiet environment.");
    logViolation("noise_detected", "warning", {});
  }, [attemptId, accessToken]);

  const { micActive, level: audioLevel } = useNoiseDetector(handleNoise);

  // ── Live proctoring ─────────────────────────────────────────────────────────

  const live = useLiveProctoring({ attemptId, token: accessToken, active: ready && !submitted, camera: cameraStream });
  livePausedRef.current = live.paused;

  // Back from a pause: pick the countdown up from the server's value (the
  // paused time was given back).
  useEffect(() => {
    if (live.resumeRemaining) setTimeLeft(live.resumeRemaining.seconds);
  }, [live.resumeRemaining]);

  // Ended by the proctor: stop the exam here too.
  useEffect(() => {
    if (!live.terminated || submitted) return;
    clearInterval(timerRef.current!);
    setReviewOpen(false);
    setResult({ terminated: true, reason: live.terminated.reason });
    setSubmitted(true);
    clearFlags();
    document.exitFullscreen().catch(() => {});
  }, [live.terminated, submitted]);

  // ── Submit ────────────────────────────────────────────────────────────────────

  async function handleSubmit() {
    if (submitting || submitted) return;
    if (livePausedRef.current) {
      setViolation("Your exam is paused by the proctor. You can submit once they resume it.");
      return;
    }
    setSubmitting(true);
    try {
      const token = accessToken;
      const res = await api.post<any>(
        `/exams/attempts/${attemptId}/submit`,
        { answers },
        token ?? undefined,
      );
      const data = res?.data ?? res;
      setResult(data);
      setSubmitted(true);
      setReviewOpen(false);
      clearFlags();
      clearInterval(timerRef.current!);
      document.exitFullscreen().catch(() => {});
    } catch (e: any) {
      alert(e?.message ?? "Submit failed — please try again");
    } finally {
      setSubmitting(false);
    }
  }

  // ── Results screen ────────────────────────────────────────────────────────────

  if (submitted && result?.terminated) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-red-900 border-2 border-red-500">
            <Ban size={44} className="text-red-400" />
          </div>
          <div>
            <h1 className="text-3xl font-black text-red-400">Exam ended by the proctor</h1>
            {result.reason && (
              <p className="text-slate-300 mt-3">Reason: <span className="text-white">{result.reason}</span></p>
            )}
            <p className="text-slate-400 text-sm mt-3">
              This attempt has been recorded as not passed. Contact the exam team if you believe this was a mistake.
            </p>
          </div>
          <button
            onClick={() => {
              if (window.opener) {
                window.close();
              } else {
                window.location.href = (process.env.NEXT_PUBLIC_PORTAL_URL || "https://learn.paii.ca") + "/dashboard";
              }
            }}
            className="px-6 py-3 bg-navy-700 hover:bg-navy-600 text-white rounded-xl font-semibold transition-colors"
          >
            Close & Return to Portal
          </button>
        </div>
      </div>
    );
  }

  if (submitted && result?.pending_grading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-amber-900 border-2 border-amber-500">
            <Clock size={44} className="text-amber-400" />
          </div>
          <div>
            <h1 className="text-3xl font-black text-amber-400">Submitted</h1>
            <p className="text-slate-300 mt-2">
              Your exam includes answers that need a staff member to review before your result is final.
            </p>
            <p className="text-slate-400 text-sm mt-2">
              You&apos;ll receive an email with your final result once grading is complete.
            </p>
          </div>
          <button
            onClick={() => {
              if (window.opener) {
                window.close();
              } else {
                window.location.href = (process.env.NEXT_PUBLIC_PORTAL_URL || "https://learn.paii.ca") + "/dashboard";
              }
            }}
            className="px-6 py-3 bg-navy-700 hover:bg-navy-600 text-white rounded-xl font-semibold transition-colors"
          >
            Close & Return to Portal
          </button>
        </div>
      </div>
    );
  }

  if (submitted && result) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center space-y-6">
          <div className={cn("inline-flex items-center justify-center w-24 h-24 rounded-full", result.passed ? "bg-emerald-900 border-2 border-emerald-500" : "bg-red-900 border-2 border-red-500")}>
            {result.passed
              ? <CheckCircle size={44} className="text-emerald-400" />
              : <XCircle size={44} className="text-red-400" />}
          </div>
          <div>
            <h1 className={cn("text-4xl font-black", result.passed ? "text-emerald-400" : "text-red-400")}>
              {result.passed ? "Congratulations!" : "Not Passed"}
            </h1>
            <p className="text-slate-300 mt-2">
              Score: <span className="font-bold text-white text-xl">{result.score_percentage ?? result.score}%</span>
            </p>
            <p className="text-slate-400 text-sm mt-1">
              {result.correct_answers} / {result.total_questions} correct
            </p>
          </div>
          {result.passed && (
            <p className="text-emerald-300 text-sm">Your certificate will be issued automatically.</p>
          )}
          <button
            onClick={() => {
              if (window.opener) {
                window.close();
              } else {
                window.location.href = (process.env.NEXT_PUBLIC_PORTAL_URL || "https://learn.paii.ca") + "/dashboard";
              }
            }}
            className="px-6 py-3 bg-navy-700 hover:bg-navy-600 text-white rounded-xl font-semibold transition-colors"
          >
            Close & Return to Portal
          </button>
          {violations.length > 0 && (
            <p className="text-xs text-slate-500">{violations.length} proctoring event(s) recorded.</p>
          )}
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-navy-400" />
      </div>
    );
  }

  const q = questions[currentIdx];
  const totalQuestions = isStructured
    ? sections.reduce((sum: number, s: any) => sum + (s.questions?.length ?? 0), 0)
    : questions.length;
  const answered = Object.keys(answers).filter((k) => k !== "__position" && isAnswered(answers[k])).length;
  const pct = totalQuestions > 0 ? Math.round((answered / totalQuestions) * 100) : 0;
  const urgent = timeLeft < 300;
  const extraTimeMinutes: number = attempt?.extra_time_minutes ?? 0;

  function jumpFromReview(go: () => void) {
    go();
    setReviewOpen(false);
    setFocusRequest((n) => n + 1);
  }

  const reviewItems: ReviewItem[] = isStructured
    ? sections.flatMap((s: any, si: number) => (s.questions ?? []).map((sq: any, qi: number) => ({
        key: sq.id,
        label: `${s.title}, question ${qi + 1}`,
        answered: isAnswered(answers[sq.id]),
        flagged: flags.has(sq.id),
        onJump: () => jumpFromReview(() => setStructuredPosition({ sectionIdx: si, questionIdx: qi })),
      })))
    : questions.map((fq: any, i: number) => ({
        key: fq.id,
        label: `Question ${i + 1}`,
        answered: isAnswered(answers[fq.id]),
        flagged: flags.has(fq.id),
        onJump: () => jumpFromReview(() => setCurrentIdx(i)),
      }));

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col select-none">
      {/* Violation banner */}
      {violation && <ViolationBanner message={violation} onDismiss={() => setViolation(null)} />}

      {/* Time's up — brief, non-dismissible notice before the attempt submits */}
      {timeUpNotice && (
        <div className="fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center">
          <div className="flex items-center gap-3 px-6 py-4 bg-slate-900 border border-amber-500 rounded-2xl shadow-xl">
            <Clock size={18} className="text-amber-400 flex-shrink-0" />
            <p className="text-sm font-semibold text-white">Time&apos;s up — submitting now…</p>
          </div>
        </div>
      )}

      <LiveAnnouncer message={timeAnnouncement} />

      {/* Proctor paused the exam: nothing can be answered until they resume */}
      {live.paused && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="proctor-pause-title" className="fixed inset-0 z-[70] bg-slate-950/95 flex items-center justify-center p-6">
          <div className="max-w-md w-full text-center space-y-4 p-8 bg-slate-900 border border-amber-500 rounded-2xl shadow-xl">
            <PauseCircle size={44} className="text-amber-400 mx-auto" aria-hidden="true" />
            <h2 id="proctor-pause-title" className="text-xl font-bold text-white">Your exam is paused by the proctor</h2>
            {live.pauseMessage && <p className="text-slate-200">{live.pauseMessage}</p>}
            <p className="text-sm text-slate-400">Your timer is stopped and you won&apos;t lose this time. Stay in front of your camera; the exam continues when the proctor resumes it.</p>
          </div>
        </div>
      )}

      {/* A proctor's warning: stays until the candidate acknowledges it */}
      {!live.paused && live.warnings[0] && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="proctor-warning-title" className="fixed inset-0 z-[65] bg-slate-950/80 flex items-center justify-center p-6">
          <div className="max-w-md w-full space-y-4 p-6 bg-slate-900 border border-red-500 rounded-2xl shadow-xl">
            <div className="flex items-center gap-2">
              <AlertTriangle size={20} className="text-red-400 flex-shrink-0" aria-hidden="true" />
              <h2 id="proctor-warning-title" className="text-lg font-bold text-white">Message from your proctor</h2>
            </div>
            <p className="text-slate-100 whitespace-pre-wrap">{live.warnings[0].message}</p>
            <button
              type="button"
              autoFocus
              onClick={() => live.acknowledge(live.warnings[0].id)}
              className={cn(FOCUS_RING, "w-full px-4 py-2.5 rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-semibold transition-colors")}
            >
              I understand
            </button>
          </div>
        </div>
      )}

      <ReviewDialog
        open={reviewOpen && !timeUpNotice}
        items={reviewItems}
        submitting={submitting}
        onClose={() => setReviewOpen(false)}
        onConfirm={() => handleSubmit()}
      />

      {/* Top bar */}
      <header className="flex-shrink-0 flex items-center justify-between gap-3 px-6 py-3 bg-slate-900 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <Shield size={18} className="text-navy-400" />
          <span className="text-white font-black text-sm">paiiexams</span>
          <span className="text-slate-500 text-xs">·</span>
          <span className="text-slate-400 text-xs">{attempt?.enrollment?.certification?.acronym ?? "Exam"}</span>
        </div>
        <div className="flex items-center gap-4">
          {/* Tells the candidate when a proctor is watching live */}
          {live.watched && (
            <span className="flex items-center gap-1.5 text-[11px] text-red-300" title="A proctor is watching your camera live">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
              <Eye size={12} aria-hidden="true" /> Live proctor
            </span>
          )}
          {/* Audio level */}
          <div className="flex items-center gap-1.5">
            {micActive ? <Mic size={13} className="text-slate-400" /> : <MicOff size={13} className="text-red-400" />}
            <div className="flex gap-0.5 items-end h-3">
              {[0.05, 0.1, 0.15, 0.2].map((threshold, i) => (
                <div key={i} className={cn("w-1 rounded-sm", audioLevel > threshold ? "bg-emerald-500" : "bg-slate-700")}
                  style={{ height: `${40 + i * 15}%` }} />
              ))}
            </div>
          </div>
          {/* Timer — announced to screen readers by the live region above */}
          <div className="flex items-center gap-2">
            {extraTimeMinutes > 0 && (
              <span className="text-[11px] text-sky-200 text-right leading-tight">
                Includes {extraTimeMinutes} minute{extraTimeMinutes === 1 ? "" : "s"} extra time
              </span>
            )}
            <ExamTimer timeLeft={timeLeft} urgent={urgent} />
          </div>
          {/* Fullscreen */}
          <button
            type="button"
            onClick={enterFullscreen}
            aria-label="Return to full screen"
            className={cn("p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white", FOCUS_RING)}
          >
            <Maximize size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="flex flex-col lg:flex-row flex-1 overflow-y-auto lg:overflow-hidden">
        {/* Left sidebar — proctor panel. Stacks above the question on mobile
            instead of squeezing it into a narrow column, so nothing (camera,
            violations log, question navigator) has to be hidden to keep
            proctoring intact. */}
        <aside aria-label="Proctoring and progress" className="w-full lg:w-52 flex-shrink-0 flex flex-col bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-800 p-3 gap-3 max-h-[45vh] lg:max-h-none overflow-y-auto lg:overflow-visible">
          <ProctorCamera onSnapshot={handleSnapshot} onNoFace={handleNoFace} token={accessToken ?? ""} onStream={setCameraStream} />
          <p className="text-[10px] text-slate-500 leading-snug">
            A proctor may watch your camera and listen to your microphone live during this exam, and may message you, pause or end it.
          </p>

          {/* Progress */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>Progress</span>
              <span>{answered}/{totalQuestions}</span>
            </div>
            <div
              role="progressbar"
              aria-label="Questions answered"
              aria-valuemin={0}
              aria-valuemax={totalQuestions}
              aria-valuenow={answered}
              aria-valuetext={`${answered} of ${totalQuestions} answered${flags.size ? `, ${flags.size} flagged` : ""}`}
              className="h-1.5 bg-slate-700 rounded-full overflow-hidden"
            >
              <div className="h-full bg-navy-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
            </div>
            {flags.size > 0 && (
              <p className="flex items-center gap-1 text-[10px] text-amber-200">
                <Flag size={9} aria-hidden="true" className="fill-amber-300 text-amber-300" /> {flags.size} flagged for review
              </p>
            )}
          </div>

          {/* Violations log */}
          {violations.length > 0 && (
            <div className="mt-1">
              <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1 flex items-center gap-1">
                <ShieldAlert size={9} aria-hidden="true" /> {violations.length} proctoring event{violations.length > 1 ? "s" : ""}
              </p>
              <div className="space-y-0.5 max-h-24 overflow-y-auto">
                {violations.slice(-5).map((v, i) => (
                  <p key={i} className="text-[9px] text-red-400 truncate">{v.type}</p>
                ))}
              </div>
            </div>
          )}

          {/* Question navigator — structured exams get their own
              section-aware navigator inside StructuredExamRoom instead. */}
          {!isStructured && (
            <nav aria-label="Questions" className="lg:flex-1 max-h-40 lg:max-h-none overflow-y-auto p-0.5">
              <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-2" aria-hidden="true">Questions</p>
              <ul className="grid grid-cols-5 gap-1">
                {questions.map((nq, i) => (
                  <li key={nq.id ?? i}>
                    <QuestionNavButton
                      number={i + 1}
                      answered={isAnswered(answers[nq.id])}
                      flagged={flags.has(nq.id)}
                      current={i === currentIdx}
                      onClick={() => setCurrentIdx(i)}
                    />
                  </li>
                ))}
              </ul>
              <NavigatorLegend />
            </nav>
          )}
        </aside>

        {/* Main question area */}
        <main className="flex-1 overflow-y-auto flex flex-col">
          {isStructured ? (
            <StructuredExamRoom
              sections={sections}
              answers={answers}
              setAnswers={setAnswers}
              submitting={submitting}
              sectionIdx={structuredPosition.sectionIdx}
              questionIdx={structuredPosition.questionIdx}
              onNavigate={(sectionIdx, questionIdx) => setStructuredPosition({ sectionIdx, questionIdx })}
              flags={flags}
              onToggleFlag={toggleFlag}
              focusRequest={focusRequest}
              onReview={() => setReviewOpen(true)}
            />
          ) : (
            <>
              {q ? (
                <div className="flex-1 max-w-3xl mx-auto w-full px-8 py-8">
                  <div className="mb-6">
                    <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                      <p className="text-xs text-slate-400">
                        Question {currentIdx + 1} of {questions.length}
                        {q.topic_tag && <span className="ml-2 px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{q.topic_tag}</span>}
                      </p>
                      <FlagButton flagged={flags.has(q.id)} onToggle={() => toggleFlag(q.id)} />
                    </div>
                    <h2
                      ref={questionHeadingRef}
                      tabIndex={-1}
                      className="text-lg font-semibold text-white leading-relaxed focus:outline-none"
                    >
                      <span className="sr-only">Question {currentIdx + 1}: </span>
                      {q.question_text}
                    </h2>
                  </div>

                  <div className="space-y-3" role="group" aria-label="Answer options">
                    {(Array.isArray(q.options) ? q.options : []).map((opt: string, oi: number) => {
                      const selected = answers[q.id] === oi;
                      return (
                        <button
                          key={oi}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                          className={cn(
                            FOCUS_RING,
                            "w-full flex items-center gap-4 p-4 rounded-xl border text-left text-sm transition-all",
                            selected
                              ? "border-navy-500 bg-navy-900 text-white"
                              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:bg-slate-800",
                          )}
                        >
                          <span aria-hidden="true" className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0",
                            selected ? "bg-navy-500 text-white" : "bg-slate-800 text-slate-400",
                          )}>
                            {String.fromCharCode(65 + oi)}
                          </span>
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-slate-500">
                  No question available
                </div>
              )}

              {/* Navigation footer */}
              <div className="flex-shrink-0 flex flex-wrap items-center justify-between gap-2 px-8 py-4 border-t border-slate-800 bg-slate-900">
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  disabled={currentIdx === 0}
                  className={cn(FOCUS_RING, "flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-300 text-sm font-medium transition-colors")}
                >
                  <ChevronLeft size={16} aria-hidden="true" /> Previous
                </button>

                <button
                  type="button"
                  onClick={() => setReviewOpen(true)}
                  className={cn(FOCUS_RING, "flex items-center gap-2 px-4 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 text-sm font-medium transition-colors")}
                >
                  <ListChecks size={16} aria-hidden="true" /> Review answers
                </button>

                {currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className={cn(FOCUS_RING, "flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition-colors")}
                  >
                    Next <ChevronRight size={16} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setReviewOpen(true)}
                    disabled={submitting}
                    className={cn(FOCUS_RING, "flex items-center gap-2 px-6 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-sm font-bold transition-colors")}
                  >
                    {submitting ? <Loader2 size={14} aria-hidden="true" className="animate-spin" /> : <CheckCircle size={14} aria-hidden="true" />}
                    Review &amp; submit
                  </button>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function ExamRoomPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-blue-400" />
      </div>
    }>
      <ExamRoomContent />
    </Suspense>
  );
}
