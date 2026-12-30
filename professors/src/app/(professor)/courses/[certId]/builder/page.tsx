"use client";

import { useState, useEffect, useRef, useMemo, useId } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Plus, Trash2, Edit3, Check, Video, FileText, HelpCircle,
  File, Link2, Download, Eye, EyeOff, X, ChevronDown, ChevronRight, ChevronUp,
  Save, Upload, GripVertical, BookOpen, Search, Loader2,
  ArrowLeft, ArrowRight, CheckCircle, FileQuestion, Code2, Layers,
  Sparkles, RotateCcw, Paperclip, PanelLeftClose, PanelLeft,
  Bold, Italic, List, ListOrdered,
  Type, Image as ImageIcon, Columns, Milestone, ListChecks, Shuffle, Minus, LayoutGrid, Info,
  Copy, Clock, AlertCircle, CheckCircle2, Ban,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import ImportContentButton from "@/components/ImportContentButton";
import { enhanceSortingExercises } from "@/lib/interactive-content";
import { sanitizeHtml } from "@/lib/sanitize-html";
import "@/lib/course-builder-setup";
import {
  VideoEditor, QuizEditor, HtmlEditor, AssignmentEditor, LessonSettings, type LessonPaths, type QuizQuestion,
  LessonTypeOptions, assessmentKindLabel, lessonFieldsFromPicker,
  CleaningNotice, CleaningMark, toastSaved,
} from "@paii/course-builder";
import { useConfirm } from "@/components/ConfirmDialog";

function profLessonPaths(lessonId: string): LessonPaths {
  return {
    lesson: `/prof/courses/lessons/${lessonId}`,
    lessonRoot: `/prof/courses/lessons/${lessonId}`,
    updateMethod: "put",
  };
}

