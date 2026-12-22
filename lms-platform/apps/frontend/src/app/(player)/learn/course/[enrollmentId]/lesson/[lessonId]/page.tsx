"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { useState, useEffect, useRef } from "react";
import toast from "react-hot-toast";
import { CheckCircle, Download, ExternalLink, Loader2, XCircle, RotateCcw, Award, Upload, AlertCircle, Clock } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn, addTargetBlankToLinks, handleInternalLessonClick, handleSublessonClick } from "@/lib/utils";
import { enhanceSortingExercises, enableImageLightbox } from "@/lib/interactive-content";
import TableOfContents from "@/components/TableOfContents";
import LabPanel from "@/components/LabPanel";
import SublessonOverlay from "@/components/SublessonOverlay";
import { sanitizeHtml } from "@/lib/sanitize-html";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data ?? r);
}

function isHTML(text: string) {
  return (text ?? "").trim().startsWith("<");
}

function VideoLesson({ lesson }: { lesson: any }) {
  const isYouTube = lesson.video_url?.includes("youtube.com") || lesson.video_url?.includes("youtu.be");
  const isVimeo   = lesson.video_url?.includes("vimeo.com");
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
          isHTML(lesson.content_body)
            ? <div className="prose prose-slate prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }} />
            : <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap">{lesson.content_body}</p>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {lesson.video_url ? (
        <div className="aspect-video rounded-xl overflow-hidden bg-black shadow-lg">
          <video src={lesson.video_url} controls className="w-full h-full" />
        </div>
      ) : (
        <div className="aspect-video rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 text-sm">
          Video URL not configured
        </div>
      )}
      {lesson.content_body && (
        isHTML(lesson.content_body)
          ? <div className="prose prose-slate prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }} />
          : <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap">{lesson.content_body}</p>
      )}
    </div>
  );
}

