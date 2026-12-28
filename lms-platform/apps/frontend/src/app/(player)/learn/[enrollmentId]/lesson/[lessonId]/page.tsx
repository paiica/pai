"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import { CheckCircle, AlertCircle, Loader2, RotateCcw } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import SublessonOverlay from "@/components/SublessonOverlay";
import LessonFrame from "@/components/player/lesson/LessonFrame";
import LessonLoading from "@/components/player/lesson/LessonLoading";
import LoadError from "@/components/player/lesson/LoadError";
import ReadingContent from "@/components/player/lesson/ReadingContent";
import VideoLesson from "@/components/player/lesson/VideoLesson";
import DownloadLesson from "@/components/player/lesson/DownloadLesson";
import AssignmentLesson from "@/components/player/lesson/AssignmentLesson";
import TimedQuizGate from "@/components/player/lesson/TimedQuizGate";
import { useSublessonOverlay } from "@/components/player/lesson/useSublessonOverlay";
import { useScormBridge } from "@/components/player/lesson/useScormBridge";

// Certification lesson page — adapter over the shared lesson components in
// components/player/lesson. What stays here is certification-specific:
// the endpoints under /learn/:enrollmentId, completion tracking ("Mark as
// Read/Watched", complete-on-open/load), the attempt-limited quiz, and the
// sandboxed iframe used for "html" lessons.

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data);
}

// ─── Quiz (certification-specific) ────────────────────────────────────────────
// TODO(player): the two players' quizzes are still separate on purpose. The
// certification quiz has an attempt limit, keys answers by question id,
// never reveals correct answers and submits to /learn/.../quiz/submit; the
// prep-course quiz has no limit, reveals correct answers + explanations
// and submits to /prep-courses/learn/.../quiz-submit. Unifying the look
// needs a product decision on attempts/answer reveal first.

