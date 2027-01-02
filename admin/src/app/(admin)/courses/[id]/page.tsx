"use client";

import React, { useState, useEffect, useRef, useId } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Loader2, Save, Plus, Trash2, X, Check,
  BookOpen, Users, Settings, ChevronLeft, ChevronRight, AlertCircle, RefreshCw,
  Globe, Archive, ArchiveRestore, UserPlus, UserMinus,
  DollarSign, Clock, Layers, Eye, EyeOff, FileText, Upload, Download, Edit3, Wand2, Sparkles, Languages,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";
import { deleteCourseGuarded } from "@/lib/course-delete";
import { cn } from "@/lib/utils";
import { uploadHeroImage, deleteOldUpload } from "@/components/HeroImageFrame";
import CardImageUpload from "@/components/CardImageUpload";
import { useConfirm } from "@/components/ConfirmDialog";

const LEVELS = ["beginner", "intermediate", "advanced"] as const;
const STATUSES = ["draft", "active", "archived"] as const;

type Course = {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  description?: string;
  thumbnail_url?: string;
  price: number;
  compare_at_price?: number | null;
  status: string;
  level: string;
  duration_hours: number;
  pdu_value: number;
  passing_score?: number;
  certification_id?: string;
  cert_acronym?: string;
  cert_title?: string;
  module_count: number;
  enrollment_count: number;
  is_featured?: boolean;
  ai_professor_enabled?: boolean;
  is_listed?: boolean;
  certification_fee_included?: boolean;
  instructors?: { user_id: string; is_lead: boolean; first_name: string; last_name: string }[];
  content?: CourseContent;
  programs?: { id: string; title: string; slug: string; status: string; is_required: boolean; special_type: "capstone" | "internship" | null }[];
  translations?: Record<string, Record<string, any>>;
};

type Language = { code: string; name: string; native_name: string; is_rtl: boolean };

type Tab = "overview" | "instructors" | "content" | "documents" | "translations";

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

