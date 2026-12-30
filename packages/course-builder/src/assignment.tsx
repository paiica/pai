"use client";

import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import {
  Plus, Trash2, File, Eye, Save, Upload, Loader2, Code2, Copy,
} from "lucide-react";
import { cn } from "./utils";
import { api, updateLesson, getHtmlCodeEditor, RichTextEditor } from "./adapter";
import { sanitizeHtml } from "./sanitize-html";
import { CleaningNotice, toastSaved } from "./cleaning-notice";
import { LessonResourcesEditor } from "./lesson-resources";
import { ACCEPTED_FILE_TYPE_OPTIONS, type BuilderLesson, type LessonPaths, type RubricRow } from "./types";

// ─── Assignment Editor ────────────────────────────────────────────────────────

// Small labeled toggle switch, shared across the settings sections below.
export function ToggleRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <div>
        <p className="text-sm font-medium text-slate-700">{label}</p>
        {hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={cn("relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none flex-shrink-0", checked ? "bg-amber-500" : "bg-slate-300")}
      >
        <span className={cn("inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform", checked ? "translate-x-6" : "translate-x-1")} />
      </button>
    </div>
  );
}

// Due date = a date plus an optional time of day. With no time it closes
// at 11:59 PM (the admin's local time) on that date. Older lessons saved a
// bare date, stored as midnight UTC: those load back as that date with no
// time, so the editor shows the day the admin originally picked.
export const DEFAULT_DUE_TIME = "23:59";

