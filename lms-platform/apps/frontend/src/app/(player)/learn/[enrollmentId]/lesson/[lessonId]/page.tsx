"use client";

import { useState, useRef, useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  CheckCircle, Clock, Download, ExternalLink,
  AlertCircle, Loader2, RotateCcw, Upload,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn, addTargetBlankToLinks, handleInternalLessonClick, handleSublessonClick } from "@/lib/utils";
import { enhanceSortingExercises, enableImageLightbox } from "@/lib/interactive-content";
import TableOfContents from "@/components/TableOfContents";
import SublessonOverlay from "@/components/SublessonOverlay";
import { sanitizeHtml } from "@/lib/sanitize-html";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data);
}

// ─── Video ────────────────────────────────────────────────────────────────────

function VideoLesson({
  lesson, enrollmentId, token, onComplete,
}: { lesson: any; enrollmentId: string; token: string; onComplete: () => void }) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [completed, setCompleted] = useState(false);

  async function markComplete() {
    await api.post<any>(`/learn/${enrollmentId}/lesson/${lesson.id}/complete`, {
      watch_seconds: Math.round(videoRef.current?.currentTime ?? 0),
    }, token);
    setCompleted(true);
    onComplete();
  }

  function handleTimeUpdate() {
    if (!videoRef.current || completed) return;
    const pct = videoRef.current.currentTime / videoRef.current.duration;
    if (pct >= 0.9) markComplete();
  }

  const isYouTube = lesson.video_url?.includes("youtube.com") || lesson.video_url?.includes("youtu.be");
  const isVimeo = lesson.video_url?.includes("vimeo.com");

  const isHTML = (lesson.content_body ?? "").trim().startsWith("<");

  if (isYouTube || isVimeo) {
    const ytId = isYouTube
      ? (lesson.video_url?.split("v=")[1]?.split("&")[0] ?? lesson.video_url?.split("/").pop())
      : null;
    const embedUrl = isYouTube
      ? `https://www.youtube.com/embed/${ytId}?rel=0`
      : `https://player.vimeo.com/video/${lesson.video_url?.split("/").pop()}`;

    return (
      <div className="space-y-4">
        <div className="aspect-video rounded-xl overflow-hidden bg-black shadow-lg">
          <iframe src={embedUrl} className="w-full h-full" allowFullScreen title={lesson.title} />
        </div>
        {lesson.content_body && (
          isHTML ? (
            <div
              className="prose prose-slate prose-sm max-w-none pt-2"
              onClick={(e) => handleInternalLessonClick(e, (lessonId) => router.push(`/learn/${enrollmentId}/lesson/${lessonId}`))}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }}
            />
          ) : (
            <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap pt-2">{lesson.content_body}</p>
          )
        )}
        <button onClick={markComplete} className="btn-primary w-full justify-center">
          <CheckCircle size={16} /> Mark as Completed
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {lesson.video_url ? (
        <div className="aspect-video rounded-xl overflow-hidden bg-black shadow-lg">
          <video
            ref={videoRef}
            src={lesson.video_url}
            controls
            className="w-full h-full"
            onTimeUpdate={handleTimeUpdate}
          />
        </div>
      ) : (
        <div className="aspect-video rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 text-sm">
          Video URL not configured
        </div>
      )}
      {lesson.content_body && (
        isHTML ? (
          <div
            className="prose prose-slate prose-sm max-w-none pt-2"
            onClick={(e) => handleInternalLessonClick(e, (lessonId) => router.push(`/learn/${enrollmentId}/lesson/${lessonId}`))}
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }}
          />
        ) : (
          <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap pt-2">
            {lesson.content_body}
          </p>
        )
      )}
      {!completed && (
        <button onClick={markComplete} className="btn-outline w-full justify-center">
          <CheckCircle size={16} /> Mark as Watched
        </button>
      )}
    </div>
  );
}

// ─── Reading ──────────────────────────────────────────────────────────────────