// "What's new" notes on a course: short, dated, shown to students in the
// player. Optionally sends a notification to the course's current students.
function WhatsNewCard({ courseId, token }: { courseId: string; token: string }) {
  const fieldId = useId();
  const confirm = useConfirm();
  const { data: raw, mutate } = useSWR(
    token && courseId ? [`/admin/courses/${courseId}/updates`, token] : null,
    ([url, t]) => api.get<any>(url, t)
  );
  const updates: { id: string; summary: string; published_on: string }[] = (() => {
    const d = (raw as any)?.data ?? raw;
    return Array.isArray(d) ? d : [];
  })();
  const [summary, setSummary] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notify, setNotify] = useState(false);
  const [saving, setSaving] = useState(false);

  async function add() {
    if (!summary.trim()) { toast.error("Write what changed"); return; }
    setSaving(true);
    try {
      const res: any = await api.post(`/admin/courses/${courseId}/updates`, { summary: summary.trim(), published_on: date, notify }, token);
      const n = (res?.data ?? res)?.notified;
      toast.success(notify ? `Note added, ${n ?? 0} student${n === 1 ? "" : "s"} notified` : "Note added");
      setSummary(""); setNotify(false);
      mutate();
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to add note");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    if (!(await confirm({ description: "Delete this note? Notifications already sent stay sent.", danger: true }))) return;
    await toast.promise(
      api.delete(`/admin/courses/${courseId}/updates/${id}`, token).then(() => mutate()),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  return (
    <div className="card p-6 space-y-4">
      <div>
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">What's new</p>
        <p className="text-[11px] text-slate-400 mt-1">
          Short notes on what changed, shown to students on the course page (latest 5). Lessons published after a student
          started the course are marked &quot;New · optional&quot; for them and don't count against their progress or exam eligibility.
        </p>
      </div>
      {updates.length > 0 && (
        <div className="space-y-2">
          {updates.map((u) => (
            <div key={u.id} className="flex items-start gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
              <span className="text-[11px] text-slate-400 w-20 flex-shrink-0 pt-0.5">{new Date(u.published_on).toLocaleDateString()}</span>
              <p className="text-sm text-slate-700 flex-1 whitespace-pre-line">{u.summary}</p>
              <button onClick={() => remove(u.id)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600" title="Delete">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="p-4 border-2 border-dashed border-slate-200 rounded-xl space-y-3">
        <div>
          <label htmlFor={`${fieldId}-summary`} className="block text-xs font-semibold text-slate-700 mb-1.5">What changed</label>
          <textarea
            id={`${fieldId}-summary`}
            className="input-base text-sm"
            rows={2}
            maxLength={500}
            placeholder="e.g., Added a lab on evaluating models and refreshed the regulation module for 2027."
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor={`${fieldId}-date`} className="text-xs font-semibold text-slate-700">Date</label>
            <input id={`${fieldId}-date`} type="date" className="input-base py-1 text-sm w-auto" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            Notify current students
          </label>
          <button onClick={add} disabled={saving} className="btn-primary text-sm ml-auto flex items-center gap-2">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add note
          </button>
        </div>
      </div>
    </div>
  );
}

function DocumentsTab({ courseId, token }: { courseId: string; token: string }) {
  const fieldId = useId();
  const confirm = useConfirm();
  const { data: docsRaw, mutate } = useSWR(
    token && courseId ? [`/admin/courses/${courseId}/documents`, token] : null,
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
        await api.post(`/admin/courses/${courseId}/documents`, {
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
      api.patch(`/admin/courses/${courseId}/documents/${doc.id}`, { title: editTitle.trim() }, token)
        .then(() => { setEditingId(null); mutate(); }),
      { loading: "Saving…", success: "Renamed", error: "Failed" }
    );
  }

  async function deleteDocument(doc: CourseDocument) {
    if (!(await confirm({ description: `Delete "${doc.title}"?`, danger: true }))) return;
    await toast.promise(
      api.delete(`/admin/courses/${courseId}/documents/${doc.id}`, token).then(() => mutate()),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  return (
    <div className="space-y-4">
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

export default function CourseDetailPage() {
  const fieldId = useId();
  const params = useParams();
  const router = useRouter();
  const courseId = params.id as string;
  const token = useAuthStore((s) => s.accessToken)!;
  const refreshTokens = useAuthStore((s) => s.refreshTokens);
  const confirm = useConfirm();
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [saving, setSaving] = useState(false);
  const [fillingFromBuild, setFillingFromBuild] = useState(false);

  const { data: courseRaw, isLoading, error, mutate } = useSWR(
    token && courseId ? [`/admin/courses/${courseId}`, token] : null,
    ([url, t]) => api.get<any>(url, t),
    // Same reasoning as the certification editor: the effect below syncs
    // `course` straight into the form unconditionally, so a background
    // refetch on tab focus would wipe out unsaved edits.
    { revalidateOnFocus: false }
  );

  const { data: certsRaw } = useSWR(
    token ? ["/admin/certifications", token] : null,
    ([url, t]) => api.get<any>(url, t)
  );

  const { data: usersRaw } = useSWR(
    token ? ["/users?limit=200", token] : null,
    ([url, t]) => api.get<any>(url, t)
  );

  const { data: allCoursesRaw } = useSWR(
    token ? ["/admin/courses", token] : null,
    ([url, t]) => api.get<any>(url, t)
  );

  const course: Course = (() => {
    const d = (courseRaw as any)?.data ?? courseRaw;
    return d || {};
  })();

  const certs: any[] = (() => {
    const d = (certsRaw as any)?.data ?? certsRaw;
    return Array.isArray(d) ? d : [];
  })();

  const users: any[] = (() => {
    const d = (usersRaw as any)?.data?.data ?? (usersRaw as any)?.data ?? usersRaw;
    return Array.isArray(d) ? d : [];
  })();

  const professors = users.filter(
    (u: any) => u.role === "professor" || u.role === "admin" || u.role === "super_admin"
  );

  const allCourses: any[] = (() => {
    const d = (allCoursesRaw as any)?.data ?? allCoursesRaw;
    return (Array.isArray(d) ? d : []).filter((c: any) => c.id !== courseId);
  })();

  const { data: languagesData } = useSWR<Language[]>(
    token ? ["/languages", token] : null,
    ([url, t]: [string, string]) => api.get<any>(url, t).then((r: any) => r.data ?? r)
  );
  const languages = languagesData ?? [];
  const nonEnglishLanguages = languages.filter((l) => l.code !== "en");

  const [activeLocale, setActiveLocale] = useState("");
  const [translationDrafts, setTranslationDrafts] = useState<Record<string, Record<string, any>>>({});
  const [translationsInitialized, setTranslationsInitialized] = useState(false);
  const [savingTranslation, setSavingTranslation] = useState<string | null>(null);
  const [retranslating, setRetranslating] = useState<string | null>(null);
  const [translationJsonErrors, setTranslationJsonErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (course.id && !translationsInitialized) {
      setTranslationDrafts(course.translations ?? {});
      setTranslationsInitialized(true);
    }
  }, [course.id, translationsInitialized]);

  useEffect(() => {
    if (!activeLocale && nonEnglishLanguages.length > 0) setActiveLocale(nonEnglishLanguages[0].code);
  }, [nonEnglishLanguages, activeLocale]);

  function getTranslatedField(locale: string, field: string): any {
    return translationDrafts[locale]?.[field];
  }

  function setTranslatedField(locale: string, field: string, value: any) {
    setTranslationDrafts((prev) => ({ ...prev, [locale]: { ...prev[locale], [field]: value } }));
  }

  function getTranslatedText(locale: string, field: string): string {
    return getTranslatedField(locale, field) ?? "";
  }

  function getTranslatedJsonTextValue(locale: string, field: string): string {
    const raw = translationDrafts[locale]?.[`__raw_${field}`];
    if (raw !== undefined) return raw;
    const val = getTranslatedField(locale, field);
    return val !== undefined ? JSON.stringify(val, null, 2) : "";
  }

  function setTranslatedJsonText(locale: string, field: string, text: string) {
    const key = `${locale}:${field}`;
    try {
      const parsed = text.trim() ? JSON.parse(text) : undefined;
      setTranslatedField(locale, field, parsed);
      setTranslationJsonErrors((prev) => { const n = { ...prev }; delete n[key]; return n; });
    } catch {
      setTranslationDrafts((prev) => ({ ...prev, [locale]: { ...prev[locale], [`__raw_${field}`]: text } }));
      setTranslationJsonErrors((prev) => ({ ...prev, [key]: "Invalid JSON — not saved until fixed" }));
    }
  }

  async function saveTranslation(locale: string) {
    setSavingTranslation(locale);
    try {
      let t = token;
      const rawDraft = translationDrafts[locale] ?? {};
      const fields = Object.fromEntries(Object.entries(rawDraft).filter(([k]) => !k.startsWith("__raw_")));
      try {
        await api.patch(`/translations/course/${courseId}?locale=${locale}`, { fields }, t);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          const ok = await refreshTokens();
          if (!ok) throw err;
          t = useAuthStore.getState().accessToken!;
          await api.patch(`/translations/course/${courseId}?locale=${locale}`, { fields }, t);
        } else throw err;
      }
      toast.success("Translation saved");
    } catch {
      toast.error("Failed to save translation");
    } finally {
      setSavingTranslation(null);
    }
  }

  async function retranslate(locale: string) {
    setRetranslating(locale);
    try {
      let t = token;
      let res: any;
      try {
        res = await api.post<any>(`/translations/course/${courseId}?locale=${locale}`, {}, t);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          const ok = await refreshTokens();
          if (!ok) throw err;
          t = useAuthStore.getState().accessToken!;
          res = await api.post<any>(`/translations/course/${courseId}?locale=${locale}`, {}, t);
        } else throw err;
      }
      const updated = res?.data ?? res;
      setTranslationDrafts((prev) => ({ ...prev, [locale]: updated?.translations?.[locale] ?? {} }));
      setTranslationJsonErrors({});
      toast.success("Translated with AI — review and save");
    } catch {
      toast.error("Translation failed");
    } finally {
      setRetranslating(null);
    }
  }

  const [form, setForm] = useState({
    title: "",
    subtitle: "",
    description: "",
    thumbnail_url: "",
    price: "0",
    compare_at_price: "",
    level: "beginner" as typeof LEVELS[number],
    status: "draft" as typeof STATUSES[number],
    duration_hours: "0",
    pdu_value: "0",
    certification_id: "",
    is_featured: false,
    is_listed: false,
    ai_professor_enabled: false,
    passing_score: "70",
    certification_fee_included: false,
  });

  const [contentForm, setContentForm] = useState<CourseContent>({
    overview_headline: "",
    overview_body: "",
    learning_outcomes: [],
    how_it_works_headline: "",
    how_it_works_steps: [],
    training_exam_prep_headline: "",
    training_exam_prep_body: "",
    training_exam_prep_items: [],
    related_course_slugs: [],
  });

  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [savingContent, setSavingContent] = useState(false);
  const [recommendedCertIds, setRecommendedCertIds] = useState<string[]>([]);
  const [requiredCertIds, setRequiredCertIds] = useState<string[]>([]);
  const [freeCertIds, setFreeCertIds] = useState<string[]>([]);
  const [savingRecs, setSavingRecs] = useState(false);
  const [prerequisiteCourseIds, setPrerequisiteCourseIds] = useState<string[]>([]);
  const [corequisiteCourseIds, setCorequisiteCourseIds] = useState<string[]>([]);
  const [savingPrereqs, setSavingPrereqs] = useState(false);
  const [uploadingThumbnail, setUploadingThumbnail] = useState(false);
  // Tracks the last *persisted* thumbnail URL — cleanup only fires once a
  // save actually replaces it, not the instant a new file is uploaded.
  const lastSavedThumbnailUrlRef = useRef<string>("");

  useEffect(() => {
    if (course.id) {
      setForm({
        title: course.title || "",
        subtitle: course.subtitle || "",
        description: course.description || "",
        thumbnail_url: course.thumbnail_url || "",
        price: String(course.price ?? 0),
        compare_at_price: course.compare_at_price != null ? String(course.compare_at_price) : "",
        level: (course.level as typeof LEVELS[number]) || "beginner",
        status: (course.status as typeof STATUSES[number]) || "draft",
        duration_hours: String(course.duration_hours ?? 0),
        pdu_value: String(course.pdu_value ?? 0),
        certification_id: course.certification_id || "",
        is_featured: course.is_featured ?? false,
        is_listed: course.is_listed ?? false,
        ai_professor_enabled: course.ai_professor_enabled ?? false,
        passing_score: String(course.passing_score ?? 70),
        certification_fee_included: course.certification_fee_included ?? false,
      });
      lastSavedThumbnailUrlRef.current = course.thumbnail_url || "";

      setRecommendedCertIds((course as any).recommended_cert_ids ?? []);
      setRequiredCertIds((course as any).required_cert_ids ?? []);
      setFreeCertIds((course as any).free_cert_ids ?? []);
      setPrerequisiteCourseIds((course as any).prerequisite_course_ids ?? []);
      setCorequisiteCourseIds((course as any).corequisite_course_ids ?? []);

      if (course.content) {
        setContentForm({
          overview_headline: course.content.overview_headline || "",
          overview_body: course.content.overview_body || "",
          learning_outcomes: course.content.learning_outcomes || [],
          how_it_works_headline: course.content.how_it_works_headline || "",
          how_it_works_steps: course.content.how_it_works_steps || [],
          training_exam_prep_headline: course.content.training_exam_prep_headline || "",
          training_exam_prep_body: course.content.training_exam_prep_body || "",
          training_exam_prep_items: course.content.training_exam_prep_items || [],
          related_course_slugs: course.content.related_course_slugs || [],
        });
      }
    }
  }, [course.id]);

  function setField(k: string, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function uploadThumbnail(file: File) {
    setUploadingThumbnail(true);
    try {
      const url = await uploadHeroImage(file, token, "course_thumbnail");
      if (!url) { toast.error("Upload failed"); return; }
      // Deliberately does not delete the previous image here — cleanup
      // happens on save (see lastSavedThumbnailUrlRef).
      setField("thumbnail_url", url);
    } finally {
      setUploadingThumbnail(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error("Title is required.");
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/admin/courses/${courseId}`, {
        title: form.title,
        subtitle: form.subtitle || undefined,
        description: form.description || undefined,
        thumbnail_url: form.thumbnail_url || null,
        price: parseFloat(form.price) || 0,
        compare_at_price: form.compare_at_price.trim() ? parseFloat(form.compare_at_price) : null,
        level: form.level,
        status: form.status,
        duration_hours: parseFloat(form.duration_hours) || 0,
        pdu_value: parseFloat(form.pdu_value) || 0,
        certification_id: form.certification_id || null,
        is_featured: form.is_featured,
        is_listed: form.is_listed,
        ai_professor_enabled: form.ai_professor_enabled,
        passing_score: parseInt(form.passing_score, 10) || 70,
        certification_fee_included: form.certification_fee_included,
      }, token);
      if (lastSavedThumbnailUrlRef.current && lastSavedThumbnailUrlRef.current !== form.thumbnail_url) {
        deleteOldUpload(lastSavedThumbnailUrlRef.current, token);
      }
      lastSavedThumbnailUrlRef.current = form.thumbnail_url;
      toast.success("Course updated!");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update course");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus() {
    const next = course.status === "active" ? "archived" : "active";
    await toast.promise(
      api.patch(`/admin/courses/${courseId}`, { status: next }, token).then(mutate),
      { loading: "Updating…", success: "Updated", error: "Failed" }
    );
  }

  async function deleteCourse() {
    if (!(await confirm({ description: `Delete course "${course.title}"? This cannot be undone.`, danger: true }))) return;
    try {
      if (await deleteCourseGuarded({ id: courseId, title: course.title }, token, confirm)) {
        toast.success("Deleted");
        router.push("/courses?tab=manage");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function assignInstructor(userId: string, isLead: boolean) {
    await toast.promise(
      api.post(`/admin/courses/${courseId}/teachers`, { user_id: userId, is_lead: isLead }, token)
        .then(() => { setAssigningId(null); mutate(); }),
      { loading: "Assigning…", success: "Assigned", error: "Failed" }
    );
  }

  async function removeInstructor(userId: string) {
    await toast.promise(
      api.delete(`/admin/courses/${courseId}/teachers/${userId}`, token).then(mutate),
      { loading: "Removing…", success: "Removed", error: "Failed" }
    );
  }

  async function handleSaveRecommendations() {
    setSavingRecs(true);
    try {
      const certifications = recommendedCertIds.map((certification_id) => ({
        certification_id,
        is_required: requiredCertIds.includes(certification_id),
        is_free: freeCertIds.includes(certification_id),
      }));
      await api.put(`/admin/courses/${courseId}/recommendations`, { certifications }, token);
      toast.success("Recommendations saved!");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save recommendations");
    } finally {
      setSavingRecs(false);
    }
  }

  async function handleSavePrerequisites() {
    setSavingPrereqs(true);
    try {
      const prerequisites = [
        ...prerequisiteCourseIds.map((course_id) => ({ course_id, type: "prerequisite" as const })),
        ...corequisiteCourseIds.map((course_id) => ({ course_id, type: "corequisite" as const })),
      ];
      await api.put(`/admin/courses/${courseId}/prerequisites`, { prerequisites }, token);
      toast.success("Prerequisites saved!");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save prerequisites");
    } finally {
      setSavingPrereqs(false);
    }
  }

  async function handleSaveContent(e: React.FormEvent) {
    e.preventDefault();
    setSavingContent(true);
    try {
      await api.patch(`/admin/courses/${courseId}`, { content: contentForm }, token);
      toast.success("Course content updated!");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update content");
    } finally {
      setSavingContent(false);
    }
  }

  // Drafts the Overview tab's subtitle/description AND the Content tab's
  // copy (overview, learning outcomes, how-it-works, exam prep) from this
  // course's actual built modules/lessons — grounded in real content
  // instead of a free-text prompt. Fills both tabs' form state for review;
  // each tab still needs its own Save click to persist, same as editing by
  // hand.
  async function handleFillFromBuild() {
    setFillingFromBuild(true);
    try {
      const res = await api.post<any>(`/admin/courses/${courseId}/ai-overview-from-build`, {}, token);
      const draft = res.data ?? res;
      setForm((f) => ({
        ...f,
        subtitle: draft.subtitle ?? f.subtitle,
        description: draft.description ?? f.description,
      }));
      setContentForm((f) => ({
        ...f,
        overview_headline: draft.overview_headline ?? f.overview_headline,
        overview_body: draft.overview_body ?? f.overview_body,
        learning_outcomes: draft.learning_outcomes?.length ? draft.learning_outcomes : f.learning_outcomes,
        how_it_works_headline: draft.how_it_works_headline ?? f.how_it_works_headline,
        how_it_works_steps: draft.how_it_works_steps?.length ? draft.how_it_works_steps : f.how_it_works_steps,
        training_exam_prep_headline: draft.training_exam_prep_headline ?? f.training_exam_prep_headline,
        training_exam_prep_body: draft.training_exam_prep_body ?? f.training_exam_prep_body,
        training_exam_prep_items: draft.training_exam_prep_items?.length ? draft.training_exam_prep_items : f.training_exam_prep_items,
      }));
      setActiveTab("content");
      toast.success("Drafted from the built curriculum — review both the Overview and Content tabs before saving");
    } catch (err: any) {
      toast.error(err.message ?? "Failed to draft from the build");
    } finally {
      setFillingFromBuild(false);
    }
  }

  function addLearningOutcome() {
    setContentForm((f) => ({
      ...f,
      learning_outcomes: [...(f.learning_outcomes || []), ""],
    }));
  }

  function removeLearningOutcome(idx: number) {
    setContentForm((f) => ({
      ...f,
      learning_outcomes: (f.learning_outcomes || []).filter((_, i) => i !== idx),
    }));
  }

  function updateLearningOutcome(idx: number, value: string) {
    setContentForm((f) => ({
      ...f,
      learning_outcomes: (f.learning_outcomes || []).map((item, i) => (i === idx ? value : item)),
    }));
  }

  function addStep() {
    setContentForm((f) => ({
      ...f,
      how_it_works_steps: [...(f.how_it_works_steps || []), { title: "", description: "" }],
    }));
  }

  function removeStep(idx: number) {
    setContentForm((f) => ({
      ...f,
      how_it_works_steps: (f.how_it_works_steps || []).filter((_, i) => i !== idx),
    }));
  }

  function updateStep(idx: number, field: "title" | "description", value: string) {
    setContentForm((f) => ({
      ...f,
      how_it_works_steps: (f.how_it_works_steps || []).map((step, i) =>
        i === idx ? { ...step, [field]: value } : step
      ),
    }));
  }

  function addPrepItem() {
    setContentForm((f) => ({
      ...f,
      training_exam_prep_items: [...(f.training_exam_prep_items || []), ""],
    }));
  }

  function removePrepItem(idx: number) {
    setContentForm((f) => ({
      ...f,
      training_exam_prep_items: (f.training_exam_prep_items || []).filter((_, i) => i !== idx),
    }));
  }

  function updatePrepItem(idx: number, value: string) {
    setContentForm((f) => ({
      ...f,
      training_exam_prep_items: (f.training_exam_prep_items || []).map((item, i) => (i === idx ? value : item)),
    }));
  }

  function setContentField(k: string, v: string) {
    setContentForm((f) => ({ ...f, [k]: v }));
  }

  if (isLoading) {
    return (
      <div className="p-6 lg:p-8">
        <div className="card p-10 text-center">
          <Loader2 size={24} className="animate-spin text-slate-300 mx-auto" />
          <p className="text-slate-400 text-xs mt-3">Loading course…</p>
        </div>
      </div>
    );
  }

  if (error || !course.id) {
    return (
      <div className="p-6 lg:p-8">
        <div className="card p-12 text-center">
          <AlertCircle size={32} className="text-red-300 mx-auto mb-3" />
          <p className="text-slate-600 text-sm font-semibold">Course not found</p>
          <p className="text-slate-400 text-xs mt-1 mb-4">The course you're looking for doesn't exist.</p>
          <Link href="/courses?tab=manage" className="btn-outline !py-1.5 !px-4 !text-xs mx-auto inline-block">
            <ChevronLeft size={12} /> Back to Courses
          </Link>
        </div>
      </div>
    );
  }

  const instructors = course.instructors ?? [];

  return (
    <div className="p-6 lg:p-8 max-w-3xl">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-2">
            <Link href="/courses?tab=manage" className="hover:text-slate-600">Courses</Link>
            <ChevronRight size={12} />
            <span className="text-slate-700 font-semibold">{course.title}</span>
          </div>
          <h1 className="text-2xl font-display font-black text-navy-900">{course.title}</h1>
          <p className="text-slate-500 text-sm mt-1">/{course.slug}</p>
          {(course.programs?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {course.programs!.map((p) => (
                <Link
                  key={p.id}
                  href={`/programs/${p.id}/edit`}
                  className={cn(
                    "inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full border transition-colors",
                    p.special_type === "capstone"
                      ? "bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100"
                      : p.special_type === "internship"
                      ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                      : "bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100"
                  )}
                >
                  {p.special_type === "capstone" && "Capstone in "}
                  {p.special_type === "internship" && "Internship in "}
                  {!p.special_type && "Part of "}
                  {p.title}
                  {!p.is_required && " (elective)"}
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            onClick={handleFillFromBuild}
            disabled={fillingFromBuild}
            title="Draft the subtitle, description, and content copy from this course's actual built modules and lessons"
            className="btn-outline !py-2 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-60"
          >
            {fillingFromBuild ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
            {fillingFromBuild ? "Reading build…" : "Fill from Build"}
          </button>
          <button
            onClick={toggleStatus}
            className={cn(
              "btn-outline !py-2 !px-3 !text-xs",
              course.status === "active"
                ? "text-amber-600 border-amber-200 hover:bg-amber-50"
                : "text-emerald-600 border-emerald-200 hover:bg-emerald-50"
            )}
            title={course.status === "active" ? "Archive" : "Activate"}
          >
            {course.status === "active" ? <Archive size={13} /> : <Globe size={13} />}
          </button>
          <button
            onClick={deleteCourse}
            className="btn-outline !py-2 !px-3 !text-xs text-red-500 border-red-200 hover:bg-red-50"
            title="Delete"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <>
      {/* Tabs */}
      <div className="flex items-center gap-1 mb-6 border-b border-slate-200">
        <button
          onClick={() => setActiveTab("overview")}
          className={cn(
            "px-3 py-2 text-sm font-medium border-b-2 transition-colors",
            activeTab === "overview"
              ? "border-gold-500 text-gold-600"
              : "border-transparent text-slate-500 hover:text-slate-700"
          )}
        >
          Overview
        </button>
        <button
          onClick={() => setActiveTab("content")}
          className={cn(
            "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
            activeTab === "content"
              ? "border-gold-500 text-gold-600"
              : "border-transparent text-slate-500 hover:text-slate-700"
          )}
        >
          <BookOpen size={13} /> Content
        </button>
        <Link
          href={`/courses/${courseId}/builder`}
          className={cn(
            "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
            "border-transparent text-slate-500 hover:text-slate-700 hover:border-gold-300"
          )}
          title="Open course builder in new view"
        >
          <Layers size={13} /> Build
        </Link>
        <button
          onClick={() => setActiveTab("instructors")}
          className={cn(
            "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
            activeTab === "instructors"
              ? "border-gold-500 text-gold-600"
              : "border-transparent text-slate-500 hover:text-slate-700"
          )}
        >
          <Users size={13} /> Instructors ({instructors.length})
        </button>
        <button
          onClick={() => setActiveTab("documents")}
          className={cn(
            "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
            activeTab === "documents"
              ? "border-gold-500 text-gold-600"
              : "border-transparent text-slate-500 hover:text-slate-700"
          )}
        >
          <FileText size={13} /> Documents
        </button>
        <button
          onClick={() => setActiveTab("translations")}
          className={cn(
            "px-3 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5",
            activeTab === "translations"
              ? "border-gold-500 text-gold-600"
              : "border-transparent text-slate-500 hover:text-slate-700"
          )}
        >
          <Languages size={13} /> Translations
        </button>
      </div>

      {/* Overview Tab */}
      {activeTab === "overview" && (
        <form onSubmit={handleSave} className="space-y-6">
          {/* Identity Section */}
          <div className="card p-6 space-y-5">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Identity</p>
            <div>
              <label htmlFor={`${fieldId}-title`} className="block text-xs font-semibold text-slate-700 mb-1.5">
                Title <span className="text-red-500">*</span>
              </label>
              <input
                id={`${fieldId}-title`}
                className="input-base"
                placeholder="AI Fundamentals for Professionals"
                value={form.title}
                onChange={(e) => setField("title", e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-subtitle`} className="block text-xs font-semibold text-slate-700 mb-1.5">Subtitle</label>
              <input
                id={`${fieldId}-subtitle`}
                className="input-base"
                placeholder="Short tagline for the course card"
                value={form.subtitle}
                onChange={(e) => setField("subtitle", e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Card Image <span className="text-slate-400 font-normal">(shown on the /courses catalog card — leave blank for the default white card)</span>
              </label>
              <CardImageUpload
                imageUrl={form.thumbnail_url}
                uploading={uploadingThumbnail}
                onUpload={uploadThumbnail}
                onRemove={() => setField("thumbnail_url", "")}
                aspectClassName="aspect-[400/140]"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor={`${fieldId}-level`} className="block text-xs font-semibold text-slate-700 mb-1.5">Level</label>
                <select id={`${fieldId}-level`} className="input-base" value={form.level} onChange={(e) => setField("level", e.target.value)}>
                  {LEVELS.map((l) => <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${fieldId}-status`} className="block text-xs font-semibold text-slate-700 mb-1.5">Status</label>
                <select id={`${fieldId}-status`} className="input-base" value={form.status} onChange={(e) => setField("status", e.target.value)}>
                  {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <p className="text-xs font-semibold text-slate-700">Listed in catalog</p>
                <p className="text-[11px] text-slate-400">Show this course on the courses page and make it reachable by its public URL. Status must also be Active.</p>
              </div>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, is_listed: !f.is_listed }))}
                className={cn(
                  "relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none",
                  form.is_listed ? "bg-navy-700" : "bg-slate-300"
                )}
              >
                <span className={cn(
                  "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform",
                  form.is_listed ? "translate-x-4" : "translate-x-0"
                )} />
              </button>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <p className="text-xs font-semibold text-slate-700">Featured on homepage</p>
                <p className="text-[11px] text-slate-400">Show this course in the Courses section of the marketing site</p>
              </div>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, is_featured: !f.is_featured }))}
                className={cn(
                  "relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none",
                  form.is_featured ? "bg-navy-700" : "bg-slate-300"
                )}
              >
                <span className={cn(
                  "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform",
                  form.is_featured ? "translate-x-4" : "translate-x-0"
                )} />
              </button>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <p className="text-xs font-semibold text-slate-700">Enable AI Professor</p>
                <p className="text-[11px] text-slate-400">Let students in this course chat with an AI that explains concepts and gives examples from the lesson they're viewing</p>
              </div>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, ai_professor_enabled: !f.ai_professor_enabled }))}
                className={cn(
                  "relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none",
                  form.ai_professor_enabled ? "bg-navy-700" : "bg-slate-300"
                )}
              >
                <span className={cn(
                  "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform",
                  form.ai_professor_enabled ? "translate-x-4" : "translate-x-0"
                )} />
              </button>
            </div>
          </div>

          {/* Content Section */}
          <div className="card p-6 space-y-5">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Content</p>
            <div>
              <label htmlFor={`${fieldId}-description`} className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
              <textarea
                id={`${fieldId}-description`}
                className="input-base h-24 resize-none"
                placeholder="What students will learn in this course…"
                value={form.description}
                onChange={(e) => setField("description", e.target.value)}
              />
            </div>
            {certs.length > 0 && (
              <div>
                <label htmlFor={`${fieldId}-linked-certification-optional`} className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Main Certification <span className="text-slate-400 font-normal">(badge and fee, optional)</span>
                </label>
                <select
                  id={`${fieldId}-linked-certification-optional`}
                  className="input-base"
                  value={form.certification_id}
                  onChange={(e) => setField("certification_id", e.target.value)}
                >
                  <option value="">— None —</option>
                  {certs.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.acronym} — {c.title}</option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  Sets the certification badge shown on this course. It doesn&apos;t make the course required, free or part of
                  the certification&apos;s pathway: use Certification Pathways below for that.
                </p>
              </div>
            )}
            {form.certification_id && (
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <p className="text-xs font-semibold text-slate-700">Certification Fee Included</p>
                  <p className="text-[11px] text-slate-400">
                    This course's price covers the main certification's fee. Students who paid for this course get
                    that certification for $0 at checkout (not if they got the course free, or it was refunded), and
                    the course page says the fee is included. Doesn't refund a fee already paid.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, certification_fee_included: !f.certification_fee_included }))}
                  className={cn(
                    "relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none",
                    form.certification_fee_included ? "bg-navy-700" : "bg-slate-300"
                  )}
                >
                  <span className={cn(
                    "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform",
                    form.certification_fee_included ? "translate-x-4" : "translate-x-0"
                  )} />
                </button>
              </div>
            )}
          </div>

          {/* Certification Pathways — which certifications list this course, and
              whether it's recommended or required there. Independent of the Main
              Certification above, which is listed first and tagged (not hidden),
              so its required/free settings can be seen and changed here too. */}
          {certs.length > 0 && (
            <div className="card p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Certification Pathways</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Tick each certification that should list this course. It shows as recommended unless you also
                    tick &quot;Required for exam&quot;. These are the same settings as the certification&apos;s Prep
                    Courses tab, where you can also set the course order.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveRecommendations}
                  disabled={savingRecs}
                  className="btn-outline !py-1.5 !px-3 !text-xs flex items-center gap-1.5 flex-shrink-0"
                >
                  {savingRecs ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save
                </button>
              </div>
              <div className="space-y-2">
                {[
                  ...certs.filter((c: any) => c.id === form.certification_id),
                  ...certs.filter((c: any) => c.id !== form.certification_id),
                ].map((c: any) => {
                  const selected = recommendedCertIds.includes(c.id);
                  return (
                    <div key={c.id} className="flex items-center justify-between gap-2.5 p-2 rounded-lg hover:bg-slate-50 transition-colors">
                      <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setRecommendedCertIds((prev) => [...prev, c.id]);
                            } else {
                              setRecommendedCertIds((prev) => prev.filter((id) => id !== c.id));
                              setRequiredCertIds((prev) => prev.filter((id) => id !== c.id));
                            }
                          }}
                          className="rounded border-slate-300 text-navy-700 focus:ring-navy-500"
                        />
                        <span className="text-sm text-slate-700 truncate">
                          <span className="font-semibold text-navy-800">{c.acronym}</span>
                          {" — "}
                          {c.title}
                        </span>
                        {c.id === form.certification_id && (
                          <span className="flex-shrink-0 rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-semibold text-navy-700">
                            Main certification
                          </span>
                        )}
                      </label>
                      {selected && (
                        <div className="flex items-center gap-3 flex-shrink-0">
                          <label className="flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-amber-700">
                            <input
                              type="checkbox"
                              checked={requiredCertIds.includes(c.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setRequiredCertIds((prev) => [...prev, c.id]);
                                } else {
                                  setRequiredCertIds((prev) => prev.filter((id) => id !== c.id));
                                  setFreeCertIds((prev) => prev.filter((id) => id !== c.id));
                                }
                              }}
                              className="rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                            />
                            Required for exam
                          </label>
                          {requiredCertIds.includes(c.id) && (
                            <select
                              value={freeCertIds.includes(c.id) ? "free" : "paid"}
                              onChange={(e) => {
                                if (e.target.value === "free") {
                                  setFreeCertIds((prev) => [...prev, c.id]);
                                } else {
                                  setFreeCertIds((prev) => prev.filter((id) => id !== c.id));
                                }
                              }}
                              className="input-base !py-1 !text-xs !w-auto"
                            >
                              <option value="paid">Requires purchase</option>
                              <option value="free">Free (included with cert)</option>
                            </select>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <WhatsNewCard courseId={courseId} token={token} />

          {/* Prerequisites & Co-requisites */}
          {allCourses.length > 0 && (
            <div className="card p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Prerequisites &amp; Co-requisites</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Prerequisites must be completed before a student can enroll in this course. Co-requisites are
                    shown as recommended alongside it but aren't enforced.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSavePrerequisites}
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

          {/* Settings Section */}
          <div className="card p-6 space-y-5">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Settings</p>
            <div className="grid grid-cols-4 gap-4">
              <div>
                <label htmlFor={`${fieldId}-price-usd`} className="block text-xs font-semibold text-slate-700 mb-1.5">Price (USD)</label>
                <input
                  id={`${fieldId}-price-usd`}
                  className="input-base"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="99.00"
                  value={form.price}
                  onChange={(e) => setField("price", e.target.value)}
                />
              </div>
              <div>
                <label htmlFor={`${fieldId}-original-price-usd-optional`} className="block text-xs font-semibold text-slate-700 mb-1.5">Original Price (USD) <span className="text-slate-400 font-normal">(optional)</span></label>
                <input
                  id={`${fieldId}-original-price-usd-optional`}
                  className="input-base"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 199.00"
                  value={form.compare_at_price}
                  onChange={(e) => setField("compare_at_price", e.target.value)}
                />
                <p className="text-[11px] text-slate-400 mt-1">Shown crossed out next to the price on course cards (e.g. a Launch Pricing promo). Leave blank for no promo.</p>
              </div>
              <div>
                <label htmlFor={`${fieldId}-duration-hours`} className="block text-xs font-semibold text-slate-700 mb-1.5">Duration (hours)</label>
                <input
                  id={`${fieldId}-duration-hours`}
                  className="input-base"
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="8"
                  value={form.duration_hours}
                  onChange={(e) => setField("duration_hours", e.target.value)}
                />
              </div>
              <div>
                <label htmlFor={`${fieldId}-pdu-value`} className="block text-xs font-semibold text-slate-700 mb-1.5">PDU Value</label>
                <input
                  id={`${fieldId}-pdu-value`}
                  className="input-base"
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="1.0"
                  value={form.pdu_value}
                  onChange={(e) => setField("pdu_value", e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Modules</label>
                <div className="input-base flex items-center gap-2 text-slate-600">
                  <Layers size={13} />
                  <span className="text-sm font-medium">{course.module_count || 0}</span>
                </div>
              </div>
              <div>
                <label htmlFor={`${fieldId}-passing-score`} className="block text-xs font-semibold text-slate-700 mb-1.5">Passing Score (%)</label>
                <input
                  id={`${fieldId}-passing-score`}
                  className="input-base"
                  type="number"
                  min="0"
                  max="100"
                  placeholder="70"
                  value={form.passing_score}
                  onChange={(e) => setField("passing_score", e.target.value)}
                />
                <p className="text-[11px] text-slate-400 mt-1">Minimum average assignment grade to earn this course's completion certificate.</p>
              </div>
            </div>
          </div>

          {/* Meta Section */}
          <div className="card p-6 space-y-4">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Meta</p>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              {course.enrollment_count !== undefined && (
                <div className="flex items-center gap-1">
                  <Users size={12} />
                  <span>{course.enrollment_count} enrolled</span>
                </div>
              )}
              {course.cert_acronym && (
                <div className="flex items-center gap-1 text-gold-600 font-medium">
                  <span>→ {course.cert_acronym}</span>
                </div>
              )}
            </div>
          </div>

          {/* Save Button */}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="btn-primary !py-2.5 !px-6 !text-sm disabled:opacity-60"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save Changes
            </button>
            <Link href="/courses?tab=manage" className="btn-outline !py-2.5 !px-6 !text-sm">
              Cancel
            </Link>
          </div>
        </form>
      )}

      {/* Content Tab */}
      {activeTab === "content" && (
        <form onSubmit={handleSaveContent} className="space-y-6">
          {/* Overview Section */}
          <div className="card p-6 space-y-5">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Overview</p>
            <div>
              <label htmlFor={`${fieldId}-headline`} className="block text-xs font-semibold text-slate-700 mb-1.5">Headline</label>
              <input
                id={`${fieldId}-headline`}
                className="input-base"
                placeholder="What is this course about?"
                value={contentForm.overview_headline || ""}
                onChange={(e) => setContentField("overview_headline", e.target.value)}
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-body`} className="block text-xs font-semibold text-slate-700 mb-1.5">Body</label>
              <textarea
                id={`${fieldId}-body`}
                className="input-base h-24 resize-none"
                placeholder="Detailed overview of the course…"
                value={contentForm.overview_body || ""}
                onChange={(e) => setContentField("overview_body", e.target.value)}
              />
            </div>
          </div>

          {/* What You'll Learn Section */}
          <div className="card p-6 space-y-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">What You'll Learn</p>
              <button
                type="button"
                onClick={addLearningOutcome}
                className="btn-outline !py-1 !px-2.5 !text-xs flex items-center gap-1"
              >
                <Plus size={12} /> Add
              </button>
            </div>
            {(contentForm.learning_outcomes || []).length === 0 ? (
              <p className="text-xs text-slate-400">No learning outcomes yet.</p>
            ) : (
              <div className="space-y-2">
                {(contentForm.learning_outcomes || []).map((outcome, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <input
                      className="input-base text-sm flex-1"
                      placeholder="e.g., Understand core AI concepts"
                      value={outcome}
                      onChange={(e) => updateLearningOutcome(idx, e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => removeLearningOutcome(idx)}
                      className="text-red-500 hover:text-red-700 mt-1.5"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* How It Works Section */}
          <div className="card p-6 space-y-5">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest mb-2">How It Works</p>
            <div>
              <label htmlFor={`${fieldId}-headline-2`} className="block text-xs font-semibold text-slate-700 mb-1.5">Headline</label>
              <input
                id={`${fieldId}-headline-2`}
                className="input-base"
                placeholder="How the course is structured"
                value={contentForm.how_it_works_headline || ""}
                onChange={(e) => setContentField("how_it_works_headline", e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-semibold text-slate-700">Steps</label>
              <button
                type="button"
                onClick={addStep}
                className="btn-outline !py-1 !px-2.5 !text-xs flex items-center gap-1"
              >
                <Plus size={12} /> Add Step
              </button>
            </div>
            {(contentForm.how_it_works_steps || []).length === 0 ? (
              <p className="text-xs text-slate-400">No steps yet.</p>
            ) : (
              <div className="space-y-3">
                {(contentForm.how_it_works_steps || []).map((step, idx) => (
                  <div key={idx} className="p-3 bg-slate-50 rounded-lg space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-500">Step {idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => removeStep(idx)}
                        className="text-red-500 hover:text-red-700 ml-auto"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <input
                      className="input-base text-sm"
                      placeholder="Step title"
                      value={step.title}
                      onChange={(e) => updateStep(idx, "title", e.target.value)}
                    />
                    <textarea
                      className="input-base text-sm h-16 resize-none"
                      placeholder="Step description"
                      value={step.description}
                      onChange={(e) => updateStep(idx, "description", e.target.value)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Training & Exam Prep Section */}
          <div className="card p-6 space-y-5">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest mb-2">Training & Exam Prep</p>
            <div>
              <label htmlFor={`${fieldId}-headline-3`} className="block text-xs font-semibold text-slate-700 mb-1.5">Headline</label>
              <input
                id={`${fieldId}-headline-3`}
                className="input-base"
                placeholder="Training and exam preparation details"
                value={contentForm.training_exam_prep_headline || ""}
                onChange={(e) => setContentField("training_exam_prep_headline", e.target.value)}
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-body-2`} className="block text-xs font-semibold text-slate-700 mb-1.5">Body</label>
              <textarea
                id={`${fieldId}-body-2`}
                className="input-base h-20 resize-none"
                placeholder="Details about training and exam prep…"
                value={contentForm.training_exam_prep_body || ""}
                onChange={(e) => setContentField("training_exam_prep_body", e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-semibold text-slate-700">Includes</label>
              <button
                type="button"
                onClick={addPrepItem}
                className="btn-outline !py-1 !px-2.5 !text-xs flex items-center gap-1"
              >
                <Plus size={12} /> Add Item
              </button>
            </div>
            {(contentForm.training_exam_prep_items || []).length === 0 ? (
              <p className="text-xs text-slate-400">No items yet.</p>
            ) : (
              <div className="space-y-2">
                {(contentForm.training_exam_prep_items || []).map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <input
                      className="input-base text-sm flex-1"
                      placeholder="e.g., Practice exams, Study guides"
                      value={item}
                      onChange={(e) => updatePrepItem(idx, e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => removePrepItem(idx)}
                      className="text-red-500 hover:text-red-700 mt-1.5"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* You May Also Like Section */}
          <div className="card p-6 space-y-5">
            <label htmlFor={`${fieldId}-you-may-also-like`} className="block text-xs font-bold text-navy-900 uppercase tracking-widest mb-1">You May Also Like</label>
            <p className="text-xs text-slate-500 mb-3">Enter course slugs separated by commas (e.g., ai-101, prompt-engineering)</p>
            <input
              id={`${fieldId}-you-may-also-like`}
              className="input-base"
              placeholder="course-slug-1, course-slug-2"
              value={(contentForm.related_course_slugs || []).join(", ")}
              onChange={(e) => {
                const slugs = e.target.value
                  .split(",")
                  .map((s) => s.trim())
                  .filter((s) => s.length > 0);
                setContentForm((f) => ({ ...f, related_course_slugs: slugs }));
              }}
            />
          </div>

          {/* Save Button */}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={savingContent}
              className="btn-primary !py-2.5 !px-6 !text-sm disabled:opacity-60"
            >
              {savingContent ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save Content
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className="btn-outline !py-2.5 !px-6 !text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Instructors Tab */}
      {activeTab === "instructors" && (
        <div className="space-y-4">
          {/* Current Instructors */}
          <div className="card p-6">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest mb-4">Assigned Instructors</p>
            {instructors.length === 0 ? (
              <p className="text-xs text-slate-400">No instructors assigned yet.</p>
            ) : (
              <div className="space-y-2">
                {instructors.map((ins) => (
                  <div key={ins.user_id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-navy-100 flex items-center justify-center text-[10px] font-bold text-navy-600">
                        {(ins.first_name?.charAt(0) || "") + (ins.last_name?.charAt(0) || "")}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          {ins.first_name} {ins.last_name}
                          {ins.is_lead && <span className="text-gold-600 font-bold ml-1">★ Lead</span>}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => removeInstructor(ins.user_id)}
                      className="text-red-500 hover:text-red-700 transition-colors"
                      title="Remove instructor"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Assign Instructor */}
          <div className="card p-6">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest mb-4">Assign Instructor</p>
            <div className="space-y-3">
              <select
                className="input-base"
                defaultValue=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  const [userId, isLeadStr] = val.split("|");
                  assignInstructor(userId, isLeadStr === "1");
                  e.target.value = "";
                }}
              >
                <option value="" disabled>Select professor to assign…</option>
                {professors
                  .filter((p: any) => !instructors.find((i) => i.user_id === p.id))
                  .map((p: any) => (
                    <React.Fragment key={p.id}>
                      <option value={`${p.id}|0`}>
                        {p.first_name} {p.last_name} ({p.role})
                      </option>
                      <option value={`${p.id}|1`}>
                        {p.first_name} {p.last_name} ({p.role}) ★ Lead
                      </option>
                    </React.Fragment>
                  ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Documents Tab */}
      {activeTab === "documents" && (
        <DocumentsTab courseId={courseId} token={token} />
      )}

      {activeTab === "translations" && (
        <div className="space-y-4">
          {nonEnglishLanguages.length === 0 ? (
            <div className="card p-6 text-center text-slate-500 text-sm">
              No additional languages are enabled yet. Add one in Site Settings → Languages.
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-fit">
                {nonEnglishLanguages.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => setActiveLocale(lang.code)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      activeLocale === lang.code ? "bg-white text-navy-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {lang.native_name}
                  </button>
                ))}
              </div>

              {activeLocale && (() => {
                const lang = nonEnglishLanguages.find((l) => l.code === activeLocale);
                const jsonErr = translationJsonErrors[`${activeLocale}:content`];
                return (
                  <div className="card p-5 space-y-4" dir={lang?.is_rtl ? "rtl" : "ltr"}>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">{lang?.name} Translation</p>
                      <button
                        onClick={() => retranslate(activeLocale)}
                        disabled={retranslating === activeLocale}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border border-navy-200 text-navy-700 hover:bg-navy-50 transition-colors disabled:opacity-50"
                      >
                        {retranslating === activeLocale ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                        Re-translate from English
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">
                      Auto-translated by AI when this course is saved or when {lang?.name} is enabled. Edit directly here, or re-translate to overwrite with a fresh AI pass — English stays the source of truth.
                    </p>
                    <div>
                      <label htmlFor={`${fieldId}-translated-title`} className="block text-xs font-semibold text-slate-700 mb-1.5">Title</label>
                      <input id={`${fieldId}-translated-title`} className="input-base" value={getTranslatedText(activeLocale, "title")} onChange={(e) => setTranslatedField(activeLocale, "title", e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor={`${fieldId}-translated-subtitle`} className="block text-xs font-semibold text-slate-700 mb-1.5">Subtitle</label>
                      <input id={`${fieldId}-translated-subtitle`} className="input-base" value={getTranslatedText(activeLocale, "subtitle")} onChange={(e) => setTranslatedField(activeLocale, "subtitle", e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor={`${fieldId}-translated-description`} className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
                      <textarea id={`${fieldId}-translated-description`} className="input-base h-24 resize-none" value={getTranslatedText(activeLocale, "description")} onChange={(e) => setTranslatedField(activeLocale, "description", e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor={`${fieldId}-translated-content-json-marketing-content`} className="block text-xs font-semibold text-slate-700 mb-1.5">Content <span className="text-slate-400 font-normal">(JSON — marketing content object)</span></label>
                      <textarea
                        id={`${fieldId}-translated-content-json-marketing-content`}
                        className="input-base h-56 resize-y font-mono text-xs"
                        value={getTranslatedJsonTextValue(activeLocale, "content")}
                        onChange={(e) => setTranslatedJsonText(activeLocale, "content", e.target.value)}
                        dir="ltr"
                      />
                      {jsonErr && <p className="text-[11px] text-red-500 mt-1">{jsonErr}</p>}
                    </div>
                    <div className="flex justify-end">
                      <button onClick={() => saveTranslation(activeLocale)} disabled={savingTranslation === activeLocale} className="btn-primary !py-2 !px-4 !text-xs">
                        {savingTranslation === activeLocale ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Translation
                      </button>
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}
      </>
    </div>
  );
}