function ReadingLesson({
  lesson, enrollmentId, token, onComplete, onOpenSublesson,
}: { lesson: any; enrollmentId?: string; token?: string; onComplete?: () => void; onOpenSublesson?: (id: string) => void }) {
  const router = useRouter();
  const contentRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!contentRef.current) return;
    const cleanupSorting = enhanceSortingExercises(contentRef.current);
    const cleanupLightbox = enableImageLightbox(contentRef.current);
    return () => { cleanupSorting(); cleanupLightbox(); };
  }, [lesson.content_body]);

  // SCORM packages carry a bridge script (injected at import time) that
  // implements window.API in-memory and reports out via postMessage, since
  // the SCO is hosted cross-origin on R2 and can't read window.parent.API
  // directly. Only messages from this exact iframe's contentWindow are
  // trusted — anything else on the page could otherwise spoof progress.
  useEffect(() => {
    if (!enrollmentId || !token) return;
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
          `/prep-courses/learn/${enrollmentId}/lesson/${lesson.id}/scorm-progress`,
          { completed, score, cmi_snapshot: cmi },
          token
        ).then(() => { if (completed) onComplete?.(); }).catch(() => {});
      }
    }
    window.addEventListener("message", onScormMessage);
    return () => window.removeEventListener("message", onScormMessage);
  }, [enrollmentId, lesson.id, token]);

  // "Preserve Original Design" imports point here instead of shipping
  // content_body — a real navigation (not innerHTML injection) so the
  // hosted course's own relative asset paths resolve correctly. Fills the
  // page's html-type container (the parent page skips the max-w-3xl reading
  // column for this case) rather than a 100vw viewport hack, which
  // overshoots/undershoots depending on the sidebar's open/collapsed width.
  // key={lesson.id} forces a fresh <iframe> DOM node per lesson rather than
  // React reusing one across switches — this branch has no `sandbox`
  // attribute so it doesn't hit the exact reused-node sandbox bug found in
  // the other four render sites (which do sandbox this iframe), but a
  // clean node per lesson is the safer default regardless.
  if (lesson.external_url) {
    return (
      <div key={lesson.id} style={{ width: "100%", height: "calc(100vh - 220px)" }}>
        <iframe key={lesson.id} ref={iframeRef} src={lesson.external_url} className="w-full h-full border-0" title={lesson.title} allow="fullscreen" />
      </div>
    );
  }

  const resources: any[] = lesson.resources ?? [];
  const hasLab = Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0;

  return (
    <div className="space-y-6">
      {lesson.content_body ? (
        isHTML(lesson.content_body)
          ? (
            <>
              <TableOfContents containerRef={contentRef} contentKey={lesson.content_body} />
              <div
                ref={contentRef}
                className="prose prose-slate prose-lg max-w-none"
                onClick={(e) => {
                  handleSublessonClick(e, (id) => onOpenSublesson?.(id));
                  if (enrollmentId) handleInternalLessonClick(e, (lessonId) => router.push(`/learn/course/${enrollmentId}/lesson/${lessonId}`));
                }}
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }}
              />
            </>
          )
          : <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{lesson.content_body}</p>
      ) : (
        <div className="p-8 bg-slate-50 rounded-xl text-slate-500 text-sm text-center">Content not available.</div>
      )}

      {hasLab && enrollmentId && token && (
        <LabPanel lesson={lesson} enrollmentId={enrollmentId} token={token} />
      )}

      {resources.length > 0 && (
        <div className="rounded-xl border border-slate-100 p-4">
          <p className="text-sm font-semibold text-navy-800 mb-3">Resources</p>
          <div className="space-y-2">
            {resources.map((r: any) => (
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
    </div>
  );
}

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

  return (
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
            </div>
          </div>
          <button onClick={reset} className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-700 transition-colors">
            <RotateCcw size={13} /> Retry
          </button>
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
}

// Mirrors the same client-side computation used in the professor/admin
// Course Builder's AssignmentEditor status strip, so what the student sees
// always matches what the instructor configured.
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
  lesson, enrollmentId, token, onComplete,
}: { lesson: any; enrollmentId: string; token: string; onComplete: () => void }) {
  const router = useRouter();
  const submission = lesson.submission;
  const attempts: any[] = lesson.submission_attempts ?? (submission ? [submission] : []);
  const resources: any[] = lesson.resources ?? [];
  const [textContent, setTextContent] = useState(submission?.text_content ?? "");
  type PendingFile = { url: string; name: string; size: number };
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
        `/prep-courses/learn/${enrollmentId}/lesson/${lesson.id}/assignment/submit`,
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
      {(lesson.content_body || lesson.description) && (
        <div className="p-5 bg-amber-50 border border-amber-100 rounded-xl">
          <p className="font-semibold text-amber-800 text-sm mb-2">Instructions</p>
          {(() => {
            const body: string = lesson.content_body || lesson.description || "";
            return isHTML(body) ? (
              <div
                className="text-sm text-slate-700 leading-relaxed"
                onClick={(e) => handleInternalLessonClick(e, (lessonId) => router.push(`/learn/course/${enrollmentId}/lesson/${lessonId}`))}
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(body)) }}
              />
            ) : (
              <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{body}</div>
            );
          })()}
        </div>
      )}

      {resources.length > 0 && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
          <p className="font-semibold text-slate-700 text-sm mb-2">Resources</p>
          <div className="space-y-1.5">
            {resources.map((r: any) => (
              <a key={r.id} href={r.url} target="_blank" rel="noreferrer"
                className="flex items-center gap-2 text-sm text-navy-700 hover:text-navy-900 hover:underline">
                <Download size={13} /> {r.title}
              </a>
            ))}
          </div>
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
          <AlertCircle size={14} /> Maximum submissions reached ({attemptsUsed}/{maxAttempts}) — awaiting review by your instructor
        </div>
      ) : submission ? (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700 flex items-center gap-2">
          <CheckCircle size={14} /> Submitted{submission.is_late ? " (late)" : ""} — awaiting review by your instructor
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
          {allowText && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-semibold text-slate-700">
                  Written Response <span className="text-slate-400 font-normal">{allowFileUpload ? "(optional if file attached)" : ""}</span>
                </label>
                {wordLimit != null && (
                  <span className={cn("text-xs font-medium tabular-nums", overLimit ? "text-red-600" : "text-slate-400")}>
                    {wordCount} / {wordLimit} words
                  </span>
                )}
              </div>
              <textarea
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Write your response here…"
                className={cn("w-full h-40 border border-slate-200 rounded-xl p-3 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-navy-200", overLimit && "border-red-400 focus:ring-red-300")}
              />
              {overLimit && (
                <p className="text-xs text-red-600 mt-1">
                  Over limit by {wordCount - wordLimit!} word{wordCount - wordLimit! !== 1 ? "s" : ""}. Please shorten your response.
                </p>
              )}
            </div>
          )}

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
                    <button onClick={() => setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))} className="text-xs text-red-500 hover:text-red-700 font-medium">
                      Remove
                    </button>
                  </div>
                ))}
                {pendingFiles.length < maxFiles && (
                  <label className={cn(
                    "flex flex-col items-center justify-center gap-2 h-24 border-2 border-dashed rounded-xl cursor-pointer transition-colors",
                    uploading ? "border-blue-300 bg-blue-50" : "border-slate-200 hover:border-navy-300 hover:bg-slate-50"
                  )}>
                    {uploading ? <Loader2 size={20} className="animate-spin text-blue-500" /> : <Upload size={20} className="text-slate-400" />}
                    <span className="text-sm text-slate-500">{uploading ? "Uploading…" : `Click to upload ${acceptedTypes.length ? acceptedTypes.join(", ") : "a file"}`}</span>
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
            className="w-full inline-flex items-center justify-center gap-2 bg-navy-900 hover:bg-navy-700 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
          >
            {submitting ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            {submission ? "Resubmit Assignment" : "Submit Assignment"}
          </button>
        </>
      )}
    </div>
  );
}

