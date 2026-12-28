"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { AlertCircle, CheckCircle, Clock, Download, Loader2, Upload } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import RichContent from "./RichContent";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// Mirrors the same client-side computation used in the Certification/Course
// Builder's AssignmentEditor status strip, so what the student sees always
// matches what the instructor configured.
// The exact moment submissions close, in the student's own time zone.
export function formatDueDate(iso: string): string {
  return new Date(iso).toLocaleString("en-CA", { dateStyle: "long", timeStyle: "short" });
}

export function assignmentAvailability(lesson: any) {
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

/**
 * An assignment: instructions, availability window, grade/status banner,
 * attempt history, and the text + file submission form. Shared by both
 * players; the route adapter supplies where the submission and attempts
 * come from and which endpoint receives the submission.
 */
export default function AssignmentLesson({
  lesson, token, submission, attempts, submitUrl, onComplete, onInternalLesson,
}: {
  lesson: any;
  token: string;
  /** The latest submission, if any. */
  submission: any;
  /** Every attempt so far, oldest first. */
  attempts: any[];
  /** The route's own .../assignment/submit endpoint. */
  submitUrl: string;
  onComplete: () => void;
  onInternalLesson: (lessonId: string) => void;
}) {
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
        submitUrl,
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
          <RichContent
            body={lesson.content_body || lesson.description || ""}
            htmlClassName="text-sm text-slate-700 leading-relaxed [&_h1]:text-lg [&_h1]:font-bold [&_h1]:mb-2 [&_h1]:mt-1 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-2 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2 [&_li]:mb-0.5 [&_strong]:font-semibold"
            textClassName="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap"
            onInternalLesson={onInternalLesson}
          />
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
            Due: {formatDueDate(lesson.due_date)}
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