export function splitDueDate(iso?: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: "", time: "" };
  if (/T00:00:00(\.000)?Z$/.test(iso)) return { date: iso.slice(0, 10), time: "" };
  const local = toLocalDatetimeInput(iso);
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function joinDueDate(date: string, time: string): string | null {
  if (!date) return null;
  const d = new Date(`${date}T${time || DEFAULT_DUE_TIME}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The exact moment it closes, in the viewer's time zone. */
export function formatDueDate(iso?: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export function toLocalDatetimeInput(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Computed client-side from the same settings the admin is editing — mirrors
// exactly what the student will see (see the student player's availability logic).
export function assignmentStatus(l: {
  accept_submissions?: boolean; available_from?: string | null; due_date?: string | null;
  allow_late_submissions?: boolean; late_submission_deadline?: string | null;
}) {
  const now = new Date();
  if (l.accept_submissions === false) return { label: "Submissions Currently Disabled", color: "bg-red-50 text-red-700 border-red-200" };
  if (l.available_from && now < new Date(l.available_from)) return { label: "Not Yet Open", color: "bg-slate-100 text-slate-600 border-slate-200" };
  if (l.due_date && now > new Date(l.due_date)) {
    if (l.allow_late_submissions && (!l.late_submission_deadline || now <= new Date(l.late_submission_deadline))) {
      return { label: "Late Submission Period", color: "bg-amber-50 text-amber-700 border-amber-200" };
    }
    return { label: "Submission Period Closed", color: "bg-slate-100 text-slate-600 border-slate-200" };
  }
  return { label: "Accepting Submissions", color: "bg-emerald-50 text-emerald-700 border-emerald-200" };
}

export function AssignmentEditor({ lesson, paths, token, onSaved }: { lesson: BuilderLesson; paths: LessonPaths; token: string; onSaved: () => void }) {
  const HtmlCodeEditor = getHtmlCodeEditor();
  const [desc, setDesc] = useState(lesson.content ?? "");
  const [maxScore, setMaxScore] = useState(lesson.max_score ?? 100);
  const [dueDate, setDueDate] = useState(splitDueDate(lesson.due_date).date);
  const [dueTime, setDueTime] = useState(splitDueDate(lesson.due_date).time);
  const [allowText, setAllowText] = useState(lesson.allow_text_response ?? true);
  const [wordLimit, setWordLimit] = useState<number | "">(lesson.text_word_limit ?? "");
  const [saving, setSaving] = useState(false);
  const [htmlMode, setHtmlMode] = useState(() => (lesson.content ?? "").trim().startsWith("<"));
  const [preview, setPreview] = useState(false);

  // Availability
  const [availableFrom, setAvailableFrom] = useState(toLocalDatetimeInput(lesson.available_from));
  const [acceptSubmissions, setAcceptSubmissions] = useState(lesson.accept_submissions ?? true);
  const [allowLate, setAllowLate] = useState(lesson.allow_late_submissions ?? false);
  const [lateDeadline, setLateDeadline] = useState(toLocalDatetimeInput(lesson.late_submission_deadline));
  const [latePenaltyType, setLatePenaltyType] = useState<"none" | "percentage" | "points">(lesson.late_penalty_type ?? "none");
  const [latePenaltyValue, setLatePenaltyValue] = useState<number | "">(lesson.late_penalty_value ?? "");

  // Submission
  const [allowFileUpload, setAllowFileUpload] = useState(lesson.allow_file_upload ?? true);
  const [maxFiles, setMaxFiles] = useState(lesson.max_files ?? 1);
  const [acceptedTypes, setAcceptedTypes] = useState<string[]>(lesson.accepted_file_types ?? []);
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(lesson.max_file_size_mb ?? 10);

  // Attempts (reuses the Lesson.max_attempts field already built for quizzes)
  const [maxAttempts, setMaxAttempts] = useState(lesson.max_attempts ?? 1);

  // Rubric — simple reference list shown while grading, not auto-summed
  const [rubric, setRubric] = useState<RubricRow[]>(lesson.rubric_json ?? []);

  const [duplicating, setDuplicating] = useState(false);

  useEffect(() => {
    setDesc(lesson.content ?? "");
    setMaxScore(lesson.max_score ?? 100);
    setDueDate(splitDueDate(lesson.due_date).date); setDueTime(splitDueDate(lesson.due_date).time);
    setAllowText(lesson.allow_text_response ?? true);
    setWordLimit(lesson.text_word_limit ?? "");
    setHtmlMode((lesson.content ?? "").trim().startsWith("<"));
    setPreview(false);
    setAvailableFrom(toLocalDatetimeInput(lesson.available_from));
    setAcceptSubmissions(lesson.accept_submissions ?? true);
    setAllowLate(lesson.allow_late_submissions ?? false);
    setLateDeadline(toLocalDatetimeInput(lesson.late_submission_deadline));
    setLatePenaltyType(lesson.late_penalty_type ?? "none");
    setLatePenaltyValue(lesson.late_penalty_value ?? "");
    setAllowFileUpload(lesson.allow_file_upload ?? true);
    setMaxFiles(lesson.max_files ?? 1);
    setAcceptedTypes(lesson.accepted_file_types ?? []);
    setMaxFileSizeMb(lesson.max_file_size_mb ?? 10);
    setMaxAttempts(lesson.max_attempts ?? 1);
    setRubric(lesson.rubric_json ?? []);
  }, [lesson.id]);

  async function save() {
    setSaving(true);
    try {
      await updateLesson(paths, {
        content_body: desc,
        max_score: maxScore,
        due_date: joinDueDate(dueDate, dueTime),
        allow_text_response: allowText,
        text_word_limit: wordLimit !== "" ? Number(wordLimit) : null,
        available_from: availableFrom ? new Date(availableFrom).toISOString() : null,
        accept_submissions: acceptSubmissions,
        allow_late_submissions: allowLate,
        late_submission_deadline: allowLate && lateDeadline ? new Date(lateDeadline).toISOString() : null,
        late_penalty_type: latePenaltyType === "none" ? null : latePenaltyType,
        late_penalty_value: latePenaltyType !== "none" && latePenaltyValue !== "" ? Number(latePenaltyValue) : null,
        allow_file_upload: allowFileUpload,
        max_files: maxFiles,
        accepted_file_types: acceptedTypes,
        max_file_size_mb: maxFileSizeMb,
        max_attempts: maxAttempts,
        rubric_json: rubric.length ? rubric : null,
      }, token);
      toastSaved(desc); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  async function duplicate() {
    setDuplicating(true);
    try {
      await api.post(`${paths.lessonRoot}/duplicate`, {}, token);
      toast.success("Assignment duplicated as a draft");
      onSaved();
    } catch { toast.error("Failed to duplicate"); }
    finally { setDuplicating(false); }
  }

  const status = assignmentStatus({ accept_submissions: acceptSubmissions, available_from: availableFrom, due_date: joinDueDate(dueDate, dueTime), allow_late_submissions: allowLate, late_submission_deadline: lateDeadline });

  return (
    <div className="space-y-5">
      {/* Status summary strip */}
      <div className={cn("flex items-center justify-between gap-3 flex-wrap px-4 py-3 rounded-xl border text-xs", status.color)}>
        <span className="font-semibold">{status.label}</span>
        <div className="flex items-center gap-3 text-[11px] opacity-80">
          {dueDate && <span>Due {formatDueDate(joinDueDate(dueDate, dueTime))}</span>}
          {allowLate && lateDeadline && <span>Late until {new Date(lateDeadline).toLocaleDateString()}</span>}
          <span>{maxAttempts} attempt{maxAttempts !== 1 ? "s" : ""}</span>
          <span>Max {maxScore}</span>
        </div>
      </div>

      <div>
        {/* Header row */}
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Assignment Instructions</label>
          <div className="flex items-center gap-1">
            {htmlMode && (
              <button
                type="button"
                onClick={() => setPreview((v) => !v)}
                className={cn(
                  "flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors",
                  preview ? "bg-navy-100 text-navy-700" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                )}
              >
                <Eye size={11} /> {preview ? "Editor" : "Preview"}
              </button>
            )}
            <button
              type="button"
              onClick={() => { setHtmlMode((v) => !v); setPreview(false); }}
              className={cn(
                "flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors",
                htmlMode ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
              )}
            >
              <Code2 size={11} /> {htmlMode ? "HTML" : "Rich Text"}
            </button>
          </div>
        </div>

        {/* Editor */}
        {htmlMode ? (
          preview ? (
            <div
              className="relative min-h-[180px] rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 leading-relaxed
                [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-3 [&_h1]:mt-2
                [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-4
                [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-3
                [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-3
                [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-3 [&_li]:mb-1
                [&_strong]:font-semibold [&_a]:text-navy-600 [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(desc) }}
            />
          ) : HtmlCodeEditor ? (
            <div className="rounded-xl overflow-hidden border border-slate-200">
              <HtmlCodeEditor height={260} value={desc} onChange={setDesc} />
            </div>
          ) : (
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              className="w-full h-64 font-mono text-sm border border-slate-200 rounded-xl p-4 resize-none focus:outline-none focus:ring-2 focus:ring-amber-200 bg-slate-950 text-emerald-400"
              placeholder={"<h2>Instructions</h2>\n<p>Describe what students need to do…</p>"}
              spellCheck={false}
            />
          )
        ) : (
          <RichTextEditor value={desc} onChange={setDesc} placeholder="Describe what students need to do…" minHeight={200} token={token} />
        )}
        <p className="text-[11px] text-slate-400 mt-1">
          {htmlMode
            ? "HTML mode — use <h2>, <p>, <ul>, <ol>, <li>, <strong> tags for rich formatting."
            : "Rich text — headings, bold/italic, lists, links. Switch to HTML for full control."}
        </p>
        <CleaningNotice html={desc} className="mt-2" />
      </div>

      {/* ── Availability ─────────────────────────────────────────────── */}
      <div>
        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Availability</p>
        <div className="grid grid-cols-2 gap-4 mb-3">
          <div>
            <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Start Date</label>
            <input type="datetime-local" value={availableFrom} onChange={e => setAvailableFrom(e.target.value)} className="input-base text-sm" />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Due Date</label>
            <div className="flex gap-2">
              <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className="input-base text-sm flex-1 min-w-0" />
              <input type="time" value={dueTime} onChange={e => setDueTime(e.target.value)} disabled={!dueDate} aria-label="Due time" className="input-base text-sm w-28 disabled:opacity-50" />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Time is optional. Without one, it closes at 11:59 PM.</p>
          </div>
        </div>
        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
          <ToggleRow label="Accept Submissions" hint="Manual override — independent of the dates above" checked={acceptSubmissions} onChange={setAcceptSubmissions} />
          <ToggleRow label="Allow Late Submissions" hint="Let students submit after the due date" checked={allowLate} onChange={setAllowLate} />
          {allowLate && (
            <div className="px-4 py-3 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Late Submission Deadline</label>
                <input type="datetime-local" value={lateDeadline} onChange={e => setLateDeadline(e.target.value)} className="input-base text-sm" />
                <p className="text-[11px] text-slate-400 mt-1">Leave blank to allow late submissions indefinitely.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Late Penalty</label>
                  <select value={latePenaltyType} onChange={e => setLatePenaltyType(e.target.value as any)} className="input-base text-sm">
                    <option value="none">No penalty</option>
                    <option value="percentage">Percentage per day</option>
                    <option value="points">Points per day</option>
                  </select>
                </div>
                {latePenaltyType !== "none" && (
                  <div>
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">
                      {latePenaltyType === "percentage" ? "% per day" : "Points per day"}
                    </label>
                    <input type="number" min={0} value={latePenaltyValue} onChange={e => setLatePenaltyValue(e.target.value === "" ? "" : +e.target.value)} className="input-base text-sm" />
                  </div>
                )}
              </div>
              {latePenaltyType !== "none" && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                  This penalty is shown as a reminder to whoever grades this assignment — it is not automatically subtracted from the grade entered.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Submission ────────────────────────────────────────────────── */}
      <div>
        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Submission</p>
        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
          <ToggleRow label="Written Response Box" hint="Show a text field for students to type their answer" checked={allowText} onChange={setAllowText} />
          {allowText && (
            <div className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-700">Word Limit</p>
                <p className="text-xs text-slate-500">Leave blank for no limit</p>
              </div>
              <input
                type="number" min={1} value={wordLimit}
                onChange={e => setWordLimit(e.target.value === "" ? "" : +e.target.value)}
                placeholder="e.g. 500" className="input-base text-sm w-28 text-right"
              />
            </div>
          )}
          <ToggleRow label="File Upload" hint="Students can attach one or more files" checked={allowFileUpload} onChange={setAllowFileUpload} />
          {allowFileUpload && (
            <div className="px-4 py-3 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Max Files</label>
                  <input type="number" min={1} max={10} value={maxFiles} onChange={e => setMaxFiles(+e.target.value)} className="input-base text-sm" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Max File Size (MB)</label>
                  <input type="number" min={1} value={maxFileSizeMb} onChange={e => setMaxFileSizeMb(+e.target.value)} className="input-base text-sm" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Accepted File Types</label>
                <p className="text-[11px] text-slate-400 mb-2">Leave all unchecked to accept the platform's default document types.</p>
                <div className="flex flex-wrap gap-1.5">
                  {ACCEPTED_FILE_TYPE_OPTIONS.map(({ ext, label }) => {
                    const checked = acceptedTypes.includes(ext);
                    return (
                      <button
                        key={ext} type="button"
                        onClick={() => setAcceptedTypes((prev) => checked ? prev.filter((t) => t !== ext) : [...prev, ext])}
                        className={cn(
                          "text-[11px] font-medium px-2.5 py-1.5 rounded-lg border transition-colors",
                          checked ? "bg-amber-100 border-amber-300 text-amber-800" : "bg-white border-slate-200 text-slate-500 hover:border-slate-300"
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Attempts ──────────────────────────────────────────────────── */}
      <div>
        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Attempts</p>
        <div className="max-w-xs">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Attempts Allowed</label>
          <select value={maxAttempts} onChange={e => setMaxAttempts(+e.target.value)} className="input-base text-sm">
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            <option value={999}>Unlimited</option>
          </select>
          <p className="text-[11px] text-slate-400 mt-1">
            {maxAttempts > 1 ? "Students can resubmit a new version until they use up their attempts." : "Students get one submission — no resubmission."}
          </p>
        </div>
      </div>

      {/* ── Grading ───────────────────────────────────────────────────── */}
      <div>
        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Grading</p>
        <div className="max-w-xs mb-3">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Max Score</label>
          <input type="number" min={1} value={maxScore} onChange={e => setMaxScore(+e.target.value)} className="input-base text-sm" />
        </div>
        <RubricEditor rubric={rubric} onChange={setRubric} />
      </div>

      <div className="flex items-center gap-2">
        <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
        </button>
        <button onClick={duplicate} disabled={duplicating} className="btn-outline !py-2 !px-4 !text-xs disabled:opacity-60">
          {duplicating ? <Loader2 size={12} className="animate-spin" /> : <Copy size={12} />} Duplicate
        </button>
      </div>

      {/* ── Resources ─────────────────────────────────────────────────── */}
      <div>
        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Resources</p>
        <LessonResourcesEditor lessonRoot={paths.lessonRoot} token={token} />
      </div>
    </div>
  );
}

export function RubricEditor({ rubric, onChange }: { rubric: RubricRow[]; onChange: (r: RubricRow[]) => void }) {
  function update(i: number, patch: Partial<{ criterion: string; description?: string; points: number }>) {
    onChange(rubric.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  }
  const total = rubric.reduce((sum, r) => sum + (r.points || 0), 0);
  return (
    <div className="border border-slate-200 rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-600">Rubric <span className="text-slate-400 font-normal">(optional — shown as a reference while grading)</span></p>
        {rubric.length > 0 && <span className="text-[11px] text-slate-400">{total} pts total</span>}
      </div>
      {rubric.map((r, i) => (
        <div key={i} className="flex items-start gap-2 bg-slate-50 rounded-lg p-2">
          <div className="flex-1 space-y-1">
            <input
              value={r.criterion} onChange={e => update(i, { criterion: e.target.value })}
              placeholder="Criterion (e.g. Analysis)" className="input-base !py-1.5 text-sm w-full"
            />
            <input
              value={r.description ?? ""} onChange={e => update(i, { description: e.target.value })}
              placeholder="Description (optional)" className="input-base !py-1.5 text-xs w-full"
            />
          </div>
          <input
            type="number" min={0} value={r.points} onChange={e => update(i, { points: +e.target.value })}
            className="input-base !py-1.5 text-sm w-20 text-right flex-shrink-0"
          />
          <button type="button" onClick={() => onChange(rubric.filter((_, idx) => idx !== i))} className="text-red-400 hover:text-red-600 flex-shrink-0 mt-1.5">
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...rubric, { criterion: "", description: "", points: 10 }])}
        className="btn-outline !py-1.5 !px-3 !text-xs w-full"
      >
        <Plus size={12} /> Add Criterion
      </button>
    </div>
  );
}