function DownloadLesson({ lesson }: { lesson: any }) {
  return (
    <div className="space-y-5">
      {lesson.content_body && (
        <div className="p-5 bg-slate-50 rounded-xl text-sm text-slate-700 leading-relaxed">
          {isHTML(lesson.content_body)
            ? <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }} />
            : lesson.content_body}
        </div>
      )}
      <div className="flex gap-3">
        {lesson.download_url && (
          <a href={lesson.download_url} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-2 bg-navy-900 text-white text-sm font-semibold px-5 py-2.5 rounded-xl hover:bg-navy-700 transition-colors">
            <Download size={15} /> Download File
          </a>
        )}
        {lesson.external_url && (
          <a href={lesson.external_url} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-2 border border-navy-900/20 text-navy-900 text-sm font-semibold px-5 py-2.5 rounded-xl hover:bg-navy-50 transition-colors">
            <ExternalLink size={15} /> Open Resource
          </a>
        )}
      </div>
    </div>
  );
}

export default function CoursePrepLessonPage() {
  const { enrollmentId, lessonId } = useParams<{ enrollmentId: string; lessonId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = useAuthStore((s) => s.accessToken)!;

  const { data: lesson, isLoading, mutate } = useSWR(
    token && enrollmentId && lessonId
      ? [`/prep-courses/learn/${enrollmentId}/lesson/${lessonId}`, token]
      : null,
    ([url, t]) => fetcher(url, t)
  );

  // Sublesson overlay — "Copy Sublesson link" in the admin builder produces
  // a ?sublesson=<id> deep link; this auto-opens it on load. savedScrollY
  // is what makes "Back to Lesson" return the student to exactly where they
  // were instead of the top of the page.
  const [openSublessonId, setOpenSublessonId] = useState<string | null>(null);
  const savedScrollY = useRef(0);

  useEffect(() => {
    const fromUrl = searchParams.get("sublesson");
    if (fromUrl) setOpenSublessonId(fromUrl);
    // Only ever auto-open once per page load — not on every searchParams
    // identity change, or closing the overlay would immediately reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: sublessonResp, isLoading: sublessonLoading, error: sublessonError } = useSWR(
    token && enrollmentId && lessonId && openSublessonId
      ? [`/prep-courses/learn/${enrollmentId}/lesson/${lessonId}/sublessons/${openSublessonId}`, token]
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

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-slate-300" />
      </div>
    );
  }

  if (!lesson) return null;

  // Preserve-mode ("Preserve Original Design") html lessons embed a whole
  // hosted course via iframe — full width, not the narrow reading column.
  const isFullBleed = lesson.type === "html" && lesson.external_url;

  return (
    <div className="p-8">
      {/* Breadcrumb */}
      <div className={cn("flex items-center gap-2 text-xs text-slate-400 mb-6", !isFullBleed && "max-w-3xl mx-auto")}>
        <Link href={`/learn/course/${enrollmentId}`} className="hover:text-navy-700 transition-colors">
          Course Overview
        </Link>
        <span>/</span>
        <span className="text-slate-600">{lesson.module_title}</span>
        <span>/</span>
        <span className="text-navy-900 font-medium">{lesson.title}</span>
      </div>

      {/* Lesson title */}
      <div className={cn("mb-6", !isFullBleed && "max-w-3xl mx-auto")}>
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 capitalize">
            {lesson.type}
          </span>
          {lesson.duration_minutes > 0 && (
            <span className="text-xs text-slate-400">{lesson.duration_minutes} min</span>
          )}
        </div>
        <h1 className="text-xl font-display font-black text-navy-900">{lesson.title}</h1>
      </div>

      {/* Lesson content */}
      <div className={cn("mb-8", !isFullBleed && "max-w-3xl mx-auto")}>
        {lesson.type === "video" && <VideoLesson lesson={lesson} />}
        {(lesson.type === "reading" || lesson.type === "html") && (
          <ReadingLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={() => mutate()} onOpenSublesson={openSublesson} />
        )}
        {lesson.type === "download" && <DownloadLesson lesson={lesson} />}
        {lesson.type === "assignment" && (
          <AssignmentLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={() => mutate()} />
        )}
        {lesson.type === "quiz" && (
          <QuizLesson lesson={lesson} enrollmentId={enrollmentId} token={token} onComplete={() => mutate()} />
        )}
        {!["video", "reading", "html", "download", "assignment", "quiz"].includes(lesson.type) && (
          lesson.content_body ? (
            isHTML(lesson.content_body)
              ? (
                <div
                  className="prose prose-slate max-w-none"
                  onClick={(e) => {
                    handleSublessonClick(e, (id) => openSublesson(id));
                    handleInternalLessonClick(e, (targetLessonId) => router.push(`/learn/course/${enrollmentId}/lesson/${targetLessonId}`));
                  }}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(lesson.content_body)) }}
                />
              )
              : <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{lesson.content_body}</p>
          ) : (
            <div className="p-8 bg-slate-50 rounded-xl text-slate-500 text-sm text-center">No content available for this lesson.</div>
          )
        )}
      </div>

      {/* Done indicator */}
      <div className={cn("flex items-center gap-2 text-sm text-emerald-600 font-medium p-4 bg-emerald-50 rounded-xl", !isFullBleed && "max-w-3xl mx-auto")}>
        <CheckCircle size={16} />
        You're viewing this lesson
      </div>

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
