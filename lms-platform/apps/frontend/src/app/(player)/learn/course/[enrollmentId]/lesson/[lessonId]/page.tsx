"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import toast from "react-hot-toast";
import { CheckCircle, XCircle, RotateCcw, Award } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import LabPanel from "@/components/LabPanel";
import SublessonOverlay from "@/components/SublessonOverlay";
import LessonFrame from "@/components/player/lesson/LessonFrame";
import LessonLoading from "@/components/player/lesson/LessonLoading";
import LoadError from "@/components/player/lesson/LoadError";
import ReadingContent from "@/components/player/lesson/ReadingContent";
import RichContent from "@/components/player/lesson/RichContent";
import VideoLesson from "@/components/player/lesson/VideoLesson";
import DownloadLesson from "@/components/player/lesson/DownloadLesson";
import AssignmentLesson from "@/components/player/lesson/AssignmentLesson";
import TimedQuizGate from "@/components/player/lesson/TimedQuizGate";
import { useSublessonOverlay } from "@/components/player/lesson/useSublessonOverlay";
import { useScormBridge } from "@/components/player/lesson/useScormBridge";

// Prep-course lesson page — adapter over the shared lesson components in
// components/player/lesson. What stays here is prep-course-specific: the
// endpoints under /prep-courses/learn/:enrollmentId, the lab panel, the
// answer-revealing quiz, and "html" lessons rendered through the reading
// view (external_url in an unsandboxed iframe, content_body as prose).
//
// Completion: reading, html and download lessons get a "Mark as complete"
// button (POST /prep-courses/learn/:id/lesson/:id/complete), videos their
// own mark-watched button, quizzes complete when passed, assignments on
// submit and SCORM packages through the bridge. Until this was wired up the
// page only showed "You're viewing this lesson", so reading-only courses
// stayed at 0% however much a student read.

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data ?? r);
}

// ─── Reading / HTML (prep-course-specific) ────────────────────────────────────