function QuizLesson({
  lesson, enrollmentId, token, progress, onComplete,
}: { lesson: any; enrollmentId: string; token: string; progress: any; onComplete: () => void }) {
  // In-progress answers survive a refresh/crash — previously held only in
  // memory, so losing the tab mid-quiz silently wiped every answer picked
  // so far with no way to recover them.
  const autosaveKey = `quiz-autosave:${enrollmentId}:${lesson.id}`;
  const [answers, setAnswers] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(localStorage.getItem(autosaveKey) ?? "{}"); } catch { return {}; }
  });
  const [result, setResult] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(autosaveKey, JSON.stringify(answers));
  }, [answers, autosaveKey]);

  const maxAttempts = lesson.max_attempts ?? 3;
  const attemptsUsed = progress?.quiz_attempts ?? 0;
  const canAttempt = attemptsUsed < maxAttempts;
  const questions = lesson.quiz_questions ?? [];

  // force: the time limit ran out, so send whatever has been answered.
  async function submit(force = false) {
    if (submitting) return;
    if (!force && Object.keys(answers).length < questions.length) {
      toast.error("Answer all questions before submitting.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<any>(
        `/learn/${enrollmentId}/lesson/${lesson.id}/quiz/submit`,
        { answers },
        token
      );
      const r = (res as any).data ?? res;
      setResult(r);
      localStorage.removeItem(autosaveKey);
      if (r.passed) onComplete();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to submit quiz");
    } finally {
      setSubmitting(false);
    }
  }

  if (!canAttempt && !result) {
    return (
      <div className="p-8 bg-red-50 rounded-xl text-center">
        <AlertCircle size={36} className="mx-auto mb-3 text-red-400" />
        <p className="font-semibold text-red-800">Maximum attempts reached ({maxAttempts})</p>
        <p className="text-sm text-red-600 mt-1">
          {progress?.quiz_passed
            ? `You passed with ${progress.quiz_score}%`
            : "Contact your instructor for assistance."}
        </p>
      </div>
    );
  }

  if (result) {
    return (
      <div className={cn(
        "p-8 rounded-xl text-center",
        result.passed
          ? "bg-emerald-50 border border-emerald-200"
          : "bg-red-50 border border-red-200"
      )}>
        <div className={cn("text-6xl font-black mb-2", result.passed ? "text-emerald-600" : "text-red-500")}>
          {result.score}%
        </div>
        <p className={cn("text-xl font-bold mb-1", result.passed ? "text-emerald-800" : "text-red-700")}>
          {result.passed ? "You passed!" : "Not quite — keep trying!"}
        </p>
        <p className="text-sm text-slate-500">
          Passing score: {result.passing_score}% · Attempts: {result.attempts_used}/{result.max_attempts}
        </p>
        {result.timed_out && (
          <p className="text-sm text-red-600 mt-2">
            Time ran out before your answers reached us, so they weren't counted for this attempt.
          </p>
        )}
        {!result.passed && result.attempts_used < result.max_attempts && (
          <button
            onClick={() => { setAnswers({}); setResult(null); }}
            className="mt-5 btn-outline mx-auto inline-flex items-center gap-2"
          >
            <RotateCcw size={14} /> Try Again
          </button>
        )}
      </div>
    );
  }

  return (
    <TimedQuizGate
      timeLimitMinutes={lesson.time_limit_minutes}
      timerUrl={`/learn/${enrollmentId}/lesson/${lesson.id}/quiz/timer`}
      token={token}
      attemptsLeft={maxAttempts - attemptsUsed}
      onTimeUp={() => submit(true)}
    >
    <div className="space-y-6">
      {attemptsUsed > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">
          Previous score: {progress?.quiz_score}% · {maxAttempts - attemptsUsed} attempt{maxAttempts - attemptsUsed !== 1 ? "s" : ""} remaining
        </div>
      )}

      {questions.map((q: any, qi: number) => (
        <div key={q.id} className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 bg-slate-50 border-b border-slate-100">
            <p className="font-semibold text-navy-900 text-sm">
              {qi + 1}. {q.question_text}
              {q.points > 1 && <span className="ml-2 text-xs text-slate-400 font-normal">({q.points} pts)</span>}
            </p>
          </div>
          <div className="p-4 space-y-2">
            {(q.options as string[]).map((opt, oi) => (
              <label
                key={oi}
                className={cn(
                  "flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer transition-all",
                  answers[q.id] === oi
                    ? "border-navy-500 bg-navy-50"
                    : "border-slate-100 hover:border-navy-200 hover:bg-slate-50"
                )}
              >
                <input
                  type="radio"
                  name={q.id}
                  value={oi}
                  checked={answers[q.id] === oi}
                  onChange={() => setAnswers({ ...answers, [q.id]: oi })}
                  className="accent-navy-600"
                />
                <span className="text-sm text-slate-700">{opt}</span>
              </label>
            ))}
          </div>
        </div>
      ))}

      <button
        onClick={() => submit()}
        disabled={submitting || Object.keys(answers).length < questions.length}
        className="btn-primary w-full justify-center disabled:opacity-50"
      >
        {submitting ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
        Submit Quiz
      </button>
    </div>
    </TimedQuizGate>
  );
}

// ─── HTML Page (certification-specific) ───────────────────────────────────────
// TODO(player): prep courses render "html" lessons differently (content_body
// as prose, external_url in an unsandboxed iframe — see the course lesson
// page). Merging needs a decision on which iframe sandbox is right for both.

