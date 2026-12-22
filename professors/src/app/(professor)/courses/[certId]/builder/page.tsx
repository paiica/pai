"use client";

import { useState, useEffect, useRef, useMemo } from "react";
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
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data);
}

// ─── Types ───────────────────────────────────────────────────────────────────

type QuizQuestion = {
  id: string; lesson_id: string; question_text: string; question_type: string;
  options: string[]; correct_index: number; explanation?: string; points: number; sort_order: number;
};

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

type LessonResource = { id: string; title: string; url: string; file_name?: string; file_type?: string };

const ACCEPTED_FILE_TYPE_OPTIONS = [
  { ext: ".pdf", label: "PDF" },
  { ext: ".doc", label: "Word (.doc)" },
  { ext: ".docx", label: "Word (.docx)" },
  { ext: ".ppt", label: "PowerPoint (.ppt)" },
  { ext: ".pptx", label: "PowerPoint (.pptx)" },
  { ext: ".xls", label: "Excel (.xls)" },
  { ext: ".xlsx", label: "Excel (.xlsx)" },
  { ext: ".jpg", label: "Image (.jpg)" },
  { ext: ".png", label: "Image (.png)" },
  { ext: ".txt", label: "Text (.txt)" },
  { ext: ".zip", label: "Zip Archive" },
];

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
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Level</label>
            <select className="input-base" value={form.level} onChange={(e) => set("level", e.target.value)}>
              {LEVELS.map((l) => <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Status</label>
            <select className="input-base" value={form.status} onChange={(e) => set("status", e.target.value)}>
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
    if (!confirm(`Delete "${doc.title}"?`)) return;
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
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Document Name <span className="text-slate-400 font-normal normal-case">(optional for a single file — leave blank to use the file name; ignored when uploading several at once)</span>
            </label>
            <input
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
      toast.success("Saved"); onSaved();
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
    if (content.trim() && !confirm("This will replace the current content. Continue?")) return;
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
                <label className="text-xs font-semibold text-slate-500">Word count</label>
                <input type="number" min={50} max={2500} step={50} value={aiWordCount} onChange={(e) => setAiWordCount(Math.min(2500, Math.max(50, +e.target.value || 500)))} className="input-base w-20 py-1 text-xs" />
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

      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
      </button>
    </div>
  );
}

// ─── Video Editor ─────────────────────────────────────────────────────────────