function ReadingLesson({
  lesson, enrollmentId, token, onComplete, onInternalLesson, onOpenSublesson,
}: {
  lesson: any; enrollmentId: string; token: string; onComplete: () => void;
  onInternalLesson: (lessonId: string) => void; onOpenSublesson: (id: string) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  useScormBridge(
    iframeRef,
    enrollmentId ? `/prep-courses/learn/${enrollmentId}/lesson/${lesson.id}/scorm-progress` : null,
    token,
    onComplete,
  );

  // "Preserve Original Design" imports point here instead of shipping
  // content_body — a real navigation (not innerHTML injection) so the
  // hosted course's own relative asset paths resolve correctly. Fills the
  // page's full-bleed container rather than a 100vw viewport hack.
  // key={lesson.id} forces a fresh <iframe> DOM node per lesson rather than
  // React reusing one across switches. No `sandbox` here, unlike the
  // certification player's html lesson (see the TODO there).
  if (lesson.external_url) {
    return (
      <div key={lesson.id} style={{ width: "100%", height: "calc(100vh - 220px)" }}>
        <iframe key={lesson.id} ref={iframeRef} src={lesson.external_url} className="w-full h-full border-0" title={lesson.title} allow="fullscreen" />
      </div>
    );
  }

  const hasLab = Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0;

  return (
    <div className="space-y-6">
      <ReadingContent body={lesson.content_body} onInternalLesson={onInternalLesson} onSublesson={onOpenSublesson} />
      {hasLab && enrollmentId && token && (
        <LabPanel lesson={lesson} enrollmentId={enrollmentId} token={token} />
      )}
    </div>
  );
}

// ─── Quiz (prep-course-specific) ──────────────────────────────────────────────
// TODO(player): see the note on the certification quiz — still separate.

function QuizLesson({ lesson, enrollmentId, token, onComplete }: { lesson: any; enrollmentId?: string; token?: string; onComplete?: () => void }) {
  const questions: any[] = lesson.questions ?? [];
  // Survives a refresh/crash mid-quiz — previously held only in memory.
  const autosaveKey = `quiz-autosave:${enrollmentId}:${lesson.id}`;
  const [selected, setSelected] = useState<Record<number, number>>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(localStorage.getItem(autosaveKey) ?? "{}"); } catch { return {}; }
  });
  const [result, setResult] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitted = !!result;

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(autosaveKey, JSON.stringify(selected));
  }, [selected, autosaveKey]);

  if (!questions.length) {
    return (
      <div className="p-8 bg-slate-50 rounded-xl text-slate-500 text-sm text-center">
        No questions have been added to this quiz yet.
      </div>
    );
  }

  const passing = result?.passing_score ?? lesson.passing_score ?? 70;
  const pct = result?.score ?? 0;
  const passed = !!result?.passed;
  const correctAnswers: Record<string, number> = result?.correct_answers ?? {};

  function reset() {
    setSelected({});
    setResult(null);
  }

  async function submitQuiz() {
    if (!enrollmentId || !token || submitting) return;
    setSubmitting(true);
    try {
      const answers = Object.fromEntries(questions.map((q, qi) => [q.id, selected[qi]]));
      const res = await api.post<any>(
        `/prep-courses/learn/${enrollmentId}/lesson/${lesson.id}/quiz-submit`,
        { answers },
        token,
      );
      const data = res?.data ?? res;
      setResult(data);
      localStorage.removeItem(autosaveKey);
      if (data.passed) onComplete?.();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to submit the quiz");
    } finally {
      setSubmitting(false);
    }
  }

  const quiz = (
    <div className="space-y-6">
      {submitted && (
        <div className={cn(
          "flex items-center justify-between p-5 rounded-2xl",
          passed ? "bg-emerald-50 border border-emerald-200" : "bg-red-50 border border-red-200"
        )}>
          <div className="flex items-center gap-3">
            {passed
              ? <Award size={20} className="text-emerald-600" />
              : <XCircle size={20} className="text-red-500" />}
            <div>
              <p className={cn("font-bold text-sm", passed ? "text-emerald-700" : "text-red-700")}>
                {passed ? "Quiz Passed!" : "Quiz Failed"}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {result.earned_points}/{result.total_points} points · {pct}% · passing score {passing}%
              </p>
              {result.timed_out && (
          <p className="text-xs text-red-600 mt-1">
            Time ran out before your answers reached us, so they weren't counted for this attempt.
          </p>
        )}
            </div>
          </div>
          {(result.attempts_used ?? 0) < (result.max_attempts ?? Infinity) && (
            <button onClick={reset} className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-700 transition-colors">
              <RotateCcw size={13} /> Retry
            </button>
          )}
        </div>
      )}

      {questions.map((q, qi) => {
        const options: string[] = Array.isArray(q.options) ? q.options : JSON.parse(q.options ?? "[]");
        const answered = selected[qi] !== undefined;
        const isCorrect = answered && selected[qi] === correctAnswers[q.id];

        return (
          <div key={q.id} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <span className={cn(
                "mt-0.5 flex-shrink-0 w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center",
                !submitted ? "bg-slate-100 text-slate-500"
                  : isCorrect ? "bg-emerald-100 text-emerald-700"
                  : "bg-red-100 text-red-600"
              )}>
                {qi + 1}
              </span>
              <p className="text-sm font-semibold text-navy-900 leading-relaxed">{q.question_text}</p>
            </div>

            <div className="space-y-2 pl-9">
              {options.map((opt, oi) => {
                const isSelected = selected[qi] === oi;
                const isRight = submitted && oi === correctAnswers[q.id];
                let optStyle = "border-slate-200 text-slate-700 hover:border-navy-400 hover:bg-slate-50";
                if (submitted) {
                  if (isRight) optStyle = "border-emerald-400 bg-emerald-50 text-emerald-800";
                  else if (isSelected && !isRight) optStyle = "border-red-400 bg-red-50 text-red-700";
                  else optStyle = "border-slate-100 text-slate-400";
                } else if (isSelected) {
                  optStyle = "border-navy-600 bg-navy-50 text-navy-900";
                }

                return (
                  <button
                    key={oi}
                    disabled={submitted}
                    onClick={() => !submitted && setSelected((s) => ({ ...s, [qi]: oi }))}
                    className={cn(
                      "w-full text-left px-4 py-2.5 rounded-xl border text-sm transition-all flex items-center gap-3",
                      optStyle,
                      !submitted && "cursor-pointer"
                    )}
                  >
                    <span className={cn(
                      "w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center",
                      isSelected && !submitted ? "border-navy-600 bg-navy-600" : "border-current"
                    )}>
                      {isSelected && !submitted && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      {submitted && isRight && <CheckCircle size={14} className="text-emerald-600" />}
                      {submitted && isSelected && !isRight && <XCircle size={14} className="text-red-500" />}
                    </span>
                    {opt}
                  </button>
                );
              })}
            </div>

            {submitted && q.explanation && (
              <div className="pl-9 p-3 bg-blue-50 border border-blue-100 rounded-xl text-xs text-blue-800 leading-relaxed">
                <span className="font-semibold">Explanation: </span>{q.explanation}
              </div>
            )}
          </div>
        );
      })}

      {!submitted && (
        <button
          disabled={Object.keys(selected).length < questions.length || submitting}
          onClick={submitQuiz}
          className="w-full py-3.5 bg-navy-900 hover:bg-navy-700 disabled:opacity-40 text-white font-bold text-sm rounded-2xl transition-all"
        >
          {submitting ? "Submitting…" : `Submit Quiz (${Object.keys(selected).length}/${questions.length} answered)`}
        </button>
      )}
    </div>
  );

  if (submitted) return quiz;
  return (
    <TimedQuizGate
      timeLimitMinutes={lesson.time_limit_minutes}
      timerUrl={`/prep-courses/learn/${enrollmentId}/lesson/${lesson.id}/quiz-timer`}
      token={token}
      onTimeUp={submitQuiz}
    >
      {quiz}
    </TimedQuizGate>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function CoursePrepLessonPage() {
  const { enrollmentId, lessonId } = useParams<{ enrollmentId: string; lessonId: string }>();
  const router = useRouter();
  const token = useAuthStore((s) => s.accessToken)!;

  const { data: lesson, isLoading, error, mutate } = useSWR(
    token && enrollmentId && lessonId
      ? [`/prep-courses/learn/${enrollmentId}/lesson/${lessonId}`, token]
      : null,
    ([url, t]) => fetcher(url, t)
  );

  const { openSublesson, overlayProps } = useSublessonOverlay(
    enrollmentId && lessonId ? `/prep-courses/learn/${enrollmentId}/lesson/${lessonId}/sublessons` : null,
    token,
    fetcher,
  );
  const { mutate: mutateGlobal } = useSWRConfig();

  if (isLoading) return <LessonLoading />;
  if (error && !lesson) return <LoadError error={error} onRetry={() => mutate()} />;
  if (!lesson) return null;

  const goToLesson = (id: string) => router.push(`/learn/course/${enrollmentId}/lesson/${id}`);
  // The lesson itself and the sidebar outline (the layout's SWR key), so the
  // tick and the course percentage update without a reload.
  const refresh = () => {
    mutate();
    mutateGlobal([`/prep-courses/learn/${enrollmentId}`, token]);
  };
  const lessonUrl = `/prep-courses/learn/${enrollmentId}/lesson/${lesson.id}`;
  const postComplete = (body: Record<string, unknown> = {}) => api.post<any>(`${lessonUrl}/complete`, body, token);
  const completed = !!lesson.progress?.completed;
  const submission = lesson.submission;
  const hasMarkComplete = ["reading", "html", "download"].includes(lesson.type);

  // Preserve-mode ("Preserve Original Design") html lessons embed a whole
  // hosted course via iframe — full width, not the narrow reading column.
  const isFullBleed = lesson.type === "html" && !!lesson.external_url;

  return (
    <>
      <LessonFrame
        lesson={lesson}
        fullBleed={isFullBleed}
        overviewHref={`/learn/course/${enrollmentId}`}
        overviewLabel="Course Overview"
        moduleTitle={lesson.module_title}
        completed={completed}
        footer={hasMarkComplete ? (
          completed ? (
            <div className="flex items-center gap-2 text-sm text-emerald-600 font-medium p-4 bg-emerald-50 rounded-xl">
              <CheckCircle size={16} />
              You&apos;ve completed this lesson
            </div>
          ) : (
            <button
              onClick={() => toast.promise(
                postComplete().then(refresh),
                // A required Sublesson that hasn't been opened yet blocks
                // completion with its own message (assertRequiredSublessonsViewed).
                { loading: "Saving…", success: "Marked complete!", error: (err: any) => err?.message || "Failed" }
              )}
              className="btn-primary w-full justify-center"
            >
              <CheckCircle size={16} /> Mark as complete
            </button>
          )
        ) : undefined}
      >
        {lesson.type === "video" && (
          <VideoLesson
            lesson={lesson}
            onInternalLesson={goToLesson}
            postComplete={completed ? undefined : (watchSeconds) => postComplete({ watch_seconds: watchSeconds })}
            onComplete={refresh}
          />
        )}
        {(lesson.type === "reading" || lesson.type === "html") && (
          <ReadingLesson
            lesson={lesson}
            enrollmentId={enrollmentId}
            token={token}
            onComplete={refresh}
            onInternalLesson={goToLesson}
            onOpenSublesson={openSublesson}
          />
        )}
        {lesson.type === "download" && <DownloadLesson lesson={lesson} />}
        {lesson.type === "assignment" && (
          <AssignmentLesson
            lesson={lesson}
            token={token}
            submission={submission}
            attempts={lesson.submission_attempts ?? (submission ? [submission] : [])}
            submitUrl={`/prep-courses/learn/${enrollmentId}/lesson/${lesson.id}/assignment/submit`}
            onComplete={refresh}
            onInternalLesson={goToLesson}
          />
        )}
        {lesson.type === "quiz" && (
          <QuizLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={refresh} />
        )}
        {!["video", "reading", "html", "download", "assignment", "quiz"].includes(lesson.type) && (
          lesson.content_body ? (
            <RichContent
              body={lesson.content_body}
              htmlClassName="prose prose-slate max-w-none"
              textClassName="text-slate-700 leading-relaxed whitespace-pre-wrap"
              onInternalLesson={goToLesson}
              onSublesson={openSublesson}
            />
          ) : (
            <div className="p-8 bg-slate-50 rounded-xl text-slate-500 text-sm text-center">No content available for this lesson.</div>
          )
        )}
      </LessonFrame>

      <SublessonOverlay {...overlayProps} parentTitle={lesson.title} />
    </>
  );
}