function ReadingLesson({
  lesson, enrollmentId, token, onComplete, onOpenSublesson,
}: { lesson: any; enrollmentId: string; token: string; onComplete: () => void; onOpenSublesson?: (id: string) => void }) {
  const router = useRouter();
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!contentRef.current) return;
    const cleanupSorting = enhanceSortingExercises(contentRef.current);
    const cleanupLightbox = enableImageLightbox(contentRef.current);
    return () => { cleanupSorting(); cleanupLightbox(); };
  }, [lesson.content_body]);

  async function complete() {
    await toast.promise(
      api.post<any>(`/learn/${enrollmentId}/lesson/${lesson.id}/complete`, {}, token).then(onComplete),
      // A required Sublesson that hasn't been opened yet blocks completion
      // with a specific message (see assertRequiredSublessonsViewed in
      // learning.service.ts) — surface it instead of a generic "Failed".
      { loading: "Saving…", success: "Marked complete!", error: (err: any) => err?.message || "Failed" }
    );
  }

  return (
    <div className="space-y-6">
      {lesson.content_body ? (
        <>
          <TableOfContents containerRef={contentRef} contentKey={lesson.content_body} />
          <div
            ref={contentRef}
            className="prose prose-slate prose-lg max-w-none"
            onClick={(e) => {
              handleSublessonClick(e, (id) => onOpenSublesson?.(id));
              handleInternalLessonClick(e, (lessonId) => router.push(`/learn/${enrollmentId}/lesson/${lessonId}`));
            }}
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }}
          />
        </>
      ) : (
        <div className="p-8 bg-slate-50 rounded-xl text-slate-500 text-sm text-center">
          Content not available.
        </div>
      )}
      <button onClick={complete} className="btn-primary w-full justify-center">
        <CheckCircle size={16} /> Mark as Read
      </button>
    </div>
  );
}

// ─── Download / Resource ──────────────────────────────────────────────────────

function DownloadLesson({
  lesson, enrollmentId, token, onComplete,
}: { lesson: any; enrollmentId: string; token: string; onComplete: () => void }) {
  async function complete() {
    await api.post<any>(`/learn/${enrollmentId}/lesson/${lesson.id}/complete`, {}, token);
    onComplete();
  }

  const isHTML = (lesson.content_body ?? "").trim().startsWith("<");

  return (
    <div className="space-y-5">
      {lesson.content_body && (
        isHTML ? (
          <div className="p-5 bg-slate-50 rounded-xl prose prose-slate prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }} />
        ) : (
          <div className="p-5 bg-slate-50 rounded-xl text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
            {lesson.content_body}
          </div>
        )
      )}
      <div className="flex justify-center">
        {lesson.download_url ? (
          <a
            href={lesson.download_url}
            target="_blank"
            rel="noreferrer"
            onClick={complete}
            className="btn-primary inline-flex items-center gap-2"
          >
            <Download size={16} /> Download File
          </a>
        ) : lesson.external_url ? (
          <a
            href={lesson.external_url}
            target="_blank"
            rel="noreferrer"
            onClick={complete}
            className="btn-primary inline-flex items-center gap-2"
          >
            <ExternalLink size={16} /> Open Resource
          </a>
        ) : (
          <p className="text-slate-400 text-sm">No resource URL configured.</p>
        )}
      </div>
    </div>
  );
}