function HtmlLesson({
  lesson, progressUrl, token, onLoadComplete, onComplete,
}: { lesson: any; progressUrl: string; token: string; onLoadComplete: () => void; onComplete: () => void }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  useScormBridge(iframeRef, progressUrl, token, onComplete);

  // "Preserve Original Design" imports set external_url instead of shipping
  // content_body — a real navigation (not innerHTML injection) so the
  // hosted course's own relative asset paths resolve correctly. Fills the
  // page's full-bleed container rather than a 100vw viewport hack.
  // key={lesson.id} forces a fresh <iframe> DOM node per lesson — React
  // could otherwise reuse the same iframe across lesson switches, and
  // `sandbox` doesn't reliably re-apply on a reused element that's already
  // mid-navigation: the hosted Rise app would throw "sandboxed and lacks the
  // allow-same-origin flag" reading document.cookie and never boot.
  if (lesson.external_url) {
    return (
      <div key={lesson.id} style={{ width: "100%", height: "calc(100vh - 180px)", minHeight: 500 }}>
        <iframe
          key={lesson.id}
          ref={iframeRef}
          src={lesson.external_url}
          className="w-full h-full border-0"
          title={lesson.title}
          sandbox="allow-scripts allow-same-origin"
          onLoad={onLoadComplete}
        />
      </div>
    );
  }

  return (
    <div key={lesson.id} className="flex flex-col" style={{ width: "100%", height: "calc(100vh - 220px)", minHeight: 400 }}>
      {lesson.content_body ? (
        <iframe
          key={lesson.id}
          ref={iframeRef}
          srcDoc={lesson.content_body}
          className="flex-1 w-full rounded-xl border border-slate-200"
          title={lesson.title}
          style={{ border: "none" }}
          sandbox="allow-scripts"
          onLoad={onLoadComplete}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center text-slate-400 text-sm border border-dashed border-slate-200 rounded-xl">
          No HTML content added yet.
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function LessonPage() {
  const { enrollmentId, lessonId } = useParams<{ enrollmentId: string; lessonId: string }>();
  const router = useRouter();
  const token = useAuthStore((s) => s.accessToken)!;

  const { data, error, mutate } = useSWR(
    token ? [`/learn/${enrollmentId}/lesson/${lessonId}`, token] as const : null,
    ([url, t]) => fetcher(url, t)
  );

  const { openSublesson, overlayProps } = useSublessonOverlay(
    enrollmentId && lessonId ? `/learn/${enrollmentId}/lesson/${lessonId}/sublessons` : null,
    token,
    fetcher,
  );

  if (error && !data) return <LoadError error={error} onRetry={() => mutate()} />;
  if (!data) return <LessonLoading />;

  const { lesson, progress, submission, submission_attempts: submissionAttempts } = data;
  const lessonUrl = `/learn/${enrollmentId}/lesson/${lesson.id}`;
  const goToLesson = (id: string) => router.push(`/learn/${enrollmentId}/lesson/${id}`);
  const refresh = () => mutate();
  const postComplete = (body: Record<string, unknown> = {}) => api.post<any>(`${lessonUrl}/complete`, body, token);
  const completeThenRefresh = async () => { await postComplete(); refresh(); };

  return (
    <>
      <LessonFrame
        lesson={lesson}
        fullBleed={lesson.type === "html"}
        overviewHref={`/learn/${enrollmentId}`}
        overviewLabel="Overview"
        moduleTitle={lesson.module?.title}
        completed={!!progress?.completed}
      >
        {lesson.type === "video" && (
          <VideoLesson
            lesson={lesson}
            onInternalLesson={goToLesson}
            postComplete={(watchSeconds) => postComplete({ watch_seconds: watchSeconds })}
            onComplete={refresh}
          />
        )}
        {lesson.type === "reading" && (
          <div className="space-y-6">
            <ReadingContent body={lesson.content_body} onInternalLesson={goToLesson} onSublesson={openSublesson} />
            <button
              onClick={() => toast.promise(
                postComplete().then(refresh),
                // A required Sublesson that hasn't been opened yet blocks
                // completion with a specific message (see
                // assertRequiredSublessonsViewed in learning.service.ts) —
                // surface it instead of a generic "Failed".
                { loading: "Saving…", success: "Marked complete!", error: (err: any) => err?.message || "Failed" }
              )}
              className="btn-primary w-full justify-center"
            >
              <CheckCircle size={16} /> Mark as Read
            </button>
          </div>
        )}
        {(lesson.type === "download" || lesson.type === "live_session") && (
          <DownloadLesson lesson={lesson} onOpen={completeThenRefresh} />
        )}
        {lesson.type === "quiz" && (
          <QuizLesson lesson={lesson} enrollmentId={enrollmentId} token={token} progress={progress} onComplete={refresh} />
        )}
        {lesson.type === "html" && (
          <HtmlLesson
            lesson={lesson}
            progressUrl={`${lessonUrl}/scorm-progress`}
            token={token}
            onLoadComplete={completeThenRefresh}
            onComplete={refresh}
          />
        )}
        {lesson.type === "assignment" && (
          <AssignmentLesson
            lesson={lesson}
            token={token}
            submission={submission}
            attempts={submissionAttempts?.length ? submissionAttempts : (submission ? [submission] : [])}
            submitUrl={`${lessonUrl}/assignment/submit`}
            onComplete={refresh}
            onInternalLesson={goToLesson}
          />
        )}
      </LessonFrame>

      <SublessonOverlay {...overlayProps} parentTitle={lesson.title} />
    </>
  );
}