const RichTextEditor = dynamic(
  () => import("@/components/RichTextEditor"),
  { ssr: false, loading: () => <div className="h-72 bg-slate-50 animate-pulse rounded-xl" /> }
);

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// Wraps a dangerouslySetInnerHTML render with the click-to-categorize sorting
// enhancer (accordion/tabs/flashcards need no JS — this is only for sorting).
function ReadingContent({ html, className }: { html: string; className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    return enhanceSortingExercises(ref.current);
  }, [html]);
  return <div ref={ref} className={`relative ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data);
}

// ─── Types ───────────────────────────────────────────────────────────────────

type Lesson = {
  id: string; module_id: string; title: string; type: string; description?: string;
  content?: string; video_url?: string; download_url?: string; allow_download?: boolean;
  external_url?: string; is_published: boolean; duration_minutes: number; order_index: number;
  passing_score?: number; max_attempts?: number; max_score?: number; due_date?: string;
  allow_text_response?: boolean; text_word_limit?: number;
  blocks_json?: any[] | null;
  lab_cells_json?: LabCell[] | null;
  // Assignment availability/submission settings
  available_from?: string | null;
  accept_submissions?: boolean;
  allow_late_submissions?: boolean;
  late_submission_deadline?: string | null;
  late_penalty_type?: "none" | "percentage" | "points" | null;
  late_penalty_value?: number | null;
  allow_file_upload?: boolean;
  max_files?: number;
  accepted_file_types?: string[];
  max_file_size_mb?: number;
  rubric_json?: { criterion: string; description?: string; points: number }[] | null;
};

type LabCell = { type: "markdown" | "code"; content: string; runnable?: boolean; skip_reason?: string };

type Module = { id: string; title: string; description?: string; is_published: boolean; order_index: number; lessons: Lesson[] };

type CourseDocument = {
  id: string;
  title: string;
  file_url: string;
  file_name?: string;
};

type CourseContent = {
  overview_headline?: string;
  overview_body?: string;
  learning_outcomes?: string[];
  how_it_works_headline?: string;
  how_it_works_steps?: { title: string; description: string }[];
  training_exam_prep_headline?: string;
  training_exam_prep_body?: string;
  training_exam_prep_items?: string[];
  related_course_slugs?: string[];
};

const LESSON_ICONS: Record<string, React.ElementType> = {
  video: Video, reading: FileText, quiz: HelpCircle,
  assignment: File, download: Download, live_session: Link2, html: FileQuestion,
};
const LESSON_COLORS: Record<string, string> = {
  video: "text-blue-600 bg-blue-50", reading: "text-emerald-600 bg-emerald-50",
  quiz: "text-purple-600 bg-purple-50", assignment: "text-amber-600 bg-amber-50",
  download: "text-slate-600 bg-slate-100", live_session: "text-rose-600 bg-rose-50",
  html: "text-orange-600 bg-orange-50",
};
const LESSON_TYPE_LABEL: Record<string, string> = {
  video: "Video", reading: "Reading", quiz: "Quiz",
  assignment: "Assignment", download: "Download / PDF", live_session: "Live Session", html: "HTML Page",
};
const LESSON_TYPE_OPTIONS = ["reading", "video", "html", "download", "quiz", "assignment", "live_session"];

const LEVELS = ["beginner", "intermediate", "advanced"] as const;
const STATUSES = ["draft", "active", "archived"] as const;

function Field({ label, value, onChange, textarea = false, type = "text", placeholder = "" }: {
  label: string; value: string; onChange: (v: string) => void; textarea?: boolean; type?: string; placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</label>
      {textarea ? (
        <textarea className="input-base h-24 resize-none" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      ) : (
        <input className="input-base" type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      )}
    </div>
  );
}

// ─── Overview tab ─────────────────────────────────────────────────────────────

function OverviewTab({ course, courseId, token, onSaved }: { course: any; courseId: string; token: string; onSaved: () => void }) {
  const fieldId = useId();
  const [form, setForm] = useState({
    title: course.title ?? "",
    subtitle: course.subtitle ?? "",
    description: course.description ?? "",
    level: (course.level ?? "beginner") as typeof LEVELS[number],
    status: (course.status ?? "draft") as typeof STATUSES[number],
    duration_hours: String(course.duration_hours ?? 0),
    price: String(course.price ?? 0),
    pdu_value: String(course.pdu_value ?? 0),
    passing_score: String(course.passing_score ?? 70),
  });
  const [saving, setSaving] = useState(false);

  const { data: allCoursesRaw } = useSWR(
    ["/prep-courses", token],
    ([url, t]) => fetcher(url, t),
  );
  const allCourses: any[] = (Array.isArray(allCoursesRaw) ? allCoursesRaw : []).filter((c: any) => c.id !== courseId);

  const { data: prereqsRaw, mutate: mutatePrereqs } = useSWR(
    token && courseId ? [`/prof/courses/${courseId}/prerequisites`, token] : null,
    ([url, t]) => fetcher(url, t),
  );
  const [prerequisiteCourseIds, setPrerequisiteCourseIds] = useState<string[]>([]);
  const [corequisiteCourseIds, setCorequisiteCourseIds] = useState<string[]>([]);
  const [savingPrereqs, setSavingPrereqs] = useState(false);

  useEffect(() => {
    const rows: any[] = Array.isArray(prereqsRaw) ? prereqsRaw : [];
    setPrerequisiteCourseIds(rows.filter((r) => r.type === "prerequisite").map((r) => r.prerequisite_course_id));
    setCorequisiteCourseIds(rows.filter((r) => r.type === "corequisite").map((r) => r.prerequisite_course_id));
  }, [prereqsRaw]);

  async function savePrerequisites() {
    setSavingPrereqs(true);
    try {
      const prerequisites = [
        ...prerequisiteCourseIds.map((course_id) => ({ course_id, type: "prerequisite" as const })),
        ...corequisiteCourseIds.map((course_id) => ({ course_id, type: "corequisite" as const })),
      ];
      await api.put(`/prof/courses/${courseId}/prerequisites`, { prerequisites }, token);
      toast.success("Prerequisites saved!");
      mutatePrereqs();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save prerequisites");
    } finally {
      setSavingPrereqs(false);
    }
  }

  function set(k: string, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) { toast.error("Title is required."); return; }
    setSaving(true);
    try {
      await api.put(`/prof/courses/${courseId}`, {
        title: form.title,
        subtitle: form.subtitle || undefined,
        description: form.description || undefined,
        level: form.level,
        status: form.status,
        duration_hours: parseFloat(form.duration_hours) || 0,
        price: parseFloat(form.price) || 0,
        pdu_value: parseFloat(form.pdu_value) || 0,
        passing_score: parseInt(form.passing_score, 10) || 70,
      }, token);
      toast.success("Course updated!");
      onSaved();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update course");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5 max-w-2xl">
      <div className="card p-5 space-y-4">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Identity</p>
        <Field label="Title" value={form.title} onChange={(v) => set("title", v)} placeholder="AI Fundamentals for Professionals" />
        <Field label="Subtitle" value={form.subtitle} onChange={(v) => set("subtitle", v)} placeholder="Short tagline for the course card" />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${fieldId}-level`} className="block text-xs font-semibold text-slate-600 mb-1.5">Level</label>
            <select id={`${fieldId}-level`} className="input-base" value={form.level} onChange={(e) => set("level", e.target.value)}>
              {LEVELS.map((l) => <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${fieldId}-status`} className="block text-xs font-semibold text-slate-600 mb-1.5">Status</label>
            <select id={`${fieldId}-status`} className="input-base" value={form.status} onChange={(e) => set("status", e.target.value)}>
              {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="card p-5 space-y-4">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Content</p>
        <Field label="Description" value={form.description} onChange={(v) => set("description", v)} textarea placeholder="What students will learn in this course…" />
      </div>

      <div className="card p-5 space-y-4">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Settings</p>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Duration (hours)" value={form.duration_hours} onChange={(v) => set("duration_hours", v)} type="number" placeholder="8" />
          <Field label="Price (USD)" value={form.price} onChange={(v) => set("price", v)} type="number" placeholder="99.00" />
          <Field label="PDU Value" value={form.pdu_value} onChange={(v) => set("pdu_value", v)} type="number" placeholder="1.0" />
          <Field label="Passing Score (%)" value={form.passing_score} onChange={(v) => set("passing_score", v)} type="number" placeholder="70" />
        </div>
        <p className="text-[11px] text-slate-400">Minimum average assignment grade to earn this course's completion certificate.</p>
      </div>

      <button type="submit" disabled={saving} className="btn-primary !py-2.5 !px-6 !text-sm disabled:opacity-60">
        {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save Changes
      </button>

      {allCourses.length > 0 && (
        <div className="card p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Prerequisites &amp; Co-requisites</p>
              <p className="text-[11px] text-slate-400 mt-1">
                Prerequisites must be completed before a student can enroll in this course. Co-requisites are shown
                as recommended alongside it but aren't enforced.
              </p>
            </div>
            <button
              type="button"
              onClick={savePrerequisites}
              disabled={savingPrereqs}
              className="btn-outline !py-1.5 !px-3 !text-xs flex items-center gap-1.5 flex-shrink-0"
            >
              {savingPrereqs ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-2">Prerequisites</p>
              <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                {allCourses.map((c: any) => (
                  <label key={c.id} className="flex items-center gap-2.5 cursor-pointer p-1.5 rounded-lg hover:bg-slate-50 transition-colors">
                    <input
                      type="checkbox"
                      checked={prerequisiteCourseIds.includes(c.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setPrerequisiteCourseIds((prev) => [...prev, c.id]);
                          setCorequisiteCourseIds((prev) => prev.filter((id) => id !== c.id));
                        } else {
                          setPrerequisiteCourseIds((prev) => prev.filter((id) => id !== c.id));
                        }
                      }}
                      className="rounded border-slate-300 text-navy-700 focus:ring-navy-500"
                    />
                    <span className="text-sm text-slate-700 truncate">{c.title}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-2">Co-requisites</p>
              <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                {allCourses.map((c: any) => (
                  <label key={c.id} className="flex items-center gap-2.5 cursor-pointer p-1.5 rounded-lg hover:bg-slate-50 transition-colors">
                    <input
                      type="checkbox"
                      checked={corequisiteCourseIds.includes(c.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setCorequisiteCourseIds((prev) => [...prev, c.id]);
                          setPrerequisiteCourseIds((prev) => prev.filter((id) => id !== c.id));
                        } else {
                          setCorequisiteCourseIds((prev) => prev.filter((id) => id !== c.id));
                        }
                      }}
                      className="rounded border-slate-300 text-navy-700 focus:ring-navy-500"
                    />
                    <span className="text-sm text-slate-700 truncate">{c.title}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}

// ─── Content tab ──────────────────────────────────────────────────────────────

function ContentTab({ course, courseId, token, onSaved }: { course: any; courseId: string; token: string; onSaved: () => void }) {
  const c: CourseContent = course.content ?? {};
  const [form, setForm] = useState<CourseContent>({
    overview_headline: c.overview_headline ?? "",
    overview_body: c.overview_body ?? "",
    learning_outcomes: c.learning_outcomes ?? [],
    how_it_works_headline: c.how_it_works_headline ?? "",
    how_it_works_steps: c.how_it_works_steps ?? [],
    training_exam_prep_headline: c.training_exam_prep_headline ?? "",
    training_exam_prep_body: c.training_exam_prep_body ?? "",
    training_exam_prep_items: c.training_exam_prep_items ?? [],
    related_course_slugs: c.related_course_slugs ?? [],
  });
  const [saving, setSaving] = useState(false);

  function setField(k: keyof CourseContent, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put(`/prof/courses/${courseId}`, { content: form }, token);
      toast.success("Course content updated!");
      onSaved();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update content");
    } finally {
      setSaving(false);
    }
  }

  function addOutcome() {
    setForm((f) => ({ ...f, learning_outcomes: [...(f.learning_outcomes ?? []), ""] }));
  }
  function updateOutcome(i: number, v: string) {
    setForm((f) => ({ ...f, learning_outcomes: (f.learning_outcomes ?? []).map((o, idx) => idx === i ? v : o) }));
  }
  function removeOutcome(i: number) {
    setForm((f) => ({ ...f, learning_outcomes: (f.learning_outcomes ?? []).filter((_, idx) => idx !== i) }));
  }

  function addStep() {
    setForm((f) => ({ ...f, how_it_works_steps: [...(f.how_it_works_steps ?? []), { title: "", description: "" }] }));
  }
  function updateStep(i: number, key: "title" | "description", v: string) {
    setForm((f) => ({ ...f, how_it_works_steps: (f.how_it_works_steps ?? []).map((s, idx) => idx === i ? { ...s, [key]: v } : s) }));
  }
  function removeStep(i: number) {
    setForm((f) => ({ ...f, how_it_works_steps: (f.how_it_works_steps ?? []).filter((_, idx) => idx !== i) }));
  }

  function addItem() {
    setForm((f) => ({ ...f, training_exam_prep_items: [...(f.training_exam_prep_items ?? []), ""] }));
  }
  function updateItem(i: number, v: string) {
    setForm((f) => ({ ...f, training_exam_prep_items: (f.training_exam_prep_items ?? []).map((it, idx) => idx === i ? v : it) }));
  }
  function removeItem(i: number) {
    setForm((f) => ({ ...f, training_exam_prep_items: (f.training_exam_prep_items ?? []).filter((_, idx) => idx !== i) }));
  }

  return (
    <form onSubmit={save} className="space-y-5 max-w-2xl">
      <div className="card p-5 space-y-4">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Overview</p>
        <Field label="Headline" value={form.overview_headline ?? ""} onChange={(v) => setField("overview_headline", v)} placeholder="What is this course about?" />
        <Field label="Body" value={form.overview_body ?? ""} onChange={(v) => setField("overview_body", v)} textarea placeholder="Detailed overview of the course…" />
      </div>

      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">What You'll Learn</p>
          <button type="button" onClick={addOutcome} className="btn-outline !py-1 !px-2.5 !text-xs flex items-center gap-1"><Plus size={12} /> Add</button>
        </div>
        {(form.learning_outcomes ?? []).length === 0 ? (
          <p className="text-xs text-slate-400">No learning outcomes yet.</p>
        ) : (
          <div className="space-y-2">
            {(form.learning_outcomes ?? []).map((o, i) => (
              <div key={i} className="flex items-start gap-2">
                <input className="input-base text-sm flex-1" value={o} onChange={(e) => updateOutcome(i, e.target.value)} placeholder="e.g., Understand core AI concepts" />
                <button type="button" onClick={() => removeOutcome(i)} className="text-red-500 hover:text-red-700 mt-1.5"><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card p-5 space-y-4">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">How It Works</p>
        <Field label="Headline" value={form.how_it_works_headline ?? ""} onChange={(v) => setField("how_it_works_headline", v)} placeholder="How the course is structured" />
        <div className="flex items-center justify-between">
          <label className="block text-xs font-semibold text-slate-600">Steps</label>
          <button type="button" onClick={addStep} className="btn-outline !py-1 !px-2.5 !text-xs flex items-center gap-1"><Plus size={12} /> Add Step</button>
        </div>
        {(form.how_it_works_steps ?? []).length === 0 ? (
          <p className="text-xs text-slate-400">No steps yet.</p>
        ) : (
          <div className="space-y-3">
            {(form.how_it_works_steps ?? []).map((s, i) => (
              <div key={i} className="p-3 bg-slate-50 rounded-lg space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">Step {i + 1}</span>
                  <button type="button" onClick={() => removeStep(i)} className="text-red-500 hover:text-red-700 ml-auto"><Trash2 size={12} /></button>
                </div>
                <input className="input-base text-sm" value={s.title} onChange={(e) => updateStep(i, "title", e.target.value)} placeholder="Step title" />
                <textarea className="input-base text-sm h-16 resize-none" value={s.description} onChange={(e) => updateStep(i, "description", e.target.value)} placeholder="Step description" />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card p-5 space-y-4">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Training &amp; Exam Prep</p>
        <Field label="Headline" value={form.training_exam_prep_headline ?? ""} onChange={(v) => setField("training_exam_prep_headline", v)} placeholder="Training and exam preparation details" />
        <Field label="Body" value={form.training_exam_prep_body ?? ""} onChange={(v) => setField("training_exam_prep_body", v)} textarea placeholder="Details about training and exam prep…" />
        <div className="flex items-center justify-between">
          <label className="block text-xs font-semibold text-slate-600">Includes</label>
          <button type="button" onClick={addItem} className="btn-outline !py-1 !px-2.5 !text-xs flex items-center gap-1"><Plus size={12} /> Add Item</button>
        </div>
        {(form.training_exam_prep_items ?? []).length === 0 ? (
          <p className="text-xs text-slate-400">No items yet.</p>
        ) : (
          <div className="space-y-2">
            {(form.training_exam_prep_items ?? []).map((item, i) => (
              <div key={i} className="flex items-start gap-2">
                <input className="input-base text-sm flex-1" value={item} onChange={(e) => updateItem(i, e.target.value)} placeholder="e.g., Practice exams, Study guides" />
                <button type="button" onClick={() => removeItem(i)} className="text-red-500 hover:text-red-700 mt-1.5"><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <button type="submit" disabled={saving} className="btn-primary !py-2.5 !px-6 !text-sm disabled:opacity-60">
        {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save Content
      </button>
    </form>
  );
}

// ─── Documents tab ────────────────────────────────────────────────────────────

function DocumentsTab({ courseId, token }: { courseId: string; token: string }) {
  const fieldId = useId();
  const confirm = useConfirm();
  const { data: docsRaw, mutate } = useSWR(
    token && courseId ? [`/prof/courses/${courseId}/documents`, token] as const : null,
    ([url, t]) => api.get<any>(url, t)
  );
  const documents: CourseDocument[] = (() => {
    const d = (docsRaw as any)?.data ?? docsRaw;
    return Array.isArray(d) ? d : [];
  })();

  const [title, setTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

  async function uploadFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    e.target.value = "";
    setUploading(true);
    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch(`${API_BASE}/uploads/local?purpose=lesson_attachment`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
        const data = await res.json();
        const fileUrl: string = data?.url ?? data?.data?.url;
        if (!fileUrl) throw new Error("No URL in response");
        const docTitle = (files.length === 1 && title.trim())
          ? title.trim()
          : file.name.replace(/\.[^/.]+$/, "");
        await api.post(`/prof/courses/${courseId}/documents`, {
          title: docTitle,
          file_url: fileUrl,
          file_name: file.name,
        }, token);
      }
      setTitle("");
      toast.success(files.length > 1 ? `${files.length} documents added` : "Document added");
      mutate();
    } catch (err: any) {
      toast.error(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function saveRename(doc: CourseDocument) {
    if (!editTitle.trim()) return;
    await toast.promise(
      api.put(`/prof/courses/${courseId}/documents/${doc.id}`, { title: editTitle.trim() }, token)
        .then(() => { setEditingId(null); mutate(); }),
      { loading: "Saving…", success: "Renamed", error: "Failed" }
    );
  }

  async function deleteDocument(doc: CourseDocument) {
    if (!(await confirm({ description: `Delete "${doc.title}"?`, danger: true }))) return;
    await toast.promise(
      api.delete(`/prof/courses/${courseId}/documents/${doc.id}`, token).then(() => mutate()),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="card p-6">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest mb-1">Course Documents</p>
        <p className="text-[11px] text-slate-400 mb-4">
          Syllabus, outline, or any other file students can download from the public course page — visible before they enroll.
        </p>

        {documents.length === 0 ? (
          <p className="text-xs text-slate-400 mb-4">No documents yet.</p>
        ) : (
          <div className="space-y-2 mb-5">
            {documents.map((doc) => (
              <div key={doc.id} className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="w-8 h-8 rounded-lg bg-navy-100 flex items-center justify-center flex-shrink-0">
                  <FileText size={14} className="text-navy-600" />
                </div>
                {editingId === doc.id ? (
                  <div className="flex-1 flex items-center gap-2">
                    <input
                      className="input-base py-1 text-sm flex-1"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") saveRename(doc); if (e.key === "Escape") setEditingId(null); }}
                      autoFocus
                    />
                    <button onClick={() => saveRename(doc)} className="text-emerald-600 hover:text-emerald-700"><Check size={15} /></button>
                    <button onClick={() => setEditingId(null)} className="text-slate-400 hover:text-slate-600"><X size={15} /></button>
                  </div>
                ) : (
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">{doc.title}</p>
                    <a href={doc.file_url} target="_blank" rel="noreferrer" className="text-xs text-navy-500 hover:underline truncate block">
                      {doc.file_name || doc.file_url.split("/").pop()}
                    </a>
                  </div>
                )}
                {editingId !== doc.id && (
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <a href={doc.file_url} target="_blank" rel="noreferrer" className="p-1.5 rounded hover:bg-slate-200 text-slate-400 hover:text-navy-700" title="Download">
                      <Download size={14} />
                    </a>
                    <button onClick={() => { setEditingId(doc.id); setEditTitle(doc.title); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-400 hover:text-navy-700" title="Rename">
                      <Edit3 size={14} />
                    </button>
                    <button onClick={() => deleteDocument(doc)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600" title="Delete">
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="p-4 border-2 border-dashed border-slate-200 rounded-xl space-y-3">
          <div>
            <label htmlFor={`${fieldId}-document-name-optional-for`} className="block text-xs font-semibold text-slate-700 mb-1.5">
              Document Name <span className="text-slate-400 font-normal normal-case">(optional for a single file — leave blank to use the file name; ignored when uploading several at once)</span>
            </label>
            <input
              id={`${fieldId}-document-name-optional-for`}
              className="input-base text-sm"
              placeholder="e.g., Course Syllabus, Module Outline"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <label className={cn(
            "flex items-center justify-center gap-2 h-16 rounded-lg cursor-pointer transition-colors text-sm",
            uploading ? "bg-navy-50 text-navy-400" : "bg-slate-50 hover:bg-navy-50 text-slate-500 hover:text-navy-700"
          )}>
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            {uploading ? "Uploading…" : "Click to upload one or more files"}
            <input type="file" multiple className="hidden" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip" onChange={uploadFiles} disabled={uploading} />
          </label>
          <p className="text-[11px] text-slate-400">You can add as many documents as you like — repeat this to upload more.</p>
        </div>
      </div>
    </div>
  );
}

// ─── Curriculum tab — builder sidebar ─────────────────────────────────────────

function CourseSidebar({
  modules, selectedLessonId, onSelectLesson, onAddModule, onDeleteModule,
  onAddLesson, onDeleteLesson, studentView, onGenerateAi, courseId, token, onRefresh,
}: {
  modules: Module[]; selectedLessonId: string | null; onSelectLesson: (l: Lesson, m: Module) => void;
  onAddModule: () => void; onDeleteModule: (m: Module) => void;
  onAddLesson: (m: Module) => void; onDeleteLesson: (l: Lesson, m: Module) => void;
  studentView: boolean; onGenerateAi: () => void;
  courseId: string; token: string; onRefresh: () => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");

  useEffect(() => {
    const init: Record<string, boolean> = {};
    modules.forEach(m => { init[m.id] = true; });
    setExpanded(prev => ({ ...init, ...prev }));
  }, [modules.length]);

  const filtered = search
    ? modules.map(m => ({ ...m, lessons: m.lessons.filter(l => l.title.toLowerCase().includes(search.toLowerCase())) })).filter(m => m.lessons.length > 0 || m.title.toLowerCase().includes(search.toLowerCase()))
    : modules;

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Search */}
      <div className="p-4 border-b border-slate-100">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search titles"
            className="w-full pl-9 pr-3 py-2.5 text-[15px] border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-navy-400"
          />
        </div>
      </div>

      {/* Module list */}
      <div className="flex-1 overflow-y-auto py-2">
        {filtered.map(mod => (
          <div key={mod.id}>
            {/* Module row */}
            <div className="flex items-center gap-2 px-3 py-2.5 group hover:bg-slate-50">
              <button onClick={() => setExpanded(p => ({ ...p, [mod.id]: !p[mod.id] }))} className="p-0.5 text-slate-500">
                {expanded[mod.id] ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>
              <span className="flex-1 text-[15px] font-semibold text-navy-800 truncate cursor-pointer" onClick={() => setExpanded(p => ({ ...p, [mod.id]: !p[mod.id] }))}>
                {mod.title}
              </span>
              {!studentView && (
                <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5">
                  <button onClick={() => onAddLesson(mod)} className="p-1.5 rounded hover:bg-navy-100 text-slate-400 hover:text-navy-700" title="Add lesson"><Plus size={14} /></button>
                  <button onClick={() => onDeleteModule(mod)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600" title="Delete module"><Trash2 size={14} /></button>
                </div>
              )}
            </div>

            {/* Lesson rows */}
            {expanded[mod.id] && mod.lessons.map(lesson => {
              const Icon = LESSON_ICONS[lesson.type] ?? FileText;
              const isSelected = lesson.id === selectedLessonId;
              return (
                <div
                  key={lesson.id}
                  onClick={() => onSelectLesson(lesson, mod)}
                  className={cn(
                    "flex items-center gap-2.5 pl-7 pr-3 py-3 cursor-pointer group transition-colors",
                    isSelected ? "bg-navy-700 text-white" : "hover:bg-slate-50 text-slate-700"
                  )}
                >
                  <Icon size={17} className={isSelected ? "text-white" : "text-slate-400"} />
                  <span className={cn("flex-1 text-sm truncate", isSelected ? "text-white font-medium" : "text-slate-700")}>
                    {lesson.title}
                  </span>
                  {assessmentKindLabel(lesson) && (
                    <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0", isSelected ? "bg-white/15 text-white" : "bg-amber-50 text-amber-700")}>{assessmentKindLabel(lesson)}</span>
                  )}
                  {/* Warns when the HTML cleaner will remove part of this lesson for learners. */}
                  {!lesson.external_url && <CleaningMark html={lesson.content} />}
                  {!lesson.is_published && !isSelected && (
                    <span className="text-xs text-slate-400">draft</span>
                  )}
                  {!studentView && (
                    <button
                      onClick={e => { e.stopPropagation(); onDeleteLesson(lesson, mod); }}
                      className={cn("opacity-0 group-hover:opacity-100 p-1 rounded", isSelected ? "hover:bg-navy-800 text-navy-200" : "hover:bg-red-50 text-slate-400 hover:text-red-600")}
                    ><Trash2 size={13} /></button>
                  )}
                </div>
              );
            })}

            {/* Add lesson button */}
            {!studentView && expanded[mod.id] && (
              <button
                onClick={() => onAddLesson(mod)}
                className="flex items-center gap-2 pl-8 pr-3 py-2.5 w-full text-sm text-slate-400 hover:text-navy-600 hover:bg-navy-50 transition-colors"
              >
                <Plus size={14} /> Add lesson
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Add module */}
      {!studentView && (
        <div className="p-4 border-t border-slate-100 space-y-2">
          <button onClick={onGenerateAi} className="w-full flex items-center justify-center gap-2 py-3 rounded-lg bg-navy-900 hover:bg-navy-800 text-sm text-white transition-all">
            <Sparkles size={14} /> Generate with AI
          </button>
          <button onClick={onAddModule} className="w-full flex items-center justify-center gap-2 py-3 rounded-lg border border-dashed border-slate-200 hover:border-navy-300 text-sm text-slate-500 hover:text-navy-700 hover:bg-navy-50 transition-all">
            <Plus size={14} /> New Module
          </button>
          <ImportContentButton
            uploadUrl={`${API_BASE}/prof/courses/${courseId}/import`}
            token={token}
            onImported={onRefresh}
          />
        </div>
      )}
    </div>
  );
}

// ─── Reading Editor ───────────────────────────────────────────────────────────

// Same detection LabPanel.tsx uses (lms-platform/apps/frontend/src/lib/lab-runtime.ts)
// to decide whether a lab runs for free in the student's browser (Pyodide)
// or needs the paid E2B cloud sandbox — duplicated here since admin/professors
// are separate Next.js apps with no shared package between them.
const HEAVY_LAB_PACKAGE_PATTERNS = [
  /\btorch\b/, /\btorchvision\b/, /\btorchtext\b/,
  /\btensorflow\b/, /\bkeras\b/,
  /\bcv2\b/, /\bopencv\b/,
  /\bgym\b/, /\bgymnasium\b/,
  /\btransformers\b/, /\bhuggingface\b/,
  /\bnltk\b/,
];
function detectLabRuntime(cells: LabCell[]): "pyodide" | "e2b" {
  const allCode = cells.filter((c) => c.type === "code").map((c) => c.content).join("\n");
  return HEAVY_LAB_PACKAGE_PATTERNS.some((re) => re.test(allCode)) ? "e2b" : "pyodide";
}

// Notebook-style editor for a lesson's runnable in-browser lab cells
// (Lesson.lab_cells_json — kept separate from blocks_json, which the visual
// content-block editor below owns for a different cell shape). No Monaco
// dependency here (unlike the admin app) — a plain textarea is enough for
// hand-authored code cells; the shape saved is identical either way, so
// LabPanel (the student-facing runner) renders both interchangeably.
function LabCellsEditor({ cells, onChange }: { cells: LabCell[]; onChange: (cells: LabCell[]) => void }) {
  const runtime = useMemo(() => detectLabRuntime(cells), [cells]);
  function updateCell(i: number, patch: Partial<LabCell>) {
    onChange(cells.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  }
  function addCell(type: "markdown" | "code") {
    onChange([...cells, { type, content: "", ...(type === "code" ? { runnable: true } : {}) }]);
  }
  function removeCell(i: number) {
    onChange(cells.filter((_, idx) => idx !== i));
  }
  function moveCell(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= cells.length) return;
    const next = [...cells];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  }

  return (
    <div className="space-y-3">
      <div className={cn(
        "flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-lg w-fit",
        runtime === "pyodide" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
      )}>
        {runtime === "pyodide"
          ? "This lab will run in the student's browser — free, no cloud sandbox"
          : "This lab needs the cloud sandbox (imports a heavy framework like PyTorch/TensorFlow/OpenCV)"}
      </div>
      {cells.map((cell, i) => (
        <div key={i} className="border border-slate-200 rounded-xl p-3 space-y-2 bg-slate-50">
          <div className="flex items-center justify-between">
            <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs">
              <button onClick={() => updateCell(i, { type: "markdown" })} className={cn("px-3 py-1 transition-colors", cell.type === "markdown" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}>Markdown</button>
              <button onClick={() => updateCell(i, { type: "code" })} className={cn("px-3 py-1 border-l border-slate-200 transition-colors", cell.type === "code" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}>Code</button>
            </div>
            <div className="flex items-center gap-0.5">
              <button onClick={() => moveCell(i, -1)} disabled={i === 0} className="p-1 text-slate-400 hover:text-navy-700 disabled:opacity-30" title="Move up"><ChevronUp size={14} /></button>
              <button onClick={() => moveCell(i, 1)} disabled={i === cells.length - 1} className="p-1 text-slate-400 hover:text-navy-700 disabled:opacity-30" title="Move down"><ChevronDown size={14} /></button>
              <button onClick={() => removeCell(i)} className="p-1 text-red-400 hover:text-red-600" title="Delete cell"><Trash2 size={14} /></button>
            </div>
          </div>
          <textarea
            value={cell.content}
            onChange={(e) => updateCell(i, { content: e.target.value })}
            className={cn(
              "w-full h-32 text-sm rounded-lg p-2 resize-y border border-slate-200",
              cell.type === "code" ? "font-mono bg-slate-950 text-emerald-400" : "font-mono bg-white"
            )}
            spellCheck={cell.type !== "code"}
            placeholder={cell.type === "code" ? "# Python code for this cell…" : "Markdown notes for this cell…"}
          />
          {cell.type === "code" && (
            <div className="flex items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 text-slate-600">
                <input
                  type="checkbox"
                  checked={cell.runnable !== false}
                  onChange={(e) => updateCell(i, { runnable: e.target.checked, skip_reason: e.target.checked ? undefined : cell.skip_reason })}
                />
                Runnable
              </label>
              {cell.runnable === false && (
                <input
                  value={cell.skip_reason ?? ""}
                  onChange={(e) => updateCell(i, { skip_reason: e.target.value })}
                  placeholder="Why can't students run this? (shown to students)"
                  className="flex-1 input-base !py-1 !text-xs"
                />
              )}
            </div>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        <button onClick={() => addCell("markdown")} className="btn-outline !py-1.5 !px-3 !text-xs">+ Markdown Cell</button>
        <button onClick={() => addCell("code")} className="btn-outline !py-1.5 !px-3 !text-xs">+ Code Cell</button>
      </div>
    </div>
  );
}

function ReadingEditor({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
  const fieldId = useId();
  const confirm = useConfirm();
  const [content, setContent] = useState(lesson.content ?? "");
  const [labEnabled, setLabEnabled] = useState(Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0);
  const [cells, setCells] = useState<LabCell[]>(lesson.lab_cells_json ?? []);
  const [saving, setSaving] = useState(false);

  const [showAi, setShowAi] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiWordCount, setAiWordCount] = useState(500);
  const [aiFile, setAiFile] = useState<File | null>(null);
  const [aiDocText, setAiDocText] = useState("");
  const [aiExtracting, setAiExtracting] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

  useEffect(() => {
    setContent(lesson.content ?? "");
    setLabEnabled(Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0);
    setCells(lesson.lab_cells_json ?? []);
  }, [lesson.id, lesson.content, lesson.lab_cells_json]);

  async function save() {
    setSaving(true);
    try {
      await api.put(`/prof/courses/lessons/${lesson.id}`, {
        content_body: content,
        lab_cells_json: labEnabled ? cells : null,
      }, token);
      toastSaved(content); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  async function handleAiFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    e.target.value = "";
    setAiExtracting(true);
    setAiDocText("");
    try {
      const formData = new FormData();
      formData.append("file", f);
      const res = await fetch(`${API_BASE}/ai/extract-document-text`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message ?? `Extraction failed: ${res.status}`);
      const text: string = data?.text ?? data?.data?.text ?? "";
      if (!text.trim()) throw new Error("No readable text found in this document");
      setAiDocText(text);
      setAiFile(f);
      toast.success(`Extracted text from ${f.name}`);
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to read document");
      setAiFile(null);
    } finally {
      setAiExtracting(false);
    }
  }

  async function handleGenerateAi() {
    if (!aiPrompt.trim() && !aiDocText.trim()) { toast.error("Describe the lesson or upload a document"); return; }
    if (content.trim() && !(await confirm({ description: "This will replace the current content. Continue?", danger: true }))) return;
    setAiGenerating(true);
    try {
      const body: Record<string, any> = { lesson_title: lesson.title, lesson_type: "reading", word_count: aiWordCount };
      if (aiPrompt.trim()) body.topic = aiPrompt.trim();
      if (aiDocText.trim()) body.document_text = aiDocText.trim();
      const res = await api.post<any>("/ai/generate-course-content", body, token);
      const data = res.data ?? res;
      const generated: string = data.content ?? "";
      if (!generated.trim()) throw new Error("AI returned no content");
      setContent(generated);
      setShowAi(false);
      setAiPrompt(""); setAiFile(null); setAiDocText("");
      toast.success("Content generated — review and save");
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to generate content");
    } finally {
      setAiGenerating(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Content</label>
          <button type="button" onClick={() => setShowAi((v) => !v)} className="flex items-center gap-1.5 text-xs font-semibold text-navy-600 hover:text-navy-800">
            <Sparkles size={12} /> Generate with AI
          </button>
        </div>

        {showAi && (
          <div className="mb-3 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <textarea value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} className="input-base h-16 resize-none text-sm" placeholder="Describe what this lesson should cover…" />
            <div>
              <label className="text-xs font-semibold text-slate-500 mb-1 block">Or upload a document <span className="text-slate-400 font-normal">(its content becomes the lesson)</span></label>
              {aiDocText ? (
                <div className="flex items-center gap-2 p-2 bg-emerald-50 border border-emerald-200 rounded-lg">
                  <Paperclip size={13} className="text-emerald-600 flex-shrink-0" />
                  <span className="text-xs text-emerald-800 truncate flex-1">{aiFile?.name}</span>
                  <button onClick={() => { setAiFile(null); setAiDocText(""); }} className="text-emerald-500 hover:text-emerald-700"><X size={13} /></button>
                </div>
              ) : (
                <label className={cn("flex items-center justify-center gap-2 h-11 border-2 border-dashed rounded-lg cursor-pointer transition-colors text-xs", aiExtracting ? "border-navy-200 bg-navy-50" : "border-slate-200 hover:border-navy-300 hover:bg-white")}>
                  {aiExtracting ? <Loader2 size={14} className="animate-spin text-navy-500" /> : <Upload size={14} className="text-slate-400" />}
                  <span className="text-slate-500">{aiExtracting ? "Reading…" : "Click to upload"}</span>
                  <input type="file" className="hidden" accept=".pdf,.docx,.txt,.md" onChange={handleAiFileSelect} disabled={aiExtracting} />
                </label>
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor={`${fieldId}-word-count`} className="text-xs font-semibold text-slate-500">Word count</label>
                <input id={`${fieldId}-word-count`} type="number" min={50} max={2500} step={50} value={aiWordCount} onChange={(e) => setAiWordCount(Math.min(2500, Math.max(50, +e.target.value || 500)))} className="input-base w-20 py-1 text-xs" />
              </div>
              <button onClick={handleGenerateAi} disabled={aiGenerating || aiExtracting} className="btn-primary !py-1.5 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-60">
                {aiGenerating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                {aiGenerating ? "Generating…" : "Generate"}
              </button>
            </div>
          </div>
        )}

        <RichTextEditor value={content} onChange={setContent} placeholder="Write your lesson content here..." />
      </div>

      <div className="border-t border-slate-100 pt-4">
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={labEnabled}
            onChange={(e) => {
              setLabEnabled(e.target.checked);
              if (e.target.checked && cells.length === 0) setCells([{ type: "markdown", content: "" }]);
            }}
          />
          This lesson includes an interactive lab
        </label>
        {labEnabled && (
          <div className="mt-3">
            <LabCellsEditor cells={cells} onChange={setCells} />
          </div>
        )}
      </div>

      <CleaningNotice html={content} />
      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
      </button>
    </div>
  );
}

// ─── Download Editor ──────────────────────────────────────────────────────────

function DownloadEditor({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
  const fieldId = useId();
  const [url, setUrl] = useState(lesson.download_url ?? "");
  const [allowDownload, setAllowDownload] = useState(lesson.allow_download ?? true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUrl(lesson.download_url ?? "");
    setAllowDownload(lesson.allow_download ?? true);
  }, [lesson.id]);

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

  async function uploadAndSave(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_BASE}/uploads/local?purpose=lesson_attachment`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
      const data = await res.json();
      const fileUrl: string = data?.url ?? data?.data?.url;
      if (!fileUrl) throw new Error("No URL in response");
      await api.put(`/prof/courses/lessons/${lesson.id}`, { download_url: fileUrl }, token);
      setUrl(fileUrl);
      toast.success("File uploaded and saved");
      onSaved();
    } catch (err: any) {
      toast.error(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      await api.put(`/prof/courses/lessons/${lesson.id}`, { download_url: url, allow_download: allowDownload }, token);
      toast.success("Saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Upload PDF / File</label>
        <label className={cn("flex items-center justify-center gap-2 h-24 border-2 border-dashed rounded-xl cursor-pointer transition-colors", uploading ? "border-navy-200 bg-navy-50" : "border-slate-200 hover:border-navy-300 hover:bg-navy-50")}>
          {uploading ? <Loader2 size={20} className="animate-spin text-navy-500" /> : <Upload size={20} className="text-slate-400" />}
          <span className="text-sm text-slate-500">{uploading ? "Uploading…" : "Click to upload PDF or file"}</span>
          <input type="file" className="hidden" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip" onChange={uploadAndSave} disabled={uploading} />
        </label>
      </div>
      {url && (
        <div className="space-y-2">
          {/\.pdf$/i.test(url) && (
            <div className="rounded-xl overflow-hidden border border-slate-200" style={{ height: 500 }}>
              <iframe src={url} className="w-full h-full" title="PDF Preview" style={{ border: "none" }} />
            </div>
          )}
          <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
            <File size={16} className="text-slate-500 flex-shrink-0" />
            <a href={url} target="_blank" rel="noreferrer" className="text-sm text-navy-600 hover:underline truncate flex-1">{url.split("/").pop()}</a>
            <button onClick={() => setUrl("")} className="text-slate-400 hover:text-red-500"><X size={14} /></button>
          </div>
        </div>
      )}
      <div>
        <label htmlFor={`${fieldId}-or-paste-url`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Or paste URL</label>
        <input id={`${fieldId}-or-paste-url`} value={url} onChange={e => setUrl(e.target.value)} className="input-base text-sm" placeholder="https://..." />
      </div>
      <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200">
        <div>
          <p className="text-sm font-medium text-slate-700">Allow Download</p>
          <p className="text-xs text-slate-500">Students can download this file</p>
        </div>
        <button
          onClick={async () => {
            const next = !allowDownload;
            setAllowDownload(next);
            try {
              await api.put(`/prof/courses/lessons/${lesson.id}`, { allow_download: next }, token);
              toast.success(next ? "Download enabled" : "Download disabled");
              onSaved();
            } catch { setAllowDownload(!next); toast.error("Failed to update"); }
          }}
          className={cn("relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none flex-shrink-0", allowDownload ? "bg-navy-700" : "bg-slate-300")}
        >
          <span className={cn("inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform", allowDownload ? "translate-x-6" : "translate-x-1")} />
        </button>
      </div>
      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
      </button>
    </div>
  );
}

// ─── Student preview ──────────────────────────────────────────────────────────

function StudentCourseView({ modules, course, token }: { modules: Module[]; course: any; token: string }) {
  const allLessons = modules.flatMap(m => m.lessons.map(l => ({ ...l, moduleName: m.title, moduleId: m.id })));
  const [selectedId, setSelectedId] = useState<string | null>(allLessons[0]?.id ?? null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  useEffect(() => {
    const init: Record<string, boolean> = {};
    modules.forEach(m => { init[m.id] = true; });
    setExpanded(init);
  }, []);

  const lesson = allLessons.find(l => l.id === selectedId) ?? allLessons[0];
  const idx = allLessons.findIndex(l => l.id === lesson?.id);
  const prev = allLessons[idx - 1];
  const next = allLessons[idx + 1];

  useEffect(() => {
    if (!lesson || lesson.type !== "quiz") { setQuizQuestions([]); return; }
    api.get<any>(`/prof/courses/lessons/${lesson.id}/questions`, token)
      .then(res => setQuizQuestions((res as any)?.data ?? res ?? []))
      .catch(() => setQuizQuestions([]));
  }, [selectedId]);

  return (
    <div className="flex h-full border border-slate-200 rounded-xl overflow-hidden">
      {sidebarOpen && (
        <div className="w-80 flex-shrink-0 bg-white border-r border-slate-200 flex flex-col">
          <div className="px-4 py-3.5 border-b border-slate-100 bg-navy-900 flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white truncate">{course.title}</p>
            <button onClick={() => setSidebarOpen(false)} className="text-white/60 hover:text-white flex-shrink-0" title="Collapse sidebar">
              <PanelLeftClose size={16} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto py-2">
            {modules.map(mod => (
              <div key={mod.id}>
                <button onClick={() => setExpanded(p => ({ ...p, [mod.id]: !p[mod.id] }))} className="flex items-center gap-2 w-full px-3 py-2.5 hover:bg-slate-50 text-left">
                  {expanded[mod.id] ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
                  <span className="text-sm font-semibold text-navy-800 flex-1">{mod.title}</span>
                </button>
                {expanded[mod.id] && mod.lessons.map(l => {
                  const Icon = LESSON_ICONS[l.type] ?? FileText;
                  const isSelected = l.id === selectedId;
                  return (
                    <button key={l.id} onClick={() => setSelectedId(l.id)} className={cn("flex items-center gap-2.5 w-full pl-8 pr-3 py-2.5 text-left transition-colors", isSelected ? "bg-navy-700 text-white" : "hover:bg-slate-50 text-slate-700")}>
                      <Icon size={16} className={isSelected ? "text-white" : "text-slate-400"} />
                      <span className={cn("text-sm flex-1 truncate", isSelected ? "text-white" : "text-slate-700")}>{l.title}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 bg-white overflow-y-auto relative">
        {!sidebarOpen && (
          <button onClick={() => setSidebarOpen(true)} className="absolute top-3 left-3 z-10 w-8 h-8 rounded-lg bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-500 hover:text-navy-700 hover:bg-slate-50" title="Show modules">
            <PanelLeft size={16} />
          </button>
        )}
        {lesson ? (
          <div className="px-8 py-8">
          <div className="max-w-3xl mx-auto">
            <p className="text-xs text-slate-400 mb-1">{lesson.moduleName}</p>
            <h1 className="text-3xl font-bold text-navy-900 mb-6">{lesson.title}</h1>
          </div>
          <div className={lesson.type === "html" && lesson.external_url ? "" : "max-w-3xl mx-auto"}>

            {lesson.type === "video" && lesson.video_url && (
              <div className="rounded-xl overflow-hidden border border-slate-200 aspect-video mb-6">
                {(lesson.video_url.includes("youtube") || lesson.video_url.includes("youtu.be")) ? (
                  <iframe src={lesson.video_url.replace("watch?v=", "embed/").replace("youtu.be/", "www.youtube.com/embed/")} className="w-full h-full" allowFullScreen title={lesson.title} />
                ) : (
                  <video src={lesson.video_url} controls className="w-full h-full" />
                )}
              </div>
            )}

            {(lesson.type === "reading" || lesson.type === "live_session" || lesson.type === "video") && lesson.content && (
              (lesson.content as string).trim().startsWith("<") ? (
                <ReadingContent html={lesson.content} className="prose prose-slate prose-lg max-w-none text-slate-700 leading-relaxed mb-6" />
              ) : (
                <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap mb-6">{lesson.content}</p>
              )
            )}

            {lesson.type === "html" && (
              lesson.external_url ? (
                // "Preserve Original Design" imports — real navigation so the
                // hosted course's own relative asset paths resolve. Fills the
                // content pane's actual width (not 100vw — this pane sits
                // next to the module sidebar, so 100vw overshoots/undershoots
                // depending on sidebar state).
                //
                // key={lesson.id} forces a brand-new <iframe> DOM node per
                // lesson instead of React patching src/sandbox on a reused
                // element — confirmed this iframe's sandbox attribute can
                // apply inconsistently on a reused node when switching
                // between this branch and the srcDoc branch below, causing
                // the hosted Rise app to throw "sandboxed and lacks the
                // allow-same-origin flag" and never boot, even though the
                // rendered attribute value was correct.
                <div key={lesson.id} className="rounded-xl overflow-hidden border border-slate-200 mb-6" style={{ width: "100%", height: "calc(100vh - 260px)", minHeight: 500 }}>
                  <iframe key={lesson.id} src={lesson.external_url} className="w-full h-full" title={lesson.title} sandbox="allow-scripts allow-same-origin" style={{ border: "none" }} />
                </div>
              ) : (
                // Rendered the way the student course player shows it
                // (cleaned HTML, lesson scripts removed, shared sorting
                // enhancer), not in a script-running iframe, so the preview
                // matches what learners actually get.
                <div key={lesson.id} className="mb-6">
                  <ReadingContent html={lesson.content ?? ""} className="prose prose-slate prose-lg max-w-none text-slate-700 leading-relaxed" />
                </div>
              )
            )}

            {lesson.download_url && (
              <div className="mb-6">
                {/\.pdf$/i.test(lesson.download_url) ? (
                  <div className="rounded-xl overflow-hidden border border-slate-200" style={{ height: 500 }}>
                    <iframe src={lesson.download_url} className="w-full h-full" title="PDF" style={{ border: "none" }} />
                  </div>
                ) : (
                  <div className="flex items-center gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="w-10 h-10 rounded-lg bg-red-100 flex items-center justify-center flex-shrink-0">
                      <File size={20} className="text-red-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-slate-800 text-sm truncate">{lesson.download_url.split("/").pop()}</p>
                    </div>
                    {(lesson.allow_download ?? true) && (
                      <a href={lesson.download_url} download target="_blank" rel="noreferrer" className="btn-primary !py-2 !px-4 !text-xs flex items-center gap-1 flex-shrink-0">
                        <Download size={13} /> Download
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {lesson.type === "quiz" && (
              quizQuestions.length > 0 ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 p-3 bg-purple-50 rounded-lg border border-purple-100">
                    <HelpCircle size={16} className="text-purple-500" />
                    <span className="text-sm text-purple-700 font-medium">
                      {quizQuestions.length} question{quizQuestions.length !== 1 ? "s" : ""}
                      {lesson.passing_score ? ` · Passing score: ${lesson.passing_score}%` : ""}
                      {lesson.max_attempts ? ` · ${lesson.max_attempts} attempt(s)` : ""}
                    </span>
                  </div>
                  {quizQuestions.map((q, qi) => (
                    <div key={q.id} className="border border-slate-200 rounded-xl p-5">
                      <p className="font-semibold text-slate-800 mb-3 text-sm">{qi + 1}. {q.question_text}</p>
                      <div className="space-y-2">
                        {q.options.map((opt, oi) => (
                          <div key={oi} className={cn("flex items-center gap-3 p-3 rounded-lg border text-sm", oi === q.correct_index ? "border-emerald-400 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600")}>
                            <span className="w-6 h-6 rounded-full border border-current flex-shrink-0 flex items-center justify-center text-xs font-bold">
                              {String.fromCharCode(65 + oi)}
                            </span>
                            {opt}
                          </div>
                        ))}
                      </div>
                      {q.explanation && <p className="mt-3 text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200">{q.explanation}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 bg-purple-50 border border-purple-100 rounded-xl text-center">
                  <HelpCircle size={36} className="text-purple-400 mx-auto mb-3" />
                  <p className="font-semibold text-purple-800">Quiz</p>
                  <p className="text-sm text-purple-600 mt-1">No questions added yet.</p>
                </div>
              )
            )}

            {lesson.type === "assignment" && lesson.content && (
              <div className="p-5 bg-amber-50 border border-amber-100 rounded-xl">
                <p className="font-semibold text-amber-800 text-sm mb-2">Instructions</p>
                {(lesson.content as string).trim().startsWith("<") ? (
                  <div className="relative text-sm text-slate-700 leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(lesson.content) }} />
                ) : (
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{lesson.content}</p>
                )}
              </div>
            )}

          </div>

          <div className="max-w-3xl mx-auto flex items-center justify-between mt-12 pt-6 border-t border-slate-100">
              {prev ? (
                <button onClick={() => setSelectedId(prev.id)} className="flex items-center gap-2 text-sm text-slate-600 hover:text-navy-700 font-medium">
                  <ArrowLeft size={16} /> {prev.title}
                </button>
              ) : <div />}
              {next && (
                <button onClick={() => setSelectedId(next.id)} className="flex items-center gap-2 text-sm text-slate-600 hover:text-navy-700 font-medium">
                  {next.title} <ArrowRight size={16} />
                </button>
              )}
          </div>
          </div>
        ) : (
          <div className="flex items-center justify-center h-full text-slate-400">
            <p>No lessons yet</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── AI Module Assistant ──────────────────────────────────────────────────────

type ProposedLesson = { title: string; type: string; topic: string };

function AiModuleAssistantModal({
  courseId, courseTitle, token, onClose, onCreated,
}: { courseId: string; courseTitle: string; token: string; onClose: () => void; onCreated: () => void }) {
  const fieldId = useId();
  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

  const [moduleTitle, setModuleTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [numLessons, setNumLessons] = useState<number | "">("");
  const [lessonTypes, setLessonTypes] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [documentText, setDocumentText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [proposed, setProposed] = useState<ProposedLesson[] | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function updateNumLessons(raw: string) {
    if (raw === "") { setNumLessons(""); setLessonTypes([]); return; }
    const n = Math.max(1, Math.min(20, parseInt(raw, 10) || 1));
    setNumLessons(n);
    setLessonTypes((prev) => {
      const next = [...prev];
      while (next.length < n) next.push("reading");
      next.length = n;
      return next;
    });
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    e.target.value = "";
    setExtracting(true);
    setDocumentText("");
    try {
      const formData = new FormData();
      formData.append("file", f);
      const res = await fetch(`${API_BASE}/ai/extract-document-text`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message ?? `Extraction failed: ${res.status}`);
      const text: string = data?.text ?? data?.data?.text ?? "";
      if (!text.trim()) throw new Error("No readable text found in this document");
      setDocumentText(text);
      setFile(f);
      toast.success(`Extracted text from ${f.name}`);
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to read document");
      setFile(null);
    } finally {
      setExtracting(false);
    }
  }

  async function handleGenerate() {
    if (!moduleTitle.trim()) { toast.error("Module title is required"); return; }
    if (!prompt.trim() && !documentText.trim()) { toast.error("Describe the module or upload a document"); return; }
    setGenerating(true);
    try {
      const body: Record<string, any> = { course_title: courseTitle, module_title: moduleTitle.trim() };
      if (prompt.trim()) body.topic = prompt.trim();
      if (typeof numLessons === "number") body.num_lessons = numLessons;
      if (lessonTypes.length) body.lesson_types = lessonTypes;
      if (documentText.trim()) body.document_text = documentText.trim();

      const res = await api.post<any>("/ai/generate-module-structure", body, token);
      const data = res.data ?? res;
      const lessons = Array.isArray(data.lessons) ? data.lessons : [];
      if (!lessons.length) throw new Error("AI returned no lessons");
      setProposed(lessons.map((l: any) => ({
        title: l.title || "Untitled lesson",
        type: LESSON_TYPE_OPTIONS.includes(l.type) ? l.type : "reading",
        topic: l.topic || "",
      })));
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to generate module");
    } finally {
      setGenerating(false);
    }
  }

  async function handleConfirmCreate() {
    if (!proposed || !proposed.length) return;
    setCreating(true);
    try {
      const modRes = await api.post<any>(`/prof/courses/${courseId}/modules`, {
        title: moduleTitle.trim(),
        description: prompt.trim() || undefined,
      }, token);
      const modData = modRes.data ?? modRes;
      const newModuleId: string = modData.id ?? modData.data?.id;
      if (!newModuleId) throw new Error("Module was created but no ID was returned");
      for (const lesson of proposed) {
        await api.post(`/prof/courses/modules/${newModuleId}/lessons`, {
          title: lesson.title, type: lesson.type, duration_minutes: 10,
          description: lesson.topic || undefined,
        }, token);
      }
      toast.success(`Module created with ${proposed.length} lesson${proposed.length !== 1 ? "s" : ""}`);
      onCreated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to create module");
    } finally {
      setCreating(false);
    }
  }

  function updateProposedLesson(i: number, patch: Partial<ProposedLesson>) {
    setProposed((prev) => prev ? prev.map((l, idx) => idx === i ? { ...l, ...patch } : l) : prev);
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" className="bg-white rounded-2xl w-full max-w-xl shadow-xl max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-slate-100 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-navy-900 flex items-center justify-center text-white flex-shrink-0">
              <Sparkles size={14} />
            </div>
            <div>
              <p className="font-bold text-navy-900 text-sm">Generate Module with AI</p>
              <p className="text-xs text-slate-400">{proposed ? "Review before creating" : "From a prompt, or an uploaded document"}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
        </div>

        <div className="px-6 py-5 overflow-y-auto flex-1">
          {!proposed ? (
            <div className="space-y-4">
              <div>
                <label htmlFor={`${fieldId}-module-title`} className="text-xs font-semibold text-slate-600 mb-1.5 block">Module Title</label>
                <input id={`${fieldId}-module-title`} value={moduleTitle} onChange={(e) => setModuleTitle(e.target.value)} className="input-base" placeholder="e.g. Prompt Engineering Fundamentals" autoFocus />
              </div>

              <div>
                <label htmlFor={`${fieldId}-describe-this-module-optional`} className="text-xs font-semibold text-slate-600 mb-1.5 block">
                  Describe this module <span className="text-slate-400 font-normal">(optional if you upload a document below)</span>
                </label>
                <textarea id={`${fieldId}-describe-this-module-optional`} value={prompt} onChange={(e) => setPrompt(e.target.value)} className="input-base h-20 resize-none text-sm" placeholder="What should this module teach? Any topics, tone, or level to focus on…" />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1.5 block">
                  Or build from a document <span className="text-slate-400 font-normal">(PDF, DOCX, or text — its content becomes the lessons)</span>
                </label>
                {documentText ? (
                  <div className="flex items-center gap-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                    <Paperclip size={15} className="text-emerald-600 flex-shrink-0" />
                    <span className="text-sm text-emerald-800 truncate flex-1">{file?.name}</span>
                    <button onClick={() => { setFile(null); setDocumentText(""); }} className="text-emerald-500 hover:text-emerald-700 flex-shrink-0"><X size={14} /></button>
                  </div>
                ) : (
                  <label className={cn("flex items-center justify-center gap-2 h-16 border-2 border-dashed rounded-xl cursor-pointer transition-colors", extracting ? "border-navy-200 bg-navy-50" : "border-slate-200 hover:border-navy-300 hover:bg-navy-50")}>
                    {extracting ? <Loader2 size={17} className="animate-spin text-navy-500" /> : <Upload size={17} className="text-slate-400" />}
                    <span className="text-sm text-slate-500">{extracting ? "Reading document…" : "Click to upload a document"}</span>
                    <input type="file" className="hidden" accept=".pdf,.docx,.txt,.md" onChange={handleFileSelect} disabled={extracting} />
                  </label>
                )}
              </div>

              <div>
                <label htmlFor={`${fieldId}-number-of-lessons-optional`} className="text-xs font-semibold text-slate-600 mb-1.5 block">
                  Number of Lessons <span className="text-slate-400 font-normal">(optional — leave blank to let AI decide)</span>
                </label>
                <input id={`${fieldId}-number-of-lessons-optional`} type="number" min={1} max={20} value={numLessons} onChange={(e) => updateNumLessons(e.target.value)} className="input-base w-28 text-sm" placeholder="Auto" />
              </div>

              {lessonTypes.length > 0 && (
                <div>
                  <label htmlFor={`${fieldId}-type-of-each-lesson`} className="text-xs font-semibold text-slate-600 mb-1.5 block">Type of Each Lesson</label>
                  <div className="grid grid-cols-2 gap-2">
                    {lessonTypes.map((t, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-xs text-slate-400 w-14 flex-shrink-0">Lesson {i + 1}</span>
                        <select
                          id={`${fieldId}-type-of-each-lesson`}
                          value={t}
                          onChange={(e) => setLessonTypes((prev) => prev.map((v, idx) => idx === i ? e.target.value : v))}
                          className="input-base py-1.5 text-xs flex-1"
                        >
                          {LESSON_TYPE_OPTIONS.map((opt) => <option key={opt} value={opt}>{LESSON_TYPE_LABEL[opt]}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {proposed.map((lesson, i) => {
                const Icon = LESSON_ICONS[lesson.type] ?? FileText;
                return (
                  <div key={i} className="p-3 border border-slate-200 rounded-xl bg-white">
                    <div className="flex items-center gap-2.5">
                      <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0", LESSON_COLORS[lesson.type] ?? "text-slate-600 bg-slate-100")}>
                        <Icon size={13} />
                      </div>
                      <input
                        value={lesson.title}
                        onChange={(e) => updateProposedLesson(i, { title: e.target.value })}
                        className="input-base py-1.5 text-sm flex-1"
                      />
                      <select
                        value={lesson.type}
                        onChange={(e) => updateProposedLesson(i, { type: e.target.value })}
                        className="input-base py-1.5 text-xs w-36 flex-shrink-0"
                      >
                        {LESSON_TYPE_OPTIONS.map((opt) => <option key={opt} value={opt}>{LESSON_TYPE_LABEL[opt]}</option>)}
                      </select>
                    </div>
                    {lesson.topic && <p className="text-xs text-slate-400 mt-1.5 pl-9">{lesson.topic}</p>}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-100 flex-shrink-0">
          {!proposed ? (
            <>
              <button onClick={onClose} className="btn-outline !py-2 !px-4 !text-sm">Cancel</button>
              <button onClick={handleGenerate} disabled={generating || extracting} className="btn-primary !py-2 !px-4 !text-sm flex items-center gap-1.5 disabled:opacity-60">
                {generating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                {generating ? "Generating…" : "Generate"}
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setProposed(null)} disabled={creating} className="btn-outline !py-2 !px-4 !text-sm flex items-center gap-1.5 disabled:opacity-60">
                <RotateCcw size={13} /> Back
              </button>
              <button onClick={handleConfirmCreate} disabled={creating} className="btn-primary !py-2 !px-4 !text-sm flex items-center gap-1.5 disabled:opacity-60">
                {creating ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                {creating ? "Creating…" : `Create Module & ${proposed.length} Lesson${proposed.length !== 1 ? "s" : ""}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Curriculum tab ─────────────────────────────────────────────────────────

const SIDEBAR_WIDTH_KEY = "builder_sidebar_width";
const SIDEBAR_OPEN_KEY = "builder_sidebar_open";
const SIDEBAR_MIN_WIDTH = 240;
const SIDEBAR_MAX_WIDTH = 520;

function CurriculumTab({ courseId, token }: { courseId: string; token: string }) {
  const confirm = useConfirm();
  const [showStudentView, setShowStudentView] = useState(false);
  const [selectedLesson, setSelectedLesson] = useState<{ lesson: Lesson; module: Module } | null>(null);
  const [activeTab, setActiveTab] = useState<"content" | "settings">("content");
  const [publishing, setPublishing] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(320);
  const resizingRef = useRef(false);

  // On a smaller laptop screen, cap the sidebar at a fraction of the viewport
  // instead of the fixed SIDEBAR_MAX_WIDTH, so dragging (or a width saved on a
  // wider monitor) can't crush the editor pane down to nothing.
  function maxSidebarWidth() {
    return Math.min(SIDEBAR_MAX_WIDTH, Math.round(window.innerWidth * 0.4));
  }

  useEffect(() => {
    const savedWidth = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (savedWidth >= SIDEBAR_MIN_WIDTH) setSidebarWidth(Math.min(savedWidth, maxSidebarWidth()));
    const savedOpen = localStorage.getItem(SIDEBAR_OPEN_KEY);
    if (savedOpen != null) setSidebarOpen(savedOpen !== "false");

    function onResize() {
      setSidebarWidth(w => Math.min(w, maxSidebarWidth()));
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  function handleSidebarResizeStart(e: React.MouseEvent) {
    e.preventDefault();
    resizingRef.current = true;
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    const maxWidth = maxSidebarWidth();
    function onMove(ev: MouseEvent) {
      if (!resizingRef.current) return;
      const next = Math.min(maxWidth, Math.max(SIDEBAR_MIN_WIDTH, startWidth + (ev.clientX - startX)));
      setSidebarWidth(next);
    }
    function onUp() {
      resizingRef.current = false;
      setSidebarWidth(w => { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w)); return w; });
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    }
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  function toggleSidebarOpen() {
    setSidebarOpen(v => { localStorage.setItem(SIDEBAR_OPEN_KEY, String(!v)); return !v; });
  }

  const { data: courseRaw } = useSWR(
    token && courseId ? [`/prof/courses/${courseId}`, token] as const : null,
    ([url, t]) => api.get<any>(url, t)
  );
  const course = (courseRaw as any)?.data ?? courseRaw ?? { id: courseId, title: "" };

  const { data: modulesRaw, mutate } = useSWR(
    token && courseId ? [`/prof/courses/${courseId}/modules`, token] as const : null,
    ([url, t]) => api.get<any>(url, t),
    { revalidateOnFocus: false, dedupingInterval: 0 }
  );

  const modules: Module[] = (() => {
    try {
      const d = (modulesRaw as any)?.data ?? modulesRaw;
      if (!Array.isArray(d)) return [];
      return d.map((m: any) => ({ ...m, lessons: Array.isArray(m.lessons) ? m.lessons : [] }))
               .sort((a: Module, b: Module) => (a.order_index ?? 0) - (b.order_index ?? 0));
    } catch { return []; }
  })();

  useEffect(() => {
    if (!selectedLesson) return;
    const mod = modules.find(m => m.id === selectedLesson.module.id);
    const lesson = mod?.lessons.find(l => l.id === selectedLesson.lesson.id);
    if (mod && lesson) setSelectedLesson({ lesson, module: mod });
  }, [modulesRaw]);

  async function handlePublishAll() {
    if (!(await confirm({ description: "Publish all modules and lessons in this course? Students will immediately have access." }))) return;
    setPublishing(true);
    try {
      const res = await api.post<any>(`/prof/courses/${courseId}/publish-all`, {}, token) as any;
      const { modules: m, lessons: l } = res?.data ?? res;
      toast.success(`Published ${m} modules and ${l} lessons`);
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Publish failed");
    } finally {
      setPublishing(false);
    }
  }

  const [addingModule, setAddingModule] = useState(false);
  const [moduleTitle, setModuleTitle] = useState("");

  const [addingLessonToModule, setAddingLessonToModule] = useState<Module | null>(null);
  const [newLessonTitle, setNewLessonTitle] = useState("");
  const [newLessonType, setNewLessonType] = useState("reading");

  useEffect(() => {
    if (!addingModule && !addingLessonToModule) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (addingModule) setAddingModule(false);
      if (addingLessonToModule) setAddingLessonToModule(null);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [addingModule, addingLessonToModule]);

  async function handleAddModule() {
    if (!moduleTitle.trim()) return;
    await toast.promise(
      api.post(`/prof/courses/${courseId}/modules`, { title: moduleTitle }, token)
        .then(() => { setAddingModule(false); setModuleTitle(""); mutate(); }),
      { loading: "Creating…", success: "Module created", error: "Failed" }
    );
  }

  async function handleDeleteModule(mod: Module) {
    if (!(await confirm({ description: `Delete "${mod.title}" and all its lessons?`, danger: true }))) return;
    await toast.promise(
      api.delete(`/prof/courses/modules/${mod.id}`, token).then(() => { if (selectedLesson?.module.id === mod.id) setSelectedLesson(null); mutate(); }),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  function handleAddLesson(mod: Module) {
    setAddingLessonToModule(mod);
    setNewLessonTitle(""); setNewLessonType("reading");
  }

  async function submitAddLesson() {
    if (!addingLessonToModule || !newLessonTitle.trim()) return;
    const mod = addingLessonToModule;
    await toast.promise(
      api.post(`/prof/courses/modules/${mod.id}/lessons`, { title: newLessonTitle, ...lessonFieldsFromPicker(newLessonType), duration_minutes: 10 }, token)
        .then(() => { setAddingLessonToModule(null); mutate(); }),
      { loading: "Creating…", success: "Lesson created", error: "Failed" }
    );
  }

  async function handleDeleteLesson(lesson: Lesson, mod: Module) {
    if (!(await confirm({ description: `Delete "${lesson.title}"?`, danger: true }))) return;
    await toast.promise(
      api.delete(`/prof/courses/lessons/${lesson.id}`, token).then(() => { if (selectedLesson?.lesson.id === lesson.id) setSelectedLesson(null); mutate(); }),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  if (!modulesRaw) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 size={24} className="animate-spin text-slate-300" />
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ height: "calc(100vh - 184px)" }}>
      {/* Toolbar */}
      <div className="flex items-center justify-between px-6 py-3 bg-navy-900 border-y border-navy-800 flex-shrink-0">
        <div className="flex items-center gap-3">
          {!showStudentView && (
            <button
              onClick={toggleSidebarOpen}
              className="p-1 text-navy-300 hover:text-white transition-colors"
              title={sidebarOpen ? "Hide modules panel" : "Show modules panel"}
            >
              {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeft size={16} />}
            </button>
          )}
          <span className="text-xs text-navy-300">{modules.length} module{modules.length !== 1 ? "s" : ""} · {modules.reduce((s, m) => s + m.lessons.length, 0)} lesson{modules.reduce((s, m) => s + m.lessons.length, 0) !== 1 ? "s" : ""}</span>
        </div>
        <div className="flex items-center gap-2">
          {!showStudentView && modules.length > 0 && (
            <button
              onClick={handlePublishAll}
              disabled={publishing}
              className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 border bg-emerald-700 text-emerald-100 border-emerald-600 hover:bg-emerald-600 disabled:opacity-50"
            >
              {publishing ? <Loader2 size={12} className="animate-spin" /> : <Eye size={12} />}
              Publish All
            </button>
          )}
          <button
            onClick={() => setShowStudentView(!showStudentView)}
            className={cn("px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 border", showStudentView ? "bg-navy-600 text-white border-navy-500" : "bg-navy-800 text-navy-200 border-navy-700 hover:bg-navy-700")}
          >
            {showStudentView ? <EyeOff size={12} /> : <Eye size={12} />}
            {showStudentView ? "Exit Preview" : "Student View"}
          </button>
        </div>
      </div>

      {showStudentView ? (
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
          <StudentCourseView modules={modules} course={course} token={token} />
        </div>
      ) : (
        <div className="flex flex-1 overflow-hidden relative">
          {/* Sidebar */}
          {sidebarOpen && (
            <>
              <div style={{ width: sidebarWidth }} className="flex-shrink-0 border-r border-slate-200 overflow-y-auto">
                <CourseSidebar
                  modules={modules}
                  selectedLessonId={selectedLesson?.lesson.id ?? null}
                  onSelectLesson={(l, m) => { setSelectedLesson({ lesson: l, module: m }); setActiveTab("content"); }}
                  onAddModule={() => setAddingModule(true)}
                  onDeleteModule={handleDeleteModule}
                  onAddLesson={handleAddLesson}
                  onDeleteLesson={handleDeleteLesson}
                  studentView={false}
                  onGenerateAi={() => setShowAiModal(true)}
                  courseId={courseId}
                  token={token}
                  onRefresh={mutate}
                />
              </div>
              <div
                onMouseDown={handleSidebarResizeStart}
                className="w-1.5 flex-shrink-0 cursor-col-resize bg-transparent hover:bg-navy-200 active:bg-navy-300 transition-colors"
                title="Drag to resize"
              />
            </>
          )}

          {/* Content area */}
          <div className="flex-1 bg-white overflow-y-auto">
            {selectedLesson ? (
              <div className="max-w-5xl mx-auto px-10 py-8">
                <div className="flex items-center gap-2 mb-1">
                  {(() => { const Icon = LESSON_ICONS[selectedLesson.lesson.type] ?? FileText; const col = LESSON_COLORS[selectedLesson.lesson.type] ?? "text-slate-600 bg-slate-100"; return <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0", col)}><Icon size={14} /></div>; })()}
                  <p className="text-xs text-slate-400">{assessmentKindLabel(selectedLesson.lesson) ?? LESSON_TYPE_LABEL[selectedLesson.lesson.type] ?? selectedLesson.lesson.type} · {selectedLesson.module.title}</p>
                </div>
                <h1 className="text-2xl font-bold text-navy-900 mb-6">{selectedLesson.lesson.title}</h1>

                <div className="flex gap-1 border-b border-slate-200 mb-6">
                  {(["content", "settings"] as const).map(t => (
                    <button key={t} onClick={() => setActiveTab(t)} className={cn("px-4 py-2 text-xs font-semibold capitalize transition-colors border-b-2", activeTab === t ? "text-navy-700 border-navy-700" : "text-slate-500 border-transparent hover:text-slate-700")}>
                      {t === "content" ? "Content" : "Settings"}
                    </button>
                  ))}
                </div>

                {activeTab === "content" && (
                  <>
                    {selectedLesson.lesson.type === "reading" && <ReadingEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "video" && <VideoEditor lesson={selectedLesson.lesson} paths={profLessonPaths(selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "html" && <HtmlEditor lesson={selectedLesson.lesson} paths={profLessonPaths(selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "download" && <DownloadEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "quiz" && <QuizEditor lesson={selectedLesson.lesson} paths={profLessonPaths(selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "assignment" && <AssignmentEditor lesson={selectedLesson.lesson} paths={profLessonPaths(selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "live_session" && <ReadingEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                  </>
                )}

                {activeTab === "settings" && (
                  <LessonSettings lesson={selectedLesson.lesson} paths={profLessonPaths(selectedLesson.lesson.id)} token={token} onSaved={mutate} />
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center px-8 py-24">
                <BookOpen size={48} className="text-slate-200 mb-4" />
                <p className="text-slate-500 font-medium">Select a lesson to start editing</p>
                <p className="text-slate-400 text-sm mt-1">Choose a lesson from the sidebar or create a new one.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add module modal */}
      {addingModule && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
            <p className="font-bold text-navy-900 mb-4">New Module</p>
            <input value={moduleTitle} onChange={e => setModuleTitle(e.target.value)} onKeyDown={e => { if (e.key === "Enter") handleAddModule(); if (e.key === "Escape") setAddingModule(false); }} className="input-base mb-4" placeholder="Module title" autoFocus />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setAddingModule(false)} className="btn-outline !py-2 !px-4 !text-sm">Cancel</button>
              <button onClick={handleAddModule} className="btn-primary !py-2 !px-4 !text-sm">Create Module</button>
            </div>
          </div>
        </div>
      )}

      {/* Add lesson modal */}
      {addingLessonToModule && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
            <p className="font-bold text-navy-900 mb-1">New Lesson</p>
            <p className="text-xs text-slate-500 mb-4">in {addingLessonToModule.title}</p>
            <input value={newLessonTitle} onChange={e => setNewLessonTitle(e.target.value)} onKeyDown={e => { if (e.key === "Enter") submitAddLesson(); if (e.key === "Escape") setAddingLessonToModule(null); }} className="input-base mb-3" placeholder="Lesson title" autoFocus />
            <select value={newLessonType} onChange={e => setNewLessonType(e.target.value)} className="input-base mb-4 text-sm">
              <LessonTypeOptions />
            </select>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setAddingLessonToModule(null)} className="btn-outline !py-2 !px-4 !text-sm">Cancel</button>
              <button onClick={submitAddLesson} className="btn-primary !py-2 !px-4 !text-sm">Create Lesson</button>
            </div>
          </div>
        </div>
      )}

      {/* Generate module with AI */}
      {showAiModal && (
        <AiModuleAssistantModal
          courseId={courseId}
          courseTitle={course.title}
          token={token}
          onClose={() => setShowAiModal(false)}
          onCreated={mutate}
        />
      )}
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

type Tab = "overview" | "content" | "curriculum" | "documents";

export default function CourseBuilderPage() {
  const { certId: courseId } = useParams<{ certId: string }>();
  const token = useAuthStore((s) => s.accessToken)!;
  const [tab, setTab] = useState<Tab>("overview");

  const swrKey = token ? [`/prof/courses/${courseId}`, token] as const : null;
  const { data: course, mutate } = useSWR(
    swrKey,
    ([url, t]) => fetcher(url, t)
  );

  if (!course) {
    return (
      <div className="p-8">
        <div className="card p-8 animate-pulse space-y-4">
          <div className="h-6 bg-slate-100 rounded w-1/3" />
          <div className="h-32 bg-slate-100 rounded" />
        </div>
      </div>
    );
  }

  const modules: Module[] = course.modules ?? [];

  return (
    <div>
      <div className="px-6 pt-8">
        <div className="max-w-4xl flex items-start justify-between mb-6">
          <div>
            <h1 className="text-2xl font-display font-black text-navy-900">{course.title}</h1>
            <p className="text-slate-500 text-sm mt-0.5">
              /{course.slug} · {course.module_count ?? modules.length} modules
            </p>
          </div>
          <span className={cn("badge", course.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600")}>
            {course.status}
          </span>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 mb-6 border-b border-slate-200 w-full">
          <button
            onClick={() => setTab("overview")}
            className={cn(
              "px-3 py-2 text-sm font-medium border-b-2 transition-colors",
              tab === "overview" ? "border-navy-800 text-navy-900" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            Overview
          </button>
          <button
            onClick={() => setTab("content")}
            className={cn(
              "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
              tab === "content" ? "border-navy-800 text-navy-900" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <BookOpen size={13} /> Content
          </button>
          <button
            onClick={() => setTab("curriculum")}
            className={cn(
              "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
              tab === "curriculum" ? "border-navy-800 text-navy-900" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <Layers size={13} /> Curriculum
          </button>
          <button
            onClick={() => setTab("documents")}
            className={cn(
              "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
              tab === "documents" ? "border-navy-800 text-navy-900" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <FileText size={13} /> Documents
          </button>
        </div>

        {tab === "overview" && <div className="max-w-4xl pb-8"><OverviewTab course={course} courseId={courseId} token={token} onSaved={() => mutate()} /></div>}
        {tab === "content" && <div className="max-w-4xl pb-8"><ContentTab course={course} courseId={courseId} token={token} onSaved={() => mutate()} /></div>}
        {tab === "documents" && <div className="max-w-4xl pb-8"><DocumentsTab courseId={courseId} token={token} /></div>}
      </div>

      {tab === "curriculum" && <CurriculumTab courseId={courseId} token={token} />}
    </div>
  );
}