// ─── Quiz ─────────────────────────────────────────────────────────────────────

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

  async function submit() {
    if (Object.keys(answers).length < questions.length) {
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
        onClick={submit}
        disabled={submitting || Object.keys(answers).length < questions.length}
        className="btn-primary w-full justify-center disabled:opacity-50"
      >
        {submitting ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
        Submit Quiz
      </button>
    </div>
  );
}

// ─── HTML Page ────────────────────────────────────────────────────────────────

function HtmlLesson({
  lesson, enrollmentId, token, onComplete,
}: { lesson: any; enrollmentId: string; token: string; onComplete: () => void }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  async function complete() {
    await api.post<any>(`/learn/${enrollmentId}/lesson/${lesson.id}/complete`, {}, token);
    onComplete();
  }

  // SCORM packages carry a bridge script (injected at import time) that
  // implements window.API in-memory and reports out via postMessage, since
  // the SCO is hosted cross-origin on R2 and can't read window.parent.API
  // directly. Only messages from this exact iframe's contentWindow are
  // trusted — anything else on the page could otherwise spoof progress.
  useEffect(() => {
    function onScormMessage(event: MessageEvent) {
      // Text-selection relays are trusted more loosely than progress events
      // below: a sandboxed srcDoc iframe (no allow-same-origin) can have an
      // opaque-origin contentWindow reference that doesn't always compare
      // === equal to what the parent captured earlier in some browsers, and
      // showing a popup with the wrong text is low-stakes compared to
      // trusting a fake progress/grade report.
      if (event.data?.type === "scorm-text-selected") {
        const frame = iframeRef.current;
        if (!frame) return;
        const text: string = event.data.text ?? "";
        if (!text) {
          window.dispatchEvent(new CustomEvent("paii:lesson-frame-selection", { detail: null }));
          return;
        }
        const frameRect = frame.getBoundingClientRect();
        const r = event.data.rect ?? { left: 0, top: 0, width: 0, height: 0 };
        window.dispatchEvent(new CustomEvent("paii:lesson-frame-selection", {
          detail: { text, x: frameRect.left + r.left + r.width / 2, y: frameRect.top + r.top },
        }));
        return;
      }

      if (event.source !== iframeRef.current?.contentWindow) return;

      if (event.data?.type === "scorm-event") {
        const cmi = event.data.cmi ?? {};
        const status = cmi["cmi.core.lesson_status"];
        const completed = status === "completed" || status === "passed";
        const rawScore = cmi["cmi.core.score.raw"];
        const score = rawScore !== undefined && rawScore !== "" && !Number.isNaN(Number(rawScore))
          ? Number(rawScore)
          : undefined;
        api.post<any>(
          `/learn/${enrollmentId}/lesson/${lesson.id}/scorm-progress`,
          { completed, score, cmi_snapshot: cmi },
          token
        ).then(() => { if (completed) onComplete(); }).catch(() => {});
      }
    }
    window.addEventListener("message", onScormMessage);
    return () => window.removeEventListener("message", onScormMessage);
  }, [enrollmentId, lesson.id, token]);

  // "Preserve Original Design" imports set external_url instead of shipping
  // content_body — a real navigation (not innerHTML injection) so the
  // hosted course's own relative asset paths resolve correctly. Fills the
  // page's html-type container (see the parent page's width={100%} branch
  // that skips the max-w-3xl reading column for this lesson type) rather
  // than a 100vw viewport hack, which overshoots/undershoots depending on
  // the sidebar's open/collapsed width.
  // key={lesson.id} forces a fresh <iframe> DOM node per lesson — since
  // this component returns different JSX depending on external_url, React
  // can otherwise reuse the same underlying iframe element across lesson
  // switches, and `sandbox` doesn't reliably re-apply on a reused element
  // that's already mid-navigation: the hosted Rise app would throw
  // "sandboxed and lacks the allow-same-origin flag" reading
  // document.cookie and never boot, even with the correct attribute value.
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
          onLoad={complete}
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
          onLoad={complete}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center text-slate-400 text-sm border border-dashed border-slate-200 rounded-xl">
          No HTML content added yet.
        </div>
      )}
    </div>
  );
}

// ─── Assignment ───────────────────────────────────────────────────────────────

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// Mirrors the same client-side computation used in the Certification/Course
// Builder's AssignmentEditor status strip, so what the student sees always
// matches what the instructor configured.
function assignmentAvailability(lesson: any) {
  const now = new Date();
  if (lesson.accept_submissions === false) {
    return { state: "disabled", label: "Submissions Disabled", detail: "Your instructor has manually turned off submissions for this assignment." };
  }
  if (lesson.available_from && now < new Date(lesson.available_from)) {
    return { state: "not_open", label: "Not Yet Open", detail: `Opens ${new Date(lesson.available_from).toLocaleString("en-CA", { dateStyle: "long", timeStyle: "short" })}.` };
  }
  if (lesson.due_date && now > new Date(lesson.due_date)) {
    if (lesson.allow_late_submissions && (!lesson.late_submission_deadline || now <= new Date(lesson.late_submission_deadline))) {
      return { state: "late", label: "Late Submission Period", detail: lesson.late_submission_deadline ? `Late submissions accepted until ${new Date(lesson.late_submission_deadline).toLocaleString("en-CA", { dateStyle: "long", timeStyle: "short" })}.` : "Late submissions are accepted with no further deadline." };
    }
    return { state: "closed", label: "Submission Period Closed", detail: "The due date has passed and late submissions are not allowed." };
  }
  return { state: "open", label: "Accepting Submissions", detail: null };
}