function VideoEditor({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
  const [url, setUrl] = useState(lesson.video_url ?? "");
  const [content, setContent] = useState(lesson.content ?? "");
  const [contentMode, setContentMode] = useState<"text" | "html">(
    (lesson.content ?? "").trim().startsWith("<") ? "html" : "text"
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUrl(lesson.video_url ?? "");
    setContent(lesson.content ?? "");
    setContentMode((lesson.content ?? "").trim().startsWith("<") ? "html" : "text");
  }, [lesson.id, lesson.content]);

  async function save() {
    setSaving(true);
    try {
      await api.put(`/prof/courses/lessons/${lesson.id}`, { video_url: url, content_body: content }, token);
      toast.success("Saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  const isYoutube = url.includes("youtube.com") || url.includes("youtu.be");
  const embedUrl = isYoutube ? url.replace("watch?v=", "embed/").replace("youtu.be/", "www.youtube.com/embed/") : url;

  return (
    <div className="space-y-4">
      <div>
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Video URL</label>
        <input value={url} onChange={e => setUrl(e.target.value)} className="input-base text-sm" placeholder="https://youtube.com/watch?v=... or direct video URL" />
      </div>
      {url && isYoutube && (
        <div className="rounded-xl overflow-hidden border border-slate-200 aspect-video">
          <iframe src={embedUrl} className="w-full h-full" allowFullScreen title="Video preview" />
        </div>
      )}
      {url && !isYoutube && (
        <div className="rounded-xl overflow-hidden border border-slate-200 bg-black aspect-video">
          <video src={url} controls className="w-full h-full" />
        </div>
      )}

      {/* Text below video */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Text Below Video</label>
          <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs">
            <button
              onClick={() => setContentMode("text")}
              className={cn("px-3 py-1 transition-colors", contentMode === "text" ? "bg-navy-700 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}
            >
              Text
            </button>
            <button
              onClick={() => setContentMode("html")}
              className={cn("px-3 py-1 transition-colors border-l border-slate-200", contentMode === "html" ? "bg-navy-700 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}
            >
              HTML
            </button>
          </div>
        </div>
        {contentMode === "html" ? (
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            className="w-full h-48 font-mono text-sm border border-slate-200 rounded-xl p-4 resize-none focus:outline-none focus:ring-2 focus:ring-navy-200 bg-slate-950 text-emerald-400"
            placeholder={"<p>Write your HTML here…</p>"}
            spellCheck={false}
          />
        ) : (
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            className="w-full h-36 input-base resize-none text-sm leading-relaxed"
            placeholder="Add supplementary text, notes, or a description below the video…"
          />
        )}
      </div>

      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
      </button>
    </div>
  );
}

// ─── Download Editor ──────────────────────────────────────────────────────────

function DownloadEditor({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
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
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Or paste URL</label>
        <input value={url} onChange={e => setUrl(e.target.value)} className="input-base text-sm" placeholder="https://..." />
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

// ─── Quiz Editor ──────────────────────────────────────────────────────────────

function QuizEditor({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
  const questionsKey = token ? [`/prof/courses/lessons/${lesson.id}/questions`, token] : null;
  const { data: qRaw, mutate: mutateQ } = useSWR(questionsKey, ([url, t]) => api.get<any>(url, t), { dedupingInterval: 0 });
  const questions: QuizQuestion[] = (() => { try { const d = (qRaw as any)?.data ?? qRaw; return Array.isArray(d) ? d : []; } catch { return []; } })();

  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ question_text: "", options: ["", "", "", ""], correct_index: 0, explanation: "", question_type: "multiple_choice" });
  const [saving, setSaving] = useState(false);

  const [passingScore, setPassingScore] = useState(lesson.passing_score ?? 70);
  const [maxAttempts, setMaxAttempts] = useState(lesson.max_attempts ?? 3);
  const [settingsSaving, setSettingsSaving] = useState(false);

  useEffect(() => { setPassingScore(lesson.passing_score ?? 70); setMaxAttempts(lesson.max_attempts ?? 3); }, [lesson.id]);

  async function saveSettings() {
    setSettingsSaving(true);
    try {
      await api.put(`/prof/courses/lessons/${lesson.id}`, { passing_score: passingScore, max_attempts: maxAttempts }, token);
      toast.success("Settings saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSettingsSaving(false); }
  }

  function resetForm() { setForm({ question_text: "", options: ["", "", "", ""], correct_index: 0, explanation: "", question_type: "multiple_choice" }); setAdding(false); setEditId(null); }

  async function submitQuestion() {
    if (!form.question_text.trim()) { toast.error("Question text required"); return; }
    const opts = form.options.filter(o => o.trim());
    if (form.question_type === "multiple_choice" && opts.length < 2) { toast.error("Add at least 2 options"); return; }
    setSaving(true);
    try {
      const payload = { ...form, options: form.question_type === "true_false" ? ["True", "False"] : opts, sort_order: questions.length };
      if (editId) { await api.put(`/prof/courses/lessons/${lesson.id}/questions/${editId}`, payload, token); }
      else { await api.post(`/prof/courses/lessons/${lesson.id}/questions`, payload, token); }
      toast.success(editId ? "Question updated" : "Question added");
      mutateQ(); resetForm();
    } catch { toast.error("Failed to save question"); }
    finally { setSaving(false); }
  }

  async function deleteQuestion(qId: string) {
    if (!confirm("Delete this question?")) return;
    await toast.promise(
      api.delete(`/prof/courses/lessons/${lesson.id}/questions/${qId}`, token).then(() => mutateQ()),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  function startEdit(q: QuizQuestion) {
    setForm({ question_text: q.question_text, options: q.options.length >= 4 ? q.options : [...q.options, ...Array(4 - q.options.length).fill("")], correct_index: q.correct_index, explanation: q.explanation ?? "", question_type: q.question_type });
    setEditId(q.id); setAdding(true);
  }

  return (
    <div className="space-y-5">
      {/* Settings row */}
      <div className="flex items-end gap-4 p-4 bg-purple-50 rounded-xl border border-purple-100">
        <div>
          <label className="text-xs font-semibold text-purple-700 mb-1 block">Passing Score (%)</label>
          <input type="number" min={0} max={100} value={passingScore} onChange={e => setPassingScore(+e.target.value)} className="input-base w-24 text-sm" />
        </div>
        <div>
          <label className="text-xs font-semibold text-purple-700 mb-1 block">Max Attempts</label>
          <input type="number" min={1} max={10} value={maxAttempts} onChange={e => setMaxAttempts(+e.target.value)} className="input-base w-24 text-sm" />
        </div>
        <button onClick={saveSettings} disabled={settingsSaving} className="btn-primary !py-2 !px-3 !text-xs disabled:opacity-60">
          {settingsSaving ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />} Save Settings
        </button>
      </div>

      {/* Questions list */}
      <div className="space-y-2">
        {questions.map((q, i) => (
          <div key={q.id} className="p-4 border border-slate-200 rounded-xl bg-white">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-800">{i + 1}. {q.question_text}</p>
                <div className="mt-2 space-y-1">
                  {q.options.map((opt, oi) => (
                    <div key={oi} className={cn("flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg", oi === q.correct_index ? "bg-emerald-50 text-emerald-700 font-medium" : "text-slate-600")}>
                      {oi === q.correct_index ? <CheckCircle size={12} /> : <div className="w-3 h-3 rounded-full border border-slate-300" />}
                      {opt}
                    </div>
                  ))}
                </div>
                {q.explanation && <p className="text-xs text-slate-400 mt-2 italic">"{q.explanation}"</p>}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button onClick={() => startEdit(q)} className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-navy-700"><Edit3 size={13} /></button>
                <button onClick={() => deleteQuestion(q.id)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600"><Trash2 size={13} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add/Edit question form */}
      {adding ? (
        <div className="p-4 border-2 border-purple-200 rounded-xl bg-purple-50 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-purple-700 uppercase tracking-wide">{editId ? "Edit Question" : "New Question"}</p>
            <select value={form.question_type} onChange={e => setForm(p => ({ ...p, question_type: e.target.value }))} className="input-base py-1 text-xs w-40">
              <option value="multiple_choice">Multiple Choice</option>
              <option value="true_false">True / False</option>
            </select>
          </div>
          <textarea value={form.question_text} onChange={e => setForm(p => ({ ...p, question_text: e.target.value }))} className="input-base text-sm h-16 resize-none" placeholder="Question text…" autoFocus />
          {form.question_type === "multiple_choice" && (
            <div className="space-y-2">
              {form.options.map((opt, i) => (
                <div key={i} className="flex items-center gap-2">
                  <button onClick={() => setForm(p => ({ ...p, correct_index: i }))} className={cn("w-5 h-5 rounded-full border-2 flex-shrink-0 transition-colors", form.correct_index === i ? "border-emerald-500 bg-emerald-500" : "border-slate-300 hover:border-emerald-400")} />
                  <input value={opt} onChange={e => setForm(p => { const o = [...p.options]; o[i] = e.target.value; return { ...p, options: o }; })} className="input-base py-1.5 text-sm flex-1" placeholder={`Option ${i + 1}`} />
                </div>
              ))}
            </div>
          )}
          {form.question_type === "true_false" && (
            <div className="flex gap-3">
              {["True", "False"].map((opt, i) => (
                <button key={i} onClick={() => setForm(p => ({ ...p, correct_index: i }))} className={cn("flex-1 py-2 rounded-lg border-2 text-sm font-medium transition-colors", form.correct_index === i ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
                  {opt}
                </button>
              ))}
            </div>
          )}
          <input value={form.explanation} onChange={e => setForm(p => ({ ...p, explanation: e.target.value }))} className="input-base py-1.5 text-sm" placeholder="Explanation (optional — shown after answer)" />
          <div className="flex gap-2">
            <button onClick={submitQuestion} disabled={saving} className="btn-primary !py-1.5 !px-3 !text-xs disabled:opacity-60">
              {saving ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} {editId ? "Update" : "Add Question"}
            </button>
            <button onClick={resetForm} className="btn-outline !py-1.5 !px-3 !text-xs">Cancel</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-purple-200 hover:border-purple-400 text-purple-600 hover:bg-purple-50 transition-all text-sm font-medium">
          <Plus size={14} /> Add Question
        </button>
      )}
    </div>
  );
}

// ─── Block Builder ───────────────────────────────────────────────────────────
// Composes a lesson page from a palette of blocks — each block's shape
// matches the Rise export schema exactly (confirmed while building the
// redesign/migrations earlier this session), so it renders through the
// same shared backend dispatch (`renderBlockItems` in rise-html-blocks.ts)
// used for Rise imports. No new rendering logic, just a UI that produces
// the same item shapes by hand.

type LessonBlock = { _id: string; type: string; [key: string]: any };

function newBlockId(): string {
  return `blk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

const BLOCK_TYPES: Array<{ key: string; label: string; icon: React.ElementType; create: () => LessonBlock }> = [
  { key: "text", label: "Text", icon: Type, create: () => ({ _id: newBlockId(), type: "text", items: [{ heading: "", paragraph: "" }] }) },
  { key: "list", label: "List", icon: List, create: () => ({ _id: newBlockId(), type: "list", variant: "bulleted", items: [{ paragraph: "" }] }) },
  { key: "image", label: "Image", icon: ImageIcon, create: () => ({ _id: newBlockId(), type: "image", url: "", alt: "" }) },
  { key: "divider", label: "Divider", icon: Minus, create: () => ({ _id: newBlockId(), type: "divider" }) },
  { key: "flashcards", label: "Flashcards", icon: Layers, create: () => ({ _id: newBlockId(), type: "interactive", family: "flashcard", items: [{ front: { description: "" }, back: { description: "" } }] }) },
  { key: "accordion", label: "Accordion", icon: Layers, create: () => ({ _id: newBlockId(), type: "interactive", family: "interactive", variant: "accordion", items: [{ title: "", description: "" }] }) },
  { key: "tabs", label: "Tabs", icon: Columns, create: () => ({ _id: newBlockId(), type: "interactive", family: "interactive", variant: "tabs", items: [{ title: "", description: "" }] }) },
  { key: "timeline", label: "Timeline", icon: Milestone, create: () => ({ _id: newBlockId(), type: "interactive", family: "interactive-fullscreen", variant: "timeline", items: [{ date: "", title: "", description: "" }] }) },
  { key: "process", label: "Process", icon: ListChecks, create: () => ({ _id: newBlockId(), type: "interactive", family: "interactive-fullscreen", variant: "process", items: [{ type: "step", title: "", description: "" }] }) },
  { key: "sorting", label: "Sorting", icon: Shuffle, create: () => ({ _id: newBlockId(), type: "interactive", family: "interactive-fullscreen", variant: "sorting", piles: [{ id: newBlockId(), title: "" }], items: [] }) },
  { key: "knowledgeCheck", label: "Knowledge Check", icon: HelpCircle, create: () => ({ _id: newBlockId(), type: "knowledgeCheck", items: [{ title: "", answers: [{ title: "", correct: true, feedback: "" }, { title: "", correct: false, feedback: "" }] }] }) },
  { key: "video", label: "Video", icon: Video, create: () => ({ _id: newBlockId(), type: "video", url: "", caption: "" }) },
  { key: "callout", label: "Callout", icon: Info, create: () => ({ _id: newBlockId(), type: "callout", variant: "note", text: "" }) },
  { key: "code", label: "Code", icon: Code2, create: () => ({ _id: newBlockId(), type: "code", language: "", code: "" }) },
];

function blockTypeMeta(block: LessonBlock) {
  if (block.type === "interactive") {
    const key = block.family === "flashcard" ? "flashcards" : block.variant;
    return BLOCK_TYPES.find((t) => t.key === key);
  }
  return BLOCK_TYPES.find((t) => t.key === block.type);
}

function BlockField({ label, value, onChange, textarea, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; textarea?: boolean; placeholder?: string;
}) {
  return (
    <div>
      <label className="text-xs font-semibold text-slate-500 mb-1 block">{label}</label>
      {textarea ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="input-base text-sm resize-none h-20" />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="input-base text-sm" />
      )}
    </div>
  );
}

function TextBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  const item = block.items?.[0] ?? {};
  function update(patch: any) { onChange({ ...block, items: [{ ...item, ...patch }] }); }
  return (
    <div className="space-y-3">
      <BlockField label="Heading (optional)" value={item.heading ?? ""} onChange={(v) => update({ heading: v })} placeholder="Section heading" />
      <div>
        <label className="text-xs font-semibold text-slate-500 mb-1 block">Paragraph</label>
        <RichTextEditor
          value={item.paragraph ?? ""}
          onChange={(html) => update({ paragraph: html })}
          placeholder="Write the paragraph text…"
          minHeight={140}
        />
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={block.variant === "b"} onChange={(e) => onChange({ ...block, variant: e.target.checked ? "b" : undefined })} />
        Style as pull-quote
      </label>
    </div>
  );
}

function VideoBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  return (
    <div className="space-y-3">
      <BlockField label="Video URL (YouTube, Vimeo, or direct .mp4)" value={block.url ?? ""} onChange={(v) => onChange({ ...block, url: v })} placeholder="https://youtube.com/watch?v=…" />
      <BlockField label="Caption (optional)" value={block.caption ?? ""} onChange={(v) => onChange({ ...block, caption: v })} placeholder="Shown below the video" />
    </div>
  );
}

const CALLOUT_VARIANTS = [
  { key: "note", label: "Note" },
  { key: "tip", label: "Tip" },
  { key: "warning", label: "Warning" },
];

function CalloutBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  return (
    <div className="space-y-3">
      <select value={block.variant ?? "note"} onChange={(e) => onChange({ ...block, variant: e.target.value })} className="input-base text-sm">
        {CALLOUT_VARIANTS.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
      </select>
      <BlockField label="Text" value={block.text ?? ""} onChange={(v) => onChange({ ...block, text: v })} textarea placeholder="Write the callout text…" />
    </div>
  );
}

function CodeBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  return (
    <div className="space-y-3">
      <BlockField label="Language (optional)" value={block.language ?? ""} onChange={(v) => onChange({ ...block, language: v })} placeholder="e.g. Python, TypeScript" />
      <div>
        <label className="text-xs font-semibold text-slate-500 mb-1 block">Code</label>
        <textarea
          value={block.code ?? ""}
          onChange={(e) => onChange({ ...block, code: e.target.value })}
          placeholder={"def hello():\n    print(\"Hello, world!\")"}
          className="w-full font-mono text-sm border border-slate-200 rounded-lg p-3 resize-none h-32 bg-slate-950 text-emerald-400 focus:outline-none"
          spellCheck={false}
        />
      </div>
    </div>
  );
}

function ListBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  const items: any[] = block.items ?? [];
  function updateItem(i: number, paragraph: string) {
    const next = [...items]; next[i] = { paragraph }; onChange({ ...block, items: next });
  }
  function addItem() { onChange({ ...block, items: [...items, { paragraph: "" }] }); }
  function removeItem(i: number) { onChange({ ...block, items: items.filter((_, idx) => idx !== i) }); }
  return (
    <div className="space-y-3">
      <select value={block.variant ?? "bulleted"} onChange={(e) => onChange({ ...block, variant: e.target.value })} className="input-base text-sm">
        <option value="bulleted">Bulleted</option>
        <option value="numbered">Numbered</option>
      </select>
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-2">
          <input value={it.paragraph ?? ""} onChange={(e) => updateItem(i, e.target.value)} className="input-base text-sm flex-1" placeholder={`Item ${i + 1}`} />
          <button onClick={() => removeItem(i)} className="text-slate-400 hover:text-red-500"><X size={14} /></button>
        </div>
      ))}
      <button onClick={addItem} className="text-xs font-medium text-navy-700 hover:text-navy-900 flex items-center gap-1"><Plus size={12} /> Add item</button>
    </div>
  );
}

function ImageBlockForm({ block, onChange, token }: { block: LessonBlock; onChange: (b: LessonBlock) => void; token: string }) {
  const [uploading, setUploading] = useState(false);
  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploadUrl = `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1"}/uploads/content-image`;
      let activeToken = token;
      let res = await fetch(uploadUrl, { method: "POST", headers: { Authorization: `Bearer ${activeToken}` }, body: formData });
      if (res.status === 401) {
        const refreshed = await useAuthStore.getState().refreshTokens();
        if (!refreshed) throw new Error("Session expired");
        activeToken = useAuthStore.getState().accessToken!;
        res = await fetch(uploadUrl, { method: "POST", headers: { Authorization: `Bearer ${activeToken}` }, body: formData });
      }
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message ?? "Upload failed");
      const url = json?.data?.url ?? json?.url;
      onChange({ ...block, url });
    } catch (err: any) { toast.error(err?.message ?? "Upload failed"); }
    finally { setUploading(false); }
  }
  return (
    <div className="space-y-3">
      {block.url && <img src={block.url} alt="" className="max-h-40 rounded-lg border border-slate-200" />}
      <label className="flex items-center gap-2 text-xs font-medium text-navy-700 cursor-pointer w-fit">
        <Upload size={13} /> {uploading ? "Uploading…" : block.url ? "Replace image" : "Upload image"}
        <input type="file" accept="image/*" className="hidden" onChange={handleFile} disabled={uploading} />
      </label>
      <BlockField label="Alt text (optional)" value={block.alt ?? ""} onChange={(v) => onChange({ ...block, alt: v })} placeholder="Describe the image" />
    </div>
  );
}

function EntriesListForm({ block, onChange, showDate, showStepType }: {
  block: LessonBlock; onChange: (b: LessonBlock) => void; showDate?: boolean; showStepType?: boolean;
}) {
  const items: any[] = block.items ?? [];
  function updateItem(i: number, patch: any) {
    const next = [...items]; next[i] = { ...next[i], ...patch }; onChange({ ...block, items: next });
  }
  function addItem() {
    onChange({ ...block, items: [...items, showStepType ? { type: "step", title: "", description: "" } : { title: "", description: "" }] });
  }
  function removeItem(i: number) { onChange({ ...block, items: items.filter((_, idx) => idx !== i) }); }
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={i} className="border border-slate-200 rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Entry {i + 1}</span>
            <button onClick={() => removeItem(i)} className="text-slate-400 hover:text-red-500"><X size={13} /></button>
          </div>
          {showStepType && (
            <select value={it.type ?? "step"} onChange={(e) => updateItem(i, { type: e.target.value })} className="input-base text-sm">
              <option value="intro">Intro</option>
              <option value="step">Step</option>
              <option value="summary">Summary</option>
            </select>
          )}
          {showDate && (
            <input value={it.date ?? ""} onChange={(e) => updateItem(i, { date: e.target.value })} className="input-base text-sm" placeholder="Date (e.g. 2024)" />
          )}
          <input value={it.title ?? ""} onChange={(e) => updateItem(i, { title: e.target.value })} className="input-base text-sm" placeholder="Title" />
          <textarea value={it.description ?? ""} onChange={(e) => updateItem(i, { description: e.target.value })} className="input-base text-sm resize-none h-16" placeholder="Description" />
        </div>
      ))}
      <button onClick={addItem} className="text-xs font-medium text-navy-700 hover:text-navy-900 flex items-center gap-1"><Plus size={12} /> Add entry</button>
    </div>
  );
}

function FlashcardsBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  const items: any[] = block.items ?? [];
  function updateItem(i: number, side: "front" | "back", description: string) {
    const next = [...items]; next[i] = { ...next[i], [side]: { description } }; onChange({ ...block, items: next });
  }
  function addItem() { onChange({ ...block, items: [...items, { front: { description: "" }, back: { description: "" } }] }); }
  function removeItem(i: number) { onChange({ ...block, items: items.filter((_, idx) => idx !== i) }); }
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={i} className="border border-slate-200 rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Card {i + 1}</span>
            <button onClick={() => removeItem(i)} className="text-slate-400 hover:text-red-500"><X size={13} /></button>
          </div>
          <input value={it.front?.description ?? ""} onChange={(e) => updateItem(i, "front", e.target.value)} className="input-base text-sm" placeholder="Front" />
          <input value={it.back?.description ?? ""} onChange={(e) => updateItem(i, "back", e.target.value)} className="input-base text-sm" placeholder="Back" />
        </div>
      ))}
      <button onClick={addItem} className="text-xs font-medium text-navy-700 hover:text-navy-900 flex items-center gap-1"><Plus size={12} /> Add card</button>
    </div>
  );
}

function SortingBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  const piles: any[] = block.piles ?? [];
  const items: any[] = block.items ?? [];

  function updatePile(i: number, title: string) {
    const next = [...piles]; next[i] = { ...next[i], title }; onChange({ ...block, piles: next });
  }
  function addPile() { onChange({ ...block, piles: [...piles, { id: newBlockId(), title: "" }] }); }
  function removePile(i: number) {
    const removed = piles[i];
    onChange({ ...block, piles: piles.filter((_, idx) => idx !== i), items: items.filter((it) => it.pileId !== removed.id) });
  }
  function updateSortItem(i: number, patch: any) {
    const next = [...items]; next[i] = { ...next[i], ...patch }; onChange({ ...block, items: next });
  }
  function addSortItem() { onChange({ ...block, items: [...items, { title: "", pileId: piles[0]?.id ?? "" }] }); }
  function removeSortItem(i: number) { onChange({ ...block, items: items.filter((_, idx) => idx !== i) }); }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold text-slate-500 mb-2">Categories</p>
        <div className="space-y-2">
          {piles.map((p, i) => (
            <div key={p.id} className="flex items-center gap-2">
              <input value={p.title ?? ""} onChange={(e) => updatePile(i, e.target.value)} className="input-base text-sm flex-1" placeholder={`Category ${i + 1}`} />
              <button onClick={() => removePile(i)} className="text-slate-400 hover:text-red-500"><X size={14} /></button>
            </div>
          ))}
        </div>
        <button onClick={addPile} className="text-xs font-medium text-navy-700 hover:text-navy-900 flex items-center gap-1 mt-2"><Plus size={12} /> Add category</button>
      </div>
      <div>
        <p className="text-xs font-semibold text-slate-500 mb-2">Items to sort</p>
        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={i} className="flex items-center gap-2">
              <input value={it.title ?? ""} onChange={(e) => updateSortItem(i, { title: e.target.value })} className="input-base text-sm flex-1" placeholder="Item text" />
              <select value={it.pileId ?? ""} onChange={(e) => updateSortItem(i, { pileId: e.target.value })} className="input-base text-sm w-40">
                <option value="">Category…</option>
                {piles.map((p) => <option key={p.id} value={p.id}>{p.title || "Untitled"}</option>)}
              </select>
              <button onClick={() => removeSortItem(i)} className="text-slate-400 hover:text-red-500"><X size={14} /></button>
            </div>
          ))}
        </div>
        <button onClick={addSortItem} disabled={!piles.length} className="text-xs font-medium text-navy-700 hover:text-navy-900 flex items-center gap-1 mt-2 disabled:opacity-40"><Plus size={12} /> Add item</button>
      </div>
    </div>
  );
}

function KnowledgeCheckBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  const q = block.items?.[0] ?? { title: "", answers: [] };
  const answers: any[] = q.answers ?? [];

  function updateQuestion(title: string) { onChange({ ...block, items: [{ ...q, title }] }); }
  function updateAnswer(i: number, patch: any) {
    const next = [...answers]; next[i] = { ...next[i], ...patch }; onChange({ ...block, items: [{ ...q, answers: next }] });
  }
  function setCorrect(i: number) {
    onChange({ ...block, items: [{ ...q, answers: answers.map((a, idx) => ({ ...a, correct: idx === i })) }] });
  }
  function addAnswer() { onChange({ ...block, items: [{ ...q, answers: [...answers, { title: "", correct: false, feedback: "" }] }] }); }
  function removeAnswer(i: number) { onChange({ ...block, items: [{ ...q, answers: answers.filter((_, idx) => idx !== i) }] }); }

  return (
    <div className="space-y-3">
      <BlockField label="Question" value={q.title ?? ""} onChange={updateQuestion} placeholder="Which of the following…?" />
      <p className="text-xs font-semibold text-slate-500">Answer options (select the correct one)</p>
      {answers.map((a, i) => (
        <div key={i} className="border border-slate-200 rounded-lg p-3 space-y-2">
          <div className="flex items-center gap-2">
            <input type="radio" checked={!!a.correct} onChange={() => setCorrect(i)} title="Correct answer" />
            <input value={a.title ?? ""} onChange={(e) => updateAnswer(i, { title: e.target.value })} className="input-base text-sm flex-1" placeholder={`Option ${i + 1}`} />
            <button onClick={() => removeAnswer(i)} className="text-slate-400 hover:text-red-500"><X size={14} /></button>
          </div>
          <input value={a.feedback ?? ""} onChange={(e) => updateAnswer(i, { feedback: e.target.value })} className="input-base text-sm" placeholder="Feedback shown for this option" />
        </div>
      ))}
      <button onClick={addAnswer} className="text-xs font-medium text-navy-700 hover:text-navy-900 flex items-center gap-1"><Plus size={12} /> Add option</button>
    </div>
  );
}

function BlockForm({ block, onChange, token }: { block: LessonBlock; onChange: (b: LessonBlock) => void; token: string }) {
  if (block.type === "text") return <TextBlockForm block={block} onChange={onChange} />;
  if (block.type === "list") return <ListBlockForm block={block} onChange={onChange} />;
  if (block.type === "image") return <ImageBlockForm block={block} onChange={onChange} token={token} />;
  if (block.type === "divider") return <p className="text-xs text-slate-400 italic">A horizontal divider — no content needed.</p>;
  if (block.type === "knowledgeCheck") return <KnowledgeCheckBlockForm block={block} onChange={onChange} />;
  if (block.type === "video") return <VideoBlockForm block={block} onChange={onChange} />;
  if (block.type === "callout") return <CalloutBlockForm block={block} onChange={onChange} />;
  if (block.type === "code") return <CodeBlockForm block={block} onChange={onChange} />;
  if (block.type === "interactive") {
    if (block.family === "flashcard") return <FlashcardsBlockForm block={block} onChange={onChange} />;
    if (block.variant === "accordion" || block.variant === "tabs") return <EntriesListForm block={block} onChange={onChange} />;
    if (block.variant === "timeline") return <EntriesListForm block={block} onChange={onChange} showDate />;
    if (block.variant === "process") return <EntriesListForm block={block} onChange={onChange} showStepType />;
    if (block.variant === "sorting") return <SortingBlockForm block={block} onChange={onChange} />;
  }
  return <p className="text-xs text-slate-400">Unknown block type.</p>;
}

function BlockCard({ block, index, total, onChange, onRemove, onMoveUp, onMoveDown, token }: {
  block: LessonBlock; index: number; total: number;
  onChange: (b: LessonBlock) => void; onRemove: () => void; onMoveUp: () => void; onMoveDown: () => void;
  token: string;
}) {
  const [open, setOpen] = useState(true);
  const meta = blockTypeMeta(block);
  const Icon = meta?.icon ?? Type;
  return (
    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5 bg-slate-50 border-b border-slate-100">
        <GripVertical size={14} className="text-slate-300 flex-shrink-0" />
        <Icon size={14} className="text-navy-600 flex-shrink-0" />
        <button onClick={() => setOpen((o) => !o)} className="text-xs font-semibold text-navy-800 flex-1 text-left">
          {meta?.label ?? block.type}
        </button>
        <button onClick={onMoveUp} disabled={index === 0} className="text-slate-400 hover:text-navy-700 disabled:opacity-30 p-1"><ChevronUp size={14} /></button>
        <button onClick={onMoveDown} disabled={index === total - 1} className="text-slate-400 hover:text-navy-700 disabled:opacity-30 p-1"><ChevronDown size={14} /></button>
        <button onClick={onRemove} className="text-slate-400 hover:text-red-500 p-1"><Trash2 size={14} /></button>
      </div>
      {open && <div className="p-3">
        <BlockForm block={block} onChange={onChange} token={token} />
      </div>}
    </div>
  );
}

function BlocksEditor({ lesson, token, onSaved, onContentSaved }: {
  lesson: Lesson; token: string; onSaved: () => void; onContentSaved: (html: string) => void;
}) {
  const [blocks, setBlocks] = useState<LessonBlock[]>(() => (lesson.blocks_json ?? []).map((b: any) => ({ _id: b._id ?? newBlockId(), ...b })));
  const [saving, setSaving] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");

  useEffect(() => {
    setBlocks((lesson.blocks_json ?? []).map((b: any) => ({ _id: b._id ?? newBlockId(), ...b })));
  }, [lesson.id]);

  useEffect(() => {
    if (!showPreview) return;
    const t = setTimeout(async () => {
      try {
        const res: any = await api.post(`/prof/courses/lessons/${lesson.id}/blocks/preview`, { blocks }, token);
        setPreviewHtml(res?.data?.content_body ?? res?.content_body ?? "");
      } catch { /* preview is best-effort */ }
    }, 600);
    return () => clearTimeout(t);
  }, [blocks, lesson.id, token, showPreview]);

  function addBlock(key: string) {
    const meta = BLOCK_TYPES.find((t) => t.key === key);
    if (!meta) return;
    setBlocks((prev) => [...prev, meta.create()]);
    setShowPalette(false);
  }
  function updateBlock(i: number, next: LessonBlock) { setBlocks((prev) => prev.map((b, idx) => (idx === i ? next : b))); }
  function removeBlock(i: number) { setBlocks((prev) => prev.filter((_, idx) => idx !== i)); }
  function moveBlock(i: number, dir: -1 | 1) {
    setBlocks((prev) => {
      const next = [...prev];
      const j = i + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      const res: any = await api.put(`/prof/courses/lessons/${lesson.id}/blocks`, { blocks }, token);
      const html = res?.data?.content_body ?? res?.content_body ?? "";
      onContentSaved(html);
      toast.success("Saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end">
        <button onClick={() => setShowPreview((p) => !p)} className={cn("text-xs px-3 py-1 rounded-lg border transition-colors", showPreview ? "bg-orange-50 border-orange-200 text-orange-700" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
          {showPreview ? "Hide Preview" : "Show Preview"}
        </button>
      </div>

      {blocks.length === 0 && (
        <div className="text-center py-8 border-2 border-dashed border-slate-200 rounded-xl text-slate-400 text-sm">
          No blocks yet — add one below to start building this page.
        </div>
      )}
      <div className="space-y-3">
        {blocks.map((b, i) => (
          <BlockCard
            key={b._id}
            block={b}
            index={i}
            total={blocks.length}
            token={token}
            onChange={(next) => updateBlock(i, next)}
            onRemove={() => removeBlock(i)}
            onMoveUp={() => moveBlock(i, -1)}
            onMoveDown={() => moveBlock(i, 1)}
          />
        ))}
      </div>

      <div className="relative">
        <button onClick={() => setShowPalette((p) => !p)} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-navy-200 hover:border-navy-400 text-navy-600 hover:bg-navy-50 transition-all text-sm font-medium">
          <Plus size={14} /> Add block
        </button>
        {showPalette && (
          <div className="absolute z-10 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg p-2 grid grid-cols-2 gap-1.5">
            {BLOCK_TYPES.map((t) => {
              const TIcon = t.icon;
              return (
                <button key={t.key} onClick={() => addBlock(t.key)} className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-50 text-sm text-slate-700 text-left">
                  <TIcon size={14} className="text-navy-500 flex-shrink-0" /> {t.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {showPreview && (
        <div className="border border-slate-200 rounded-xl overflow-hidden" style={{ height: 400 }}>
          <iframe srcDoc={previewHtml} className="w-full h-full" title="Block Preview" sandbox="allow-scripts" style={{ border: "none" }} />
        </div>
      )}

      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
      </button>
    </div>
  );
}

// ─── HTML Editor ─────────────────────────────────────────────────────────────

function VisualToolbarButton({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={title}
      className="flex items-center justify-center w-7 h-7 rounded-md text-slate-600 hover:bg-slate-100 transition-colors"
    >
      {children}
    </button>
  );
}

function HtmlEditor({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
  const [code, setCode] = useState(lesson.content ?? "");
  const [mode, setMode] = useState<"blocks" | "code" | "visual" | "preview">(
    () => (lesson.blocks_json?.length || !lesson.content) ? "blocks" : "code"
  );
  const [saving, setSaving] = useState(false);
  const liveRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCode(lesson.content ?? "");
    setMode((lesson.blocks_json?.length || !lesson.content) ? "blocks" : "code");
  }, [lesson.id]);

  // Visual mode edits the exact same markup Preview renders, in place —
  // not a schema-based editor like TipTap (which only knows headings/
  // paragraphs/lists/links and silently drops anything else), so Rise-
  // imported checkpoints (tabs, knowledge checks, sorting) and custom
  // styling survive untouched; only the text nodes the professor actually
  // edits change. Scripts don't execute via innerHTML (browsers block
  // that), so the sorting exercise's click-to-categorize is re-wired via
  // the same enhancer used everywhere else content renders this way —
  // tabs/knowledge-check need no JS at all (pure CSS + radio inputs).
  useEffect(() => {
    if (mode !== "visual" || !liveRef.current) return;
    liveRef.current.innerHTML = code;
    return enhanceSortingExercises(liveRef.current);
  }, [mode, lesson.id]);

  function exec(command: string, value?: string) {
    liveRef.current?.focus();
    document.execCommand(command, false, value);
  }

  async function save() {
    const finalCode = mode === "visual" && liveRef.current ? liveRef.current.innerHTML : code;
    if (mode === "visual") setCode(finalCode);
    setSaving(true);
    try {
      await api.put(`/prof/courses/lessons/${lesson.id}`, { content_body: finalCode }, token);
      toast.success("Saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
          {mode === "blocks" ? "Blocks" : mode === "code" ? "HTML Code" : mode === "visual" ? "Visual Editor" : "Preview"}
        </label>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setMode("blocks")} className={cn("text-xs px-3 py-1 rounded-lg border transition-colors flex items-center gap-1", mode === "blocks" ? "bg-orange-50 border-orange-200 text-orange-700" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
            <LayoutGrid size={11} /> Blocks
          </button>
          <button onClick={() => setMode("code")} className={cn("text-xs px-3 py-1 rounded-lg border transition-colors", mode === "code" ? "bg-orange-50 border-orange-200 text-orange-700" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
            Code
          </button>
          <button onClick={() => setMode("visual")} className={cn("text-xs px-3 py-1 rounded-lg border transition-colors", mode === "visual" ? "bg-orange-50 border-orange-200 text-orange-700" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
            Visual
          </button>
          <button onClick={() => setMode("preview")} className={cn("text-xs px-3 py-1 rounded-lg border transition-colors", mode === "preview" ? "bg-orange-50 border-orange-200 text-orange-700" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
            Preview
          </button>
        </div>
      </div>
      {mode === "blocks" ? (
        <BlocksEditor
          lesson={lesson}
          token={token}
          onSaved={onSaved}
          onContentSaved={(html) => setCode(html)}
        />
      ) : mode === "preview" ? (
        <div className="border border-slate-200 rounded-xl overflow-hidden" style={{ height: 500 }}>
          <iframe srcDoc={code} className="w-full h-full" title="HTML Preview" sandbox="allow-scripts" style={{ border: "none" }} />
        </div>
      ) : mode === "visual" ? (
        <div>
          <div className="flex items-center gap-1 flex-wrap p-1.5 border border-slate-200 border-b-0 rounded-t-xl bg-slate-50">
            <VisualToolbarButton title="Bold" onClick={() => exec("bold")}><Bold size={14} /></VisualToolbarButton>
            <VisualToolbarButton title="Italic" onClick={() => exec("italic")}><Italic size={14} /></VisualToolbarButton>
            <div className="w-px h-5 bg-slate-200 mx-0.5" />
            <VisualToolbarButton title="Heading" onClick={() => exec("formatBlock", "<h2>")}><span className="text-xs font-bold px-0.5">H2</span></VisualToolbarButton>
            <VisualToolbarButton title="Subheading" onClick={() => exec("formatBlock", "<h3>")}><span className="text-xs font-bold px-0.5">H3</span></VisualToolbarButton>
            <VisualToolbarButton title="Paragraph" onClick={() => exec("formatBlock", "<p>")}><span className="text-xs font-bold px-0.5">P</span></VisualToolbarButton>
            <div className="w-px h-5 bg-slate-200 mx-0.5" />
            <VisualToolbarButton title="Bullet list" onClick={() => exec("insertUnorderedList")}><List size={14} /></VisualToolbarButton>
            <VisualToolbarButton title="Numbered list" onClick={() => exec("insertOrderedList")}><ListOrdered size={14} /></VisualToolbarButton>
            <VisualToolbarButton title="Link" onClick={() => { const url = window.prompt("URL", "https://"); if (url) exec("createLink", url); }}><Link2 size={14} /></VisualToolbarButton>
          </div>
          <div
            ref={liveRef}
            contentEditable
            suppressContentEditableWarning
            className="border border-slate-200 rounded-b-xl p-4 overflow-y-auto focus:outline-none"
            style={{ height: 500 }}
          />
        </div>
      ) : (
        <textarea
          value={code}
          onChange={e => setCode(e.target.value)}
          className="w-full font-mono text-sm border border-slate-200 rounded-xl p-4 resize-none focus:outline-none focus:ring-2 focus:ring-orange-200 bg-slate-950 text-emerald-400"
          style={{ height: 500 }}
          placeholder={"<h1>Hello World</h1>\n<p>Write your HTML here…</p>"}
          spellCheck={false}
        />
      )}
      {mode !== "blocks" && (
        <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
        </button>
      )}
    </div>
  );
}

// ─── Assignment Editor ────────────────────────────────────────────────────────

// Small labeled toggle switch, shared across the settings sections below.
function ToggleRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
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

function toLocalDatetimeInput(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Computed client-side from the same settings the professor is editing —
// mirrors exactly what the student will see (see the student player's
// availability-state logic).
function assignmentStatus(l: {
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

function AssignmentEditor({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
  const [desc, setDesc] = useState(lesson.content ?? "");
  const [maxScore, setMaxScore] = useState(lesson.max_score ?? 100);
  const [dueDate, setDueDate] = useState(lesson.due_date ? lesson.due_date.split("T")[0] : "");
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
  const [rubric, setRubric] = useState<{ criterion: string; description?: string; points: number }[]>(lesson.rubric_json ?? []);

  const [duplicating, setDuplicating] = useState(false);

  useEffect(() => {
    setDesc(lesson.content ?? "");
    setMaxScore(lesson.max_score ?? 100);
    setDueDate(lesson.due_date ? lesson.due_date.split("T")[0] : "");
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
      await api.put(`/prof/courses/lessons/${lesson.id}`, {
        content_body: desc,
        max_score: maxScore,
        due_date: dueDate ? new Date(dueDate).toISOString() : null,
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
      toast.success("Saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  async function duplicate() {
    setDuplicating(true);
    try {
      await api.post(`/prof/courses/lessons/${lesson.id}/duplicate`, {}, token);
      toast.success("Assignment duplicated as a draft");
      onSaved();
    } catch { toast.error("Failed to duplicate"); }
    finally { setDuplicating(false); }
  }

  const status = assignmentStatus({ accept_submissions: acceptSubmissions, available_from: availableFrom, due_date: dueDate, allow_late_submissions: allowLate, late_submission_deadline: lateDeadline });

  return (
    <div className="space-y-5">
      {/* Status summary strip */}
      <div className={cn("flex items-center justify-between gap-3 flex-wrap px-4 py-3 rounded-xl border text-xs", status.color)}>
        <span className="font-semibold">{status.label}</span>
        <div className="flex items-center gap-3 text-[11px] opacity-80">
          {dueDate && <span>Due {new Date(dueDate).toLocaleDateString()}</span>}
          {allowLate && lateDeadline && <span>Late until {new Date(lateDeadline).toLocaleDateString()}</span>}
          <span>{maxAttempts} attempt{maxAttempts !== 1 ? "s" : ""}</span>
          <span>Max {maxScore}</span>
        </div>
      </div>

      <div>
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

        {htmlMode ? (
          preview ? (
            <div
              className="min-h-[180px] rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 leading-relaxed
                [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-3 [&_h1]:mt-2
                [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-4
                [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-3
                [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-3
                [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-3 [&_li]:mb-1
                [&_strong]:font-semibold [&_a]:text-navy-600 [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(desc) }}
            />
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
          <RichTextEditor value={desc} onChange={setDesc} placeholder="Describe what students need to do…" minHeight={200} />
        )}
        <p className="text-[11px] text-slate-400 mt-1">
          {htmlMode
            ? "HTML mode — use <h2>, <p>, <ul>, <ol>, <li>, <strong> tags for rich formatting."
            : "Rich text — headings, bold/italic, lists, links. Switch to HTML for full control."}
        </p>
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
            <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className="input-base text-sm" />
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
                  This penalty is shown to you and the student as a reminder — it is not automatically subtracted from the grade you enter.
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
        <LessonResourcesEditor lessonId={lesson.id} token={token} />
      </div>
    </div>
  );
}

function RubricEditor({ rubric, onChange }: { rubric: { criterion: string; description?: string; points: number }[]; onChange: (r: { criterion: string; description?: string; points: number }[]) => void }) {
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

function LessonResourcesEditor({ lessonId, token }: { lessonId: string; token: string }) {
  const { data: resourcesRaw, mutate } = useSWR(
    token && lessonId ? [`/prof/courses/lessons/${lessonId}/resources`, token] as const : null,
    ([url, t]) => api.get<any>(url, t)
  );
  const resources: LessonResource[] = (() => {
    const d = (resourcesRaw as any)?.data ?? resourcesRaw;
    return Array.isArray(d) ? d : [];
  })();
  const [uploading, setUploading] = useState(false);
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
        await api.post(`/prof/courses/lessons/${lessonId}/resources`, {
          title: file.name.replace(/\.[^/.]+$/, ""),
          url: fileUrl,
          file_name: file.name,
        }, token);
      }
      toast.success(files.length > 1 ? `${files.length} resources added` : "Resource added");
      mutate();
    } catch (err: any) {
      toast.error(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function deleteResource(r: LessonResource) {
    if (!confirm(`Delete "${r.title}"?`)) return;
    await toast.promise(
      api.delete(`/prof/courses/lessons/${lessonId}/resources/${r.id}`, token).then(() => mutate()),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-slate-400 -mt-1 mb-1">Files students can download before submitting — instructions, datasets, templates.</p>
      {resources.length === 0 ? (
        <p className="text-xs text-slate-400">No resources yet.</p>
      ) : (
        <div className="space-y-1.5">
          {resources.map((r) => (
            <div key={r.id} className="flex items-center gap-3 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <div className="w-7 h-7 rounded-lg bg-navy-100 flex items-center justify-center flex-shrink-0">
                <Paperclip size={12} className="text-navy-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-slate-800 truncate">{r.title}</p>
              </div>
              <a href={r.url} target="_blank" rel="noreferrer" className="p-1.5 rounded hover:bg-slate-200 text-slate-400 hover:text-navy-700" title="Download">
                <Download size={13} />
              </a>
              <button onClick={() => deleteResource(r)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600" title="Delete">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      <label className={cn("btn-outline !py-1.5 !px-3 !text-xs w-fit cursor-pointer", uploading && "opacity-60 pointer-events-none")}>
        {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Add Resource
        <input type="file" multiple className="hidden" onChange={uploadFiles} disabled={uploading} />
      </label>
    </div>
  );
}

// ─── Lesson Settings Panel ────────────────────────────────────────────────────

function LessonSettings({ lesson, token, onSaved }: { lesson: Lesson; token: string; onSaved: () => void }) {
  const [title, setTitle] = useState(lesson.title);
  const [type, setType] = useState(lesson.type);
  const [duration, setDuration] = useState(lesson.duration_minutes);
  const [published, setPublished] = useState(lesson.is_published);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setTitle(lesson.title); setType(lesson.type); setDuration(lesson.duration_minutes); setPublished(lesson.is_published); }, [lesson.id]);

  async function save() {
    setSaving(true);
    try {
      await api.put(`/prof/courses/lessons/${lesson.id}`, { title, type, duration_minutes: duration, is_published: published }, token);
      toast.success("Settings saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Lesson Title</label>
        <input value={title} onChange={e => setTitle(e.target.value)} className="input-base text-sm" />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Type</label>
          <select value={type} onChange={e => setType(e.target.value)} className="input-base text-sm">
            <option value="reading">Reading</option>
            <option value="video">Video</option>
            <option value="html">HTML Page</option>
            <option value="download">Download / PDF</option>
            <option value="quiz">Quiz</option>
            <option value="assignment">Assignment</option>
            <option value="live_session">Live Session</option>
          </select>
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Duration (min)</label>
          <input type="number" min={0} value={duration} onChange={e => setDuration(+e.target.value)} className="input-base text-sm" />
        </div>
      </div>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} className="rounded" />
        <span className="text-sm text-slate-700">Published (visible to students)</span>
      </label>
      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Settings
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
          <div className={lesson.type === "html" ? "" : "max-w-3xl mx-auto"}>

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
                <ReadingContent html={lesson.content} className="prose prose-sm max-w-none text-slate-700 leading-relaxed mb-6" />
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
                <div key={lesson.id} className="rounded-xl overflow-hidden border border-slate-200 mb-6" style={{ width: "100%", height: "calc(100vh - 260px)", minHeight: 500 }}>
                  <iframe key={lesson.id} srcDoc={lesson.content ?? ""} className="w-full h-full" title={lesson.title} sandbox="allow-scripts" style={{ border: "none" }} />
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
                  <div className="text-sm text-slate-700 leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(lesson.content) }} />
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
                <label className="text-xs font-semibold text-slate-600 mb-1.5 block">Module Title</label>
                <input value={moduleTitle} onChange={(e) => setModuleTitle(e.target.value)} className="input-base" placeholder="e.g. Prompt Engineering Fundamentals" autoFocus />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1.5 block">
                  Describe this module <span className="text-slate-400 font-normal">(optional if you upload a document below)</span>
                </label>
                <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="input-base h-20 resize-none text-sm" placeholder="What should this module teach? Any topics, tone, or level to focus on…" />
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
                <label className="text-xs font-semibold text-slate-600 mb-1.5 block">
                  Number of Lessons <span className="text-slate-400 font-normal">(optional — leave blank to let AI decide)</span>
                </label>
                <input type="number" min={1} max={20} value={numLessons} onChange={(e) => updateNumLessons(e.target.value)} className="input-base w-28 text-sm" placeholder="Auto" />
              </div>

              {lessonTypes.length > 0 && (
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1.5 block">Type of Each Lesson</label>
                  <div className="grid grid-cols-2 gap-2">
                    {lessonTypes.map((t, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-xs text-slate-400 w-14 flex-shrink-0">Lesson {i + 1}</span>
                        <select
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
    if (!confirm("Publish all modules and lessons in this course? Students will immediately have access.")) return;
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
    if (!confirm(`Delete "${mod.title}" and all its lessons?`)) return;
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
      api.post(`/prof/courses/modules/${mod.id}/lessons`, { title: newLessonTitle, type: newLessonType, duration_minutes: 10 }, token)
        .then(() => { setAddingLessonToModule(null); mutate(); }),
      { loading: "Creating…", success: "Lesson created", error: "Failed" }
    );
  }

  async function handleDeleteLesson(lesson: Lesson, mod: Module) {
    if (!confirm(`Delete "${lesson.title}"?`)) return;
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
                  <p className="text-xs text-slate-400">{LESSON_TYPE_LABEL[selectedLesson.lesson.type] ?? selectedLesson.lesson.type} · {selectedLesson.module.title}</p>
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
                    {selectedLesson.lesson.type === "video" && <VideoEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "html" && <HtmlEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "download" && <DownloadEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "quiz" && <QuizEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "assignment" && <AssignmentEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "live_session" && <ReadingEditor lesson={selectedLesson.lesson} token={token} onSaved={mutate} />}
                  </>
                )}

                {activeTab === "settings" && (
                  <LessonSettings lesson={selectedLesson.lesson} token={token} onSaved={mutate} />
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
              <option value="reading">Reading</option>
              <option value="video">Video</option>
              <option value="html">HTML Page</option>
              <option value="download">Download / PDF</option>
              <option value="quiz">Quiz</option>
              <option value="assignment">Assignment</option>
              <option value="live_session">Live Session</option>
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