function AssignmentLesson({
  lesson, enrollmentId, token, submission, submissionAttempts, onComplete,
}: { lesson: any; enrollmentId: string; token: string; submission: any; submissionAttempts: any[]; onComplete: () => void }) {
  const router = useRouter();
  const attempts: any[] = submissionAttempts?.length ? submissionAttempts : (submission ? [submission] : []);
  type PendingFile = { url: string; name: string; size: number };
  const [textContent, setTextContent] = useState(submission?.text_content ?? "");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>(() => {
    if (submission?.files?.length) return submission.files.map((f: any) => ({ url: f.file_url, name: f.file_name, size: f.file_size ?? 0 }));
    if (submission?.file_url) return [{ url: submission.file_url, name: submission.file_name ?? "file", size: submission.file_size ?? 0 }];
    return [];
  });
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    setTextContent(submission?.text_content ?? "");
    if (submission?.files?.length) setPendingFiles(submission.files.map((f: any) => ({ url: f.file_url, name: f.file_name, size: f.file_size ?? 0 })));
    else if (submission?.file_url) setPendingFiles([{ url: submission.file_url, name: submission.file_name ?? "file", size: submission.file_size ?? 0 }]);
    else setPendingFiles([]);
  }, [submission?.id]);

  const allowText = lesson.allow_text_response !== false;
  const allowFileUpload = lesson.allow_file_upload !== false;
  const maxFiles = lesson.max_files ?? 1;
  const acceptedTypes: string[] = lesson.accepted_file_types ?? [];
  const maxFileSizeMb = lesson.max_file_size_mb ?? 10;
  const wordLimit = lesson.text_word_limit as number | undefined;
  const wordCount = textContent.trim() ? textContent.trim().split(/\s+/).length : 0;
  const overLimit = allowText && wordLimit != null && wordCount > wordLimit;
  const isGraded = submission?.grade !== null && submission?.grade !== undefined;
  const maxAttempts = lesson.max_attempts ?? 1;
  const attemptsUsed = attempts.length;
  const canResubmit = attemptsUsed < maxAttempts;
  const availability = assignmentAvailability(lesson);
  const canSubmitNow = !isGraded && canResubmit && (availability.state === "open" || availability.state === "late");

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    e.target.value = "";
    if (pendingFiles.length + files.length > maxFiles) {
      toast.error(`You can attach at most ${maxFiles} file${maxFiles === 1 ? "" : "s"} for this assignment.`);
      return;
    }
    for (const file of files) {
      const ext = "." + (file.name.split(".").pop() ?? "").toLowerCase();
      if (acceptedTypes.length > 0 && !acceptedTypes.map((t) => t.toLowerCase()).includes(ext)) {
        toast.error(`File type ${ext} is not accepted. Allowed: ${acceptedTypes.join(", ")}`);
        return;
      }
      if (file.size > maxFileSizeMb * 1024 * 1024) {
        toast.error(`"${file.name}" exceeds the ${maxFileSizeMb}MB limit.`);
        return;
      }
    }
    setUploading(true);
    try {
      const uploaded: PendingFile[] = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch(`${API_BASE}/uploads/local?purpose=assignment_submission`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
        const data = await res.json();
        const url: string = data?.url ?? data?.data?.url;
        if (!url) throw new Error("No URL in upload response");
        uploaded.push({ url, name: file.name, size: file.size });
      }
      setPendingFiles((prev) => [...prev, ...uploaded]);
      toast.success(uploaded.length > 1 ? "Files ready — click Submit to send your assignment" : "File ready — click Submit to send your assignment");
    } catch (err: any) {
      toast.error(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    if (!textContent.trim() && pendingFiles.length === 0) {
      toast.error("Add a text response or upload a file before submitting.");
      return;
    }
    if (overLimit) {
      toast.error(`Response exceeds the ${wordLimit}-word limit (${wordCount} words).`);
      return;
    }
    setSubmitting(true);
    try {
      await api.post<any>(
        `/learn/${enrollmentId}/lesson/${lesson.id}/assignment/submit`,
        {
          text_content: textContent || undefined,
          files: pendingFiles.map((f) => ({ file_url: f.url, file_name: f.name, file_size: f.size })),
        },
        token
      );
      toast.success("Assignment submitted!");
      onComplete();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to submit");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Instructions */}
      {(lesson.content_body || lesson.description) && (
        <div className="p-5 bg-amber-50 border border-amber-100 rounded-xl">
          <p className="font-semibold text-amber-800 text-sm mb-2">Instructions</p>
          {(() => {
            const body: string = lesson.content_body || lesson.description || "";
            return body.trim().startsWith("<") ? (
              <div
                className="text-sm text-slate-700 leading-relaxed [&_h1]:text-lg [&_h1]:font-bold [&_h1]:mb-2 [&_h1]:mt-1 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-2 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2 [&_li]:mb-0.5 [&_strong]:font-semibold"
                onClick={(e) => handleInternalLessonClick(e, (lessonId) => router.push(`/learn/${enrollmentId}/lesson/${lessonId}`))}
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(body)) }}
              />
            ) : (
              <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{body}</div>
            );
          })()}
        </div>
      )}

      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className={cn(
          "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full",
          availability.state === "open" && "bg-emerald-50 text-emerald-700",
          availability.state === "late" && "bg-amber-50 text-amber-700",
          (availability.state === "closed" || availability.state === "not_open" || availability.state === "disabled") && "bg-slate-100 text-slate-600"
        )}>
          <Clock size={12} /> {availability.label}
        </span>
        {lesson.due_date && (
          <span className="text-sm text-slate-500">
            Due: {new Date(lesson.due_date).toLocaleDateString("en-CA", { dateStyle: "long" })}
          </span>
        )}
      </div>
      {availability.detail && (
        <p className="text-xs text-slate-500 -mt-3">{availability.detail}</p>
      )}

      {/* Grade / status banner */}
      {isGraded ? (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1">
          <p className="font-semibold text-emerald-800 text-sm flex items-center gap-2">
            <CheckCircle size={15} /> Graded: {submission.grade} / {lesson.max_score ?? 100}
          </p>
          {submission.is_late && <p className="text-xs text-amber-700">This attempt was submitted late.</p>}
          {submission.feedback && (
            <p className="text-sm text-slate-700 leading-relaxed border-t border-emerald-200 pt-2 mt-2">{submission.feedback}</p>
          )}
          <p className="text-xs text-emerald-700/70 pt-1">This assignment has been graded and can no longer be resubmitted.</p>
        </div>
      ) : submission && !canResubmit ? (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700 flex items-center gap-2">
          <AlertCircle size={14} /> Maximum submissions reached ({attemptsUsed}/{maxAttempts}) — awaiting review by your professor
        </div>
      ) : submission ? (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700 flex items-center gap-2">
          <CheckCircle size={14} /> Submitted{submission.is_late ? " (late)" : ""} — awaiting review by your professor
          <span className="text-blue-500">· attempt {attemptsUsed}/{maxAttempts}</span>
        </div>
      ) : null}

      {attempts.length > 1 && (
        <div>
          <button onClick={() => setShowHistory((v) => !v)} className="text-xs font-semibold text-navy-700 hover:text-navy-900">
            {showHistory ? "Hide" : "Show"} attempt history ({attempts.length})
          </button>
          {showHistory && (
            <div className="mt-2 space-y-1.5">
              {attempts.map((a) => (
                <div key={a.id} className="flex items-center justify-between text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <span className="font-medium text-slate-600">
                    Attempt {a.attempt_number}{a.is_late ? " · late" : ""} — {new Date(a.submitted_at).toLocaleDateString("en-CA", { dateStyle: "medium" })}
                  </span>
                  <span className={cn("font-semibold", a.grade != null ? "text-emerald-600" : "text-slate-400")}>
                    {a.grade != null ? `${a.grade} / ${lesson.max_score ?? 100}` : "Not graded"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {canSubmitNow && (
        <>
          {/* Text response */}
          {allowText && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-semibold text-slate-700">
                  Written Response <span className="text-slate-400 font-normal">{allowFileUpload ? "(optional if file attached)" : ""}</span>
                </label>
                {wordLimit != null && (
                  <span className={cn(
                    "text-xs font-medium tabular-nums",
                    overLimit ? "text-red-600" : "text-slate-400"
                  )}>
                    {wordCount} / {wordLimit} words
                  </span>
                )}
              </div>
              <textarea
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Write your response here…"
                className={cn("input-base h-40 resize-y", overLimit && "border-red-400 focus:ring-red-300")}
              />
              {overLimit && (
                <p className="text-xs text-red-600 mt-1">
                  Over limit by {wordCount - wordLimit!} word{wordCount - wordLimit! !== 1 ? "s" : ""}. Please shorten your response.
                </p>
              )}
            </div>
          )}

          {/* File upload */}
          {allowFileUpload && (
            <div>
              <label className="text-sm font-semibold text-slate-700 mb-2 block">
                Attach File{maxFiles > 1 ? "s" : ""} <span className="text-slate-400 font-normal">{allowText ? "(optional if text provided)" : ""} — up to {maxFiles}, max {maxFileSizeMb}MB each</span>
              </label>
              <div className="space-y-2">
                {pendingFiles.map((f, i) => (
                  <div key={i} className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <Download size={16} className="text-slate-500 flex-shrink-0" />
                    <span className="text-sm text-slate-700 flex-1 truncate">{f.name}</span>
                    <button
                      onClick={() => setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))}
                      className="text-xs text-red-500 hover:text-red-700 font-medium"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                {pendingFiles.length < maxFiles && (
                  <label className={cn(
                    "flex flex-col items-center justify-center gap-2 h-24 border-2 border-dashed rounded-xl cursor-pointer transition-colors",
                    uploading ? "border-blue-300 bg-blue-50" : "border-slate-200 hover:border-navy-300 hover:bg-slate-50"
                  )}>
                    {uploading
                      ? <Loader2 size={20} className="animate-spin text-blue-500" />
                      : <Upload size={20} className="text-slate-400" />}
                    <span className="text-sm text-slate-500">
                      {uploading ? "Uploading…" : `Click to upload ${acceptedTypes.length ? acceptedTypes.join(", ") : "a file"}`}
                    </span>
                    <input
                      type="file"
                      multiple={maxFiles > 1}
                      className="hidden"
                      accept={acceptedTypes.length ? acceptedTypes.join(",") : ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip,.jpg,.jpeg,.png"}
                      onChange={handleFileChange}
                      disabled={uploading}
                    />
                  </label>
                )}
              </div>
            </div>
          )}

          <button
            onClick={submit}
            disabled={submitting || uploading || overLimit}
            className="btn-primary w-full justify-center disabled:opacity-50"
          >
            {submitting ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            {submission ? "Resubmit Assignment" : "Submit Assignment"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function LessonPage() {
  const { enrollmentId, lessonId } = useParams<{ enrollmentId: string; lessonId: string }>();
  const searchParams = useSearchParams();
  const token = useAuthStore((s) => s.accessToken)!;

  const { data, mutate } = useSWR(
    token ? [`/learn/${enrollmentId}/lesson/${lessonId}`, token] as const : null,
    ([url, t]) => fetcher(url, t)
  );

  // Sublesson overlay — see the identical block in the prep-course lesson
  // page for the full rationale (deep-link auto-open, scroll restore).
  const [openSublessonId, setOpenSublessonId] = useState<string | null>(null);
  const savedScrollY = useRef(0);

  useEffect(() => {
    const fromUrl = searchParams.get("sublesson");
    if (fromUrl) setOpenSublessonId(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: sublessonResp, isLoading: sublessonLoading, error: sublessonError } = useSWR(
    token && enrollmentId && lessonId && openSublessonId
      ? [`/learn/${enrollmentId}/lesson/${lessonId}/sublessons/${openSublessonId}`, token] as const
      : null,
    ([url, t]) => fetcher(url, t)
  );

  function openSublesson(id: string) {
    savedScrollY.current = window.scrollY;
    setOpenSublessonId(id);
  }
  function closeSublesson() {
    setOpenSublessonId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("sublesson");
    window.history.replaceState({}, "", url.toString());
    requestAnimationFrame(() => window.scrollTo({ top: savedScrollY.current }));
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={28} className="animate-spin text-navy-400" />
      </div>
    );
  }

  const { lesson, progress, submission, submission_attempts: submissionAttempts } = data;

  const isHtmlLesson = lesson.type === "html";

  return (
    <div className="px-6 py-8">
      {/* Lesson header */}
      <div className={cn("mb-7", !isHtmlLesson && "max-w-3xl mx-auto")}>
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="badge bg-slate-100 text-slate-600 capitalize">{lesson.type.replace("_", " ")}</span>
          <span className="text-sm text-slate-400 flex items-center gap-1">
            <Clock size={12} /> {lesson.duration_minutes}m
          </span>
          {progress?.completed && (
            <span className="badge bg-emerald-100 text-emerald-700 flex items-center gap-1">
              <CheckCircle size={11} /> Completed
            </span>
          )}
        </div>
        <h1 className="text-2xl font-display font-black text-navy-900 leading-tight">
          {lesson.title}
        </h1>
        {lesson.description && (
          <p className="text-slate-500 mt-1.5 text-sm leading-relaxed">{lesson.description}</p>
        )}
      </div>

      {/* Content */}
      <div className={cn("mb-8", !isHtmlLesson && "max-w-3xl mx-auto")}>
        {lesson.type === "video" && (
          <VideoLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={() => mutate()} />
        )}
        {lesson.type === "reading" && (
          <ReadingLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={() => mutate()} onOpenSublesson={openSublesson} />
        )}
        {(lesson.type === "download" || lesson.type === "live_session") && (
          <DownloadLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={() => mutate()} />
        )}
        {lesson.type === "quiz" && (
          <QuizLesson lesson={lesson} enrollmentId={enrollmentId} token={token} progress={progress} onComplete={() => mutate()} />
        )}
        {lesson.type === "html" && (
          <HtmlLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={() => mutate()} />
        )}
        {lesson.type === "assignment" && (
          <AssignmentLesson lesson={lesson} enrollmentId={enrollmentId} token={token} submission={submission} submissionAttempts={submissionAttempts} onComplete={() => mutate()} />
        )}
      </div>

      {/* Resources */}
      {lesson.resources?.length > 0 && (
        <div className={cn("rounded-xl border border-slate-100 p-4", !isHtmlLesson && "max-w-3xl mx-auto")}>
          <p className="text-sm font-semibold text-navy-800 mb-3">Resources</p>
          <div className="space-y-2">
            {lesson.resources.map((r: any) => (
              <a
                key={r.id}
                href={r.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 text-sm text-navy-600 hover:text-navy-800"
              >
                <Download size={13} /> {r.title}
              </a>
            ))}
          </div>
        </div>
      )}

      <SublessonOverlay
        open={!!openSublessonId}
        sublesson={openSublessonId ? sublessonResp?.sublesson ?? null : null}
        loading={!!openSublessonId && sublessonLoading}
        error={openSublessonId ? sublessonError : null}
        parentTitle={lesson.title}
        onClose={closeSublesson}
      />
    </div>
  );
}
