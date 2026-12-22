"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Plus, Trash2, Edit3, Check, Video, FileText, HelpCircle,
  File, Link2, Download, Eye, EyeOff, X, ChevronLeft,
  ChevronDown, ChevronRight, ChevronUp, Save, Upload, GripVertical,
  BookOpen, Clock, Search, AlertCircle, Loader2, Settings,
  ArrowLeft, ArrowRight, CheckCircle, FileQuestion, Paperclip,
  Sparkles, Code2, PanelLeftClose, PanelLeft, Bold, Italic, List, ListOrdered,
  Type, Image as ImageIcon, Layers, Columns, Milestone, ListChecks, Shuffle, Minus, LayoutGrid, Info, Copy,
  FlaskConical,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import ImportContentButton from "@/components/ImportContentButton";
import ClearBuildButton from "@/components/ClearBuildButton";
import { enhanceSortingExercises } from "@/lib/interactive-content";
import { useConfirm } from "@/components/ConfirmDialog";
import { sanitizeHtml } from "@/lib/sanitize-html";

// Wraps a dangerouslySetInnerHTML render with the click-to-categorize sorting
// enhancer (accordion/tabs/flashcards need no JS — this is only for sorting).
function ReadingContent({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    return enhanceSortingExercises(ref.current);
  }, [html]);
  return <div ref={ref} className="prose prose-sm max-w-none text-slate-700 leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}

const MonacoEditor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.default),
  { ssr: false, loading: () => <div className="h-48 bg-slate-50 animate-pulse rounded-lg" /> }
);

const RichTextEditor = dynamic(
  () => import("@/components/RichTextEditor"),
  { ssr: false, loading: () => <div className="h-72 bg-slate-50 animate-pulse rounded-xl" /> }
);

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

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
  // Sublesson fields — only meaningful when parent_lesson_id is set. See
  // schema.prisma's Lesson model comment for the full rationale.
  parent_lesson_id?: string | null;
  sublesson_kind?: SublessonKind | null;
  visible_in_structure?: boolean;
  available_via_link?: boolean;
  sublesson_required?: boolean;
  track_views?: boolean;
  open_behavior?: "same_page" | "modal" | "dedicated";
};

type SublessonKind = "explanation" | "instructions" | "example" | "tip" | "case_study" | "how_to" | "resource" | "other";

const SUBLESSON_KIND_LABEL: Record<SublessonKind, string> = {
  explanation: "Explanation", instructions: "Instructions", example: "Example", tip: "Tip",
  case_study: "Case Study", how_to: "How-To", resource: "Resource", other: "Other",
};

type LabCell = {
  type: "markdown" | "code" | "exercise";
  content: string;
  runnable?: boolean;
  skip_reason?: string;
  // Exercise-only — `content` doubles as the starter code shown to students.
  prompt?: string;
  test_code?: string;
};

type LessonResource = { id: string; title: string; url: string; file_name?: string; file_type?: string };

const ACCEPTED_FILE_TYPE_OPTIONS = [
  { ext: ".pdf", label: "PDF" }, { ext: ".doc", label: "Word (.doc)" }, { ext: ".docx", label: "Word (.docx)" },
  { ext: ".ppt", label: "PowerPoint (.ppt)" }, { ext: ".pptx", label: "PowerPoint (.pptx)" },
  { ext: ".xls", label: "Excel (.xls)" }, { ext: ".xlsx", label: "Excel (.xlsx)" },
  { ext: ".jpg", label: "Image (.jpg)" }, { ext: ".png", label: "Image (.png)" },
  { ext: ".txt", label: "Text (.txt)" }, { ext: ".zip", label: "Zip Archive" },
];

type Module = { id: string; title: string; description?: string; is_published: boolean; order_index: number; lessons: Lesson[] };

const LESSON_ICONS: Record<string, React.ElementType> = {
  video: Video, reading: FileText, quiz: HelpCircle,
  assignment: File, download: Download, live_session: Link2, html: FileQuestion,
  lab: FlaskConical,
};
const LESSON_COLORS: Record<string, string> = {
  video: "text-blue-600 bg-blue-50", reading: "text-emerald-600 bg-emerald-50",
  quiz: "text-purple-600 bg-purple-50", assignment: "text-amber-600 bg-amber-50",
  download: "text-slate-600 bg-slate-100", live_session: "text-rose-600 bg-rose-50",
  html: "text-orange-600 bg-orange-50", lab: "text-teal-600 bg-teal-50",
};
const LESSON_TYPE_LABEL: Record<string, string> = {
  video: "Video", reading: "Reading", quiz: "Quiz",
  assignment: "Assignment", download: "Download / PDF", live_session: "Live Session", html: "HTML Page",
  lab: "Lab",
};

// "Lab" isn't a real Lesson.type — lab_cells_json attaches to any lesson
// independent of type (see the field's own schema comment), and a Reading
// lesson with lab cells IS what the ReadingEditor's "This lesson includes
// an interactive lab" checkbox already produces. This just gives that
// combination a distinct icon/color/label everywhere lesson type is shown,
// so creating one through "New Lesson" -> Lab feels like a first-class type
// even though under the hood it's still `type: "reading"`.
function effectiveLessonType(lesson: Pick<Lesson, "type" | "lab_cells_json">): string {
  if (lesson.type === "reading" && Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0) return "lab";
  return lesson.type;
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

function CourseSidebar({
  modules, selectedLessonId, onSelectLesson, onAddModule, onDeleteModule,
  onAddLesson, onDeleteLesson, onAddSublesson, courseId, courseTitle, token, onRefresh, studentView,
}: {
  modules: Module[]; selectedLessonId: string | null; onSelectLesson: (l: Lesson, m: Module) => void;
  onAddModule: () => void; onDeleteModule: (m: Module) => void;
  onAddLesson: (m: Module) => void; onDeleteLesson: (l: Lesson, m: Module) => void;
  onAddSublesson: (l: Lesson, m: Module) => void;
  courseId: string; courseTitle: string; token: string; onRefresh: () => void; studentView: boolean;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // Sublesson nesting under a lesson defaults collapsed — a lesson with
  // several sublessons shouldn't visually dominate the sidebar unless the
  // admin is actively working with them.
  const [sublessonsExpanded, setSublessonsExpanded] = useState<Record<string, boolean>>({});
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
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      {/* Search */}
      <div className="p-3 border-b border-slate-100">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search titles, descriptions"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-navy-400"
          />
        </div>
      </div>

      {/* Module list */}
      <div className="flex-1 overflow-y-auto py-2">
        {filtered.map(mod => (
          <div key={mod.id}>
            {/* Module row */}
            <div className="flex items-center gap-1.5 px-2.5 py-2 group hover:bg-slate-50">
              <button onClick={() => setExpanded(p => ({ ...p, [mod.id]: !p[mod.id] }))} className="p-0.5 text-slate-500">
                {expanded[mod.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              <span className="flex-1 text-sm font-semibold text-navy-800 truncate cursor-pointer" onClick={() => setExpanded(p => ({ ...p, [mod.id]: !p[mod.id] }))}>
                {mod.title}
              </span>
              {!studentView && (
                <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5">
                  <button onClick={() => onAddLesson(mod)} className="p-1.5 rounded hover:bg-navy-100 text-slate-400 hover:text-navy-700" title="Add lesson"><Plus size={13} /></button>
                  <button onClick={() => onDeleteModule(mod)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600" title="Delete module"><Trash2 size={13} /></button>
                </div>
              )}
            </div>

            {/* Lesson rows — sublessons (parent_lesson_id set) are grouped
                under their parent instead of rendered as siblings; they're
                a secondary/contextual layer, never a peer of top-level
                lessons in this list (see schema.prisma's Lesson comment). */}
            {expanded[mod.id] && mod.lessons.filter(l => !l.parent_lesson_id).map(lesson => {
              const Icon = LESSON_ICONS[effectiveLessonType(lesson)] ?? FileText;
              const isSelected = lesson.id === selectedLessonId;
              const sublessons = mod.lessons.filter(l => l.parent_lesson_id === lesson.id);
              const subsOpen = !!sublessonsExpanded[lesson.id];
              return (
                <div key={lesson.id}>
                  <div
                    onClick={() => onSelectLesson(lesson, mod)}
                    className={cn(
                      "flex items-center gap-2.5 pl-8 pr-2.5 py-2.5 cursor-pointer group transition-colors",
                      isSelected ? "bg-blue-600 text-white" : "hover:bg-slate-50 text-slate-700"
                    )}
                  >
                    {sublessons.length > 0 ? (
                      <button
                        onClick={e => { e.stopPropagation(); setSublessonsExpanded(p => ({ ...p, [lesson.id]: !subsOpen })); }}
                        className={cn("p-0.5 -ml-1", isSelected ? "text-blue-200" : "text-slate-400")}
                        title={subsOpen ? "Collapse sublessons" : "Expand sublessons"}
                      >
                        {subsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </button>
                    ) : <span className="w-[13px]" />}
                    <Icon size={16} className={isSelected ? "text-white" : "text-slate-400"} />
                    <span className={cn("flex-1 text-sm truncate", isSelected ? "text-white font-medium" : "text-slate-700")}>
                      {lesson.title}
                    </span>
                    {sublessons.length > 0 && (
                      <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full", isSelected ? "bg-blue-500 text-blue-100" : "bg-slate-100 text-slate-400")}>
                        {sublessons.length}
                      </span>
                    )}
                    {!lesson.is_published && !isSelected && (
                      <span className="text-xs text-slate-400">draft</span>
                    )}
                    {!studentView && (
                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5">
                        <button
                          onClick={e => { e.stopPropagation(); onAddSublesson(lesson, mod); setSublessonsExpanded(p => ({ ...p, [lesson.id]: true })); }}
                          className={cn("p-1 rounded", isSelected ? "hover:bg-blue-700 text-blue-200" : "hover:bg-navy-100 text-slate-400 hover:text-navy-700")}
                          title="Add sublesson"
                        ><Plus size={13} /></button>
                        <button
                          onClick={e => { e.stopPropagation(); onDeleteLesson(lesson, mod); }}
                          className={cn("p-1 rounded", isSelected ? "hover:bg-blue-700 text-blue-200" : "hover:bg-red-50 text-slate-400 hover:text-red-600")}
                        ><Trash2 size={13} /></button>
                      </div>
                    )}
                  </div>

                  {/* Sublesson rows — deeper indent, subtly distinct
                      treatment (smaller, muted, "↳" prefix) so they read as
                      children of the lesson above, not peers of it. */}
                  {subsOpen && sublessons.map(sub => {
                    const isSubSelected = sub.id === selectedLessonId;
                    return (
                      <div
                        key={sub.id}
                        onClick={() => onSelectLesson(sub, mod)}
                        className={cn(
                          "flex items-center gap-2 pl-16 pr-2.5 py-2 cursor-pointer group/sub transition-colors border-l-2 ml-8",
                          isSubSelected ? "bg-teal-600 text-white border-teal-700" : "hover:bg-teal-50/60 text-slate-500 border-teal-100"
                        )}
                      >
                        <span className={cn("text-xs", isSubSelected ? "text-teal-200" : "text-teal-400")}>↳</span>
                        <span className={cn("flex-1 text-[13px] truncate", isSubSelected ? "text-white font-medium" : "text-slate-600")}>
                          {sub.title}
                        </span>
                        {sub.sublesson_kind && (
                          <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full whitespace-nowrap", isSubSelected ? "bg-teal-500 text-teal-100" : "bg-teal-50 text-teal-600")}>
                            {SUBLESSON_KIND_LABEL[sub.sublesson_kind]}
                          </span>
                        )}
                        {!studentView && (
                          <button
                            onClick={e => { e.stopPropagation(); onDeleteLesson(sub, mod); }}
                            className={cn("opacity-0 group-hover/sub:opacity-100 p-1 rounded", isSubSelected ? "hover:bg-teal-700 text-teal-200" : "hover:bg-red-50 text-slate-400 hover:text-red-600")}
                          ><Trash2 size={12} /></button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Add lesson button */}
            {!studentView && expanded[mod.id] && (
              <button
                onClick={() => onAddLesson(mod)}
                className="flex items-center gap-2 pl-9 pr-3 py-2 w-full text-sm text-slate-400 hover:text-navy-600 hover:bg-navy-50 transition-colors"
              >
                <Plus size={14} /> Add lesson
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Add module */}
      {!studentView && (
        <div className="p-3 border-t border-slate-100 space-y-2">
          <button onClick={onAddModule} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-dashed border-slate-200 hover:border-navy-300 text-sm text-slate-500 hover:text-navy-700 hover:bg-navy-50 transition-all">
            <Plus size={14} /> New Module
          </button>
          <ImportContentButton
            uploadUrl={`${API_BASE}/admin/courses/${courseId}/import`}
            token={token}
            onImported={onRefresh}
          />
          <ClearBuildButton
            deleteUrl={`/admin/courses/${courseId}/modules`}
            token={token}
            entityLabel={courseTitle}
            moduleCount={modules.length}
            onCleared={onRefresh}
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
  const allCode = cells.filter((c) => c.type === "code" || c.type === "exercise").map((c) => c.content).join("\n");
  return HEAVY_LAB_PACKAGE_PATTERNS.some((re) => re.test(allCode)) ? "e2b" : "pyodide";
}

// Inline panel for drafting a lab with AI from a topic/objective — never
// auto-inserts without review; the professor/admin still has to look at
// what came back (in the normal cell editor below) before saving. Kept as
// a lightweight expandable strip rather than a modal since it's an
// occasional-use accelerator, not the primary authoring path.
function AiLabGenerator({ token, onGenerated }: { token: string; onGenerated: (cells: LabCell[]) => void }) {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState("");
  const [objective, setObjective] = useState("");
  const [difficulty, setDifficulty] = useState("beginner");
  const [generating, setGenerating] = useState(false);

  async function generate() {
    if (!topic.trim()) { toast.error("Describe what the exercise should cover"); return; }
    setGenerating(true);
    try {
      const res: any = await api.post("/ai/generate-lab-exercise", {
        topic, learning_objective: objective || undefined, difficulty,
      }, token);
      const data = res.data ?? res;
      const generated: LabCell[] = Array.isArray(data.cells) ? data.cells : [];
      if (!generated.length) throw new Error("No cells returned");
      onGenerated(generated);
      toast.success("Draft added below — review before saving");
      setOpen(false);
      setTopic(""); setObjective("");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to generate a lab draft");
    } finally {
      setGenerating(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 text-xs font-semibold text-navy-700 hover:text-navy-900">
        <Sparkles size={13} /> Generate with AI
      </button>
    );
  }

  return (
    <div className="border border-navy-200 rounded-xl p-3 space-y-2 bg-navy-50/40">
      <div className="flex items-center gap-1.5 text-xs font-bold text-navy-800"><Sparkles size={13} /> Generate a draft exercise</div>
      <input
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        placeholder="Topic (e.g. list comprehensions, binary search)"
        className="input-base !py-1.5 !text-xs w-full"
      />
      <input
        value={objective}
        onChange={(e) => setObjective(e.target.value)}
        placeholder="Learning objective (optional)"
        className="input-base !py-1.5 !text-xs w-full"
      />
      <div className="flex items-center gap-2">
        <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="input-base !py-1.5 !text-xs !w-auto">
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
        <button onClick={generate} disabled={generating} className="btn-primary !py-1.5 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-50">
          {generating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Generate
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-slate-400 hover:text-slate-600">Cancel</button>
      </div>
    </div>
  );
}

// Notebook-style editor for a lesson's runnable in-browser lab cells
// (Lesson.lab_cells_json — kept separate from blocks_json, which the reading
// content-block editor owns for a different cell shape). Hand-authored cells
// here are interchangeable with the ones prisma/build-lab-cells-*.ts scripts
// generate from source notebooks — same {type, content, runnable, skip_reason}
// shape, rendered by the student-facing LabPanel component either way.
// Exercise cells additionally carry `prompt` (shown to students) and
// `test_code` (never sent to students — LabsService strips it server-side
// and always grades exercises in its own sandbox, see labs.service.ts).
function LabCellsEditor({ cells, onChange, token }: { cells: LabCell[]; onChange: (cells: LabCell[]) => void; token: string }) {
  const runtime = useMemo(() => detectLabRuntime(cells), [cells]);
  function updateCell(i: number, patch: Partial<LabCell>) {
    onChange(cells.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  }
  function addCell(type: "markdown" | "code" | "exercise") {
    onChange([...cells, {
      type, content: "",
      ...(type === "code" ? { runnable: true } : {}),
      ...(type === "exercise" ? { prompt: "", test_code: "" } : {}),
    }]);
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
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className={cn(
          "flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-lg w-fit",
          runtime === "pyodide" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
        )}>
          {runtime === "pyodide"
            ? "This lab will run in the student's browser — free, no cloud sandbox"
            : "This lab needs the cloud sandbox (imports a heavy framework like PyTorch/TensorFlow/OpenCV)"}
        </div>
        <AiLabGenerator token={token} onGenerated={(generated) => onChange([...cells, ...generated])} />
      </div>
      {cells.map((cell, i) => (
        <div key={i} className={cn("border rounded-xl p-3 space-y-2", cell.type === "exercise" ? "border-navy-200 bg-navy-50/30" : "border-slate-200 bg-slate-50")}>
          <div className="flex items-center justify-between">
            <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs">
              <button onClick={() => updateCell(i, { type: "markdown" })} className={cn("px-3 py-1 transition-colors", cell.type === "markdown" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}>Markdown</button>
              <button onClick={() => updateCell(i, { type: "code" })} className={cn("px-3 py-1 border-l border-slate-200 transition-colors", cell.type === "code" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}>Code</button>
              <button onClick={() => updateCell(i, { type: "exercise" })} className={cn("px-3 py-1 border-l border-slate-200 transition-colors flex items-center gap-1", cell.type === "exercise" ? "bg-navy-700 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}><Sparkles size={11} /> Exercise</button>
            </div>
            <div className="flex items-center gap-0.5">
              <button onClick={() => moveCell(i, -1)} disabled={i === 0} className="p-1 text-slate-400 hover:text-navy-700 disabled:opacity-30" title="Move up"><ChevronUp size={14} /></button>
              <button onClick={() => moveCell(i, 1)} disabled={i === cells.length - 1} className="p-1 text-slate-400 hover:text-navy-700 disabled:opacity-30" title="Move down"><ChevronDown size={14} /></button>
              <button onClick={() => removeCell(i)} className="p-1 text-red-400 hover:text-red-600" title="Delete cell"><Trash2 size={14} /></button>
            </div>
          </div>

          {cell.type === "exercise" && (
            <textarea
              value={cell.prompt ?? ""}
              onChange={(e) => updateCell(i, { prompt: e.target.value })}
              className="w-full h-16 text-sm border border-navy-200 rounded-lg p-2 resize-y bg-white"
              placeholder="Instructions shown to the student (what should they implement?)…"
            />
          )}

          {cell.type === "markdown" ? (
            <textarea
              value={cell.content}
              onChange={(e) => updateCell(i, { content: e.target.value })}
              className="w-full h-24 text-sm border border-slate-200 rounded-lg p-2 font-mono resize-y bg-white"
              placeholder="Markdown notes for this cell…"
            />
          ) : (
            <div>
              {cell.type === "exercise" && <p className="text-[11px] font-semibold text-slate-500 mb-1">Starter code (shown &amp; editable by the student)</p>}
              <div className="rounded-lg overflow-hidden border border-slate-200">
                <MonacoEditor
                  height="160px"
                  language="python"
                  theme="vs-dark"
                  value={cell.content}
                  onChange={(v) => updateCell(i, { content: v ?? "" })}
                  options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false }}
                />
              </div>
            </div>
          )}

          {cell.type === "exercise" && (
            <div>
              <p className="text-[11px] font-semibold text-slate-500 mb-1">
                Hidden tests — only call <code className="bg-slate-100 px-1 rounded">__check__(name, condition)</code>, never shown to students
              </p>
              <div className="rounded-lg overflow-hidden border border-slate-200">
                <MonacoEditor
                  height="120px"
                  language="python"
                  theme="vs-dark"
                  value={cell.test_code ?? ""}
                  onChange={(v) => updateCell(i, { test_code: v ?? "" })}
                  options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false }}
                />
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Example: <code className="bg-slate-100 px-1 rounded">__check__("handles zero", my_func(0) == 0)</code>
              </p>
            </div>
          )}

          {(cell.type === "code" || cell.type === "exercise") && (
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
        <button onClick={() => addCell("exercise")} className="btn-outline !py-1.5 !px-3 !text-xs flex items-center gap-1"><Sparkles size={12} /> + Exercise Cell</button>
      </div>
    </div>
  );
}

function ReadingEditor({ lesson, courseId, moduleId, token, onSaved, sublessons }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void; sublessons?: Lesson[] }) {
  const [content, setContent] = useState(lesson.content ?? "");
  const [labEnabled, setLabEnabled] = useState(Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0);
  const [cells, setCells] = useState<LabCell[]>(lesson.lab_cells_json ?? []);
  const [saving, setSaving] = useState(false);
  // "View Code" — same htmlMode/preview pattern as AssignmentEditor below,
  // so an admin can drop into the raw HTML and hand-edit it (e.g. to tweak
  // something a course import produced) without losing the rich-text
  // editor for everyday use.
  const [htmlMode, setHtmlMode] = useState(() => (lesson.content ?? "").trim().startsWith("<"));
  const [preview, setPreview] = useState(false);

  // Sublesson settings — only meaningful (and only shown) when this lesson
  // IS a sublesson, i.e. lesson.parent_lesson_id is set. Defaults here
  // mirror the ones the backend already applies on creation.
  const isSublesson = !!lesson.parent_lesson_id;
  const [sublessonKind, setSublessonKind] = useState<SublessonKind | "">(lesson.sublesson_kind ?? "");
  const [visibleInStructure, setVisibleInStructure] = useState(lesson.visible_in_structure ?? false);
  const [availableViaLink, setAvailableViaLink] = useState(lesson.available_via_link ?? true);
  const [sublessonRequired, setSublessonRequired] = useState(lesson.sublesson_required ?? false);
  const [trackViews, setTrackViews] = useState(lesson.track_views ?? true);
  const [openBehavior, setOpenBehavior] = useState(lesson.open_behavior ?? "modal");
  const [duplicating, setDuplicating] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    setContent(lesson.content ?? "");
    setLabEnabled(Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0);
    setCells(lesson.lab_cells_json ?? []);
    setHtmlMode((lesson.content ?? "").trim().startsWith("<"));
    setPreview(false);
    setSublessonKind(lesson.sublesson_kind ?? "");
    setVisibleInStructure(lesson.visible_in_structure ?? false);
    setAvailableViaLink(lesson.available_via_link ?? true);
    setSublessonRequired(lesson.sublesson_required ?? false);
    setTrackViews(lesson.track_views ?? true);
    setOpenBehavior(lesson.open_behavior ?? "modal");
  }, [lesson.id, lesson.content, lesson.lab_cells_json]);

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, {
        content_body: content,
        lab_cells_json: labEnabled ? cells : null,
        ...(isSublesson ? {
          sublesson_kind: sublessonKind || null,
          visible_in_structure: visibleInStructure,
          available_via_link: availableViaLink,
          sublesson_required: sublessonRequired,
          track_views: trackViews,
          open_behavior: openBehavior,
        } : {}),
      }, token);
      toast.success("Saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  async function duplicateSublesson() {
    setDuplicating(true);
    try {
      await api.post(`/admin/courses/lessons/${lesson.id}/duplicate`, {}, token);
      toast.success("Sublesson duplicated as a draft");
      onSaved();
    } catch { toast.error("Failed to duplicate"); }
    finally { setDuplicating(false); }
  }

  // Points back into the builder with this sublesson pre-selected — a
  // stable reference an admin/instructor can share with a colleague
  // ("check this sublesson"), not a public student-facing URL (a sublesson
  // has no standalone page; students only ever reach one through the
  // contextual link inside its parent lesson, per the whole point of this
  // feature).
  function copySublessonLink() {
    const url = `${window.location.origin}/courses/${courseId}/builder?lesson=${lesson.id}`;
    navigator.clipboard.writeText(url);
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Content</label>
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
              className="min-h-[280px] rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 leading-relaxed
                [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-3 [&_h1]:mt-2
                [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-4
                [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-3
                [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-3
                [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-3 [&_li]:mb-1
                [&_strong]:font-semibold [&_a]:text-navy-600 [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(content) }}
            />
          ) : (
            <div className="rounded-xl overflow-hidden border border-slate-200">
              <MonacoEditor
                height={400}
                language="html"
                value={content}
                onChange={(v) => setContent(v ?? "")}
                options={{
                  minimap: { enabled: false },
                  fontSize: 13,
                  lineNumbers: "off",
                  wordWrap: "on",
                  scrollBeyondLastLine: false,
                  padding: { top: 10, bottom: 10 },
                  folding: false,
                  glyphMargin: false,
                  lineDecorationsWidth: 8,
                  renderLineHighlight: "none",
                  overviewRulerLanes: 0,
                }}
              />
            </div>
          )
        ) : (
          <RichTextEditor value={content} onChange={setContent} placeholder="Write your lesson content here..." token={token} sublessons={sublessons} />
        )}
        <p className="text-[11px] text-slate-400 mt-1">
          {htmlMode
            ? "HTML mode — hand-edit the lesson's raw markup directly."
            : "Rich text — headings, bold/italic, lists, links, images, video. Switch to HTML for full control."}
        </p>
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
            <LabCellsEditor cells={cells} onChange={setCells} token={token} />
          </div>
        )}
      </div>

      {/* Sublesson Settings — only shown for a lesson that IS a sublesson
          (parent_lesson_id set). "Hidden from structure" doesn't mean
          hidden from students — it stays fully reachable through a
          contextual link as long as Available through contextual links
          is on; these two toggles are deliberately independent. */}
      {isSublesson && (
        <div className="border-t border-slate-100 pt-4">
          <p className="text-xs font-bold text-teal-700 uppercase tracking-widest mb-3">Sublesson Settings</p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1.5 block">Type</label>
              <select value={sublessonKind} onChange={e => setSublessonKind(e.target.value as SublessonKind | "")} className="input-base text-sm">
                <option value="">— Select —</option>
                {(Object.keys(SUBLESSON_KIND_LABEL) as SublessonKind[]).map(k => (
                  <option key={k} value={k}>{SUBLESSON_KIND_LABEL[k]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1.5 block">Open Behavior</label>
              <select value={openBehavior} onChange={e => setOpenBehavior(e.target.value as typeof openBehavior)} className="input-base text-sm">
                <option value="modal">Modal (overlay on the lesson)</option>
                <option value="dedicated">Dedicated content view</option>
                <option value="same_page">Same page (inline expand)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4">
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={visibleInStructure} onChange={e => setVisibleInStructure(e.target.checked)} />
              Visible in course structure
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={availableViaLink} onChange={e => setAvailableViaLink(e.target.checked)} />
              Available through contextual links
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={sublessonRequired} onChange={e => setSublessonRequired(e.target.checked)} />
              Required to complete parent lesson
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={trackViews} onChange={e => setTrackViews(e.target.checked)} />
              Track student views
            </label>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
        </button>
        {isSublesson && (
          <>
            <button onClick={duplicateSublesson} disabled={duplicating} className="btn-outline !py-2 !px-4 !text-xs disabled:opacity-60">
              {duplicating ? <Loader2 size={12} className="animate-spin" /> : <Copy size={12} />} Duplicate
            </button>
            <button onClick={copySublessonLink} className="btn-outline !py-2 !px-4 !text-xs">
              {linkCopied ? <Check size={12} className="text-emerald-600" /> : <Link2 size={12} />} {linkCopied ? "Copied!" : "Copy Link"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Video Editor ─────────────────────────────────────────────────────────────

function VideoEditor({ lesson, courseId, moduleId, token, onSaved }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void }) {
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
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, { video_url: url, content_body: content }, token);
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
              className={cn("px-3 py-1 transition-colors", contentMode === "text" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}
            >
              Text
            </button>
            <button
              onClick={() => setContentMode("html")}
              className={cn("px-3 py-1 transition-colors border-l border-slate-200", contentMode === "html" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}
            >
              HTML
            </button>
          </div>
        </div>
        {contentMode === "html" ? (
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            className="w-full h-48 font-mono text-sm border border-slate-200 rounded-xl p-4 resize-none focus:outline-none focus:ring-2 focus:ring-blue-200 bg-slate-950 text-emerald-400"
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

function DownloadEditor({ lesson, courseId, moduleId, token, onSaved }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void }) {
  const [url, setUrl] = useState(lesson.download_url ?? "");
  const [allowDownload, setAllowDownload] = useState(lesson.allow_download ?? true);
  const [content, setContent] = useState(lesson.content ?? "");
  const [contentMode, setContentMode] = useState<"text" | "html">(
    (lesson.content ?? "").trim().startsWith("<") ? "html" : "text"
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUrl(lesson.download_url ?? "");
    setAllowDownload(lesson.allow_download ?? true);
    setContent(lesson.content ?? "");
    setContentMode((lesson.content ?? "").trim().startsWith("<") ? "html" : "text");
  }, [lesson.id]);

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

  async function uploadAndSave(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset input so same file can be re-selected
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
      // Auto-save the URL to the lesson
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, { download_url: fileUrl }, token);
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
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, { download_url: url, allow_download: allowDownload, content_body: content }, token);
      toast.success("Saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Upload PDF / File</label>
        <label className={cn("flex items-center justify-center gap-2 h-24 border-2 border-dashed rounded-xl cursor-pointer transition-colors", uploading ? "border-blue-200 bg-blue-50" : "border-slate-200 hover:border-navy-300 hover:bg-navy-50")}>
          {uploading ? <Loader2 size={20} className="animate-spin text-blue-500" /> : <Upload size={20} className="text-slate-400" />}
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
            <a href={url} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline truncate flex-1">{url.split("/").pop()}</a>
            <button onClick={() => setUrl("")} className="text-slate-400 hover:text-red-500"><X size={14} /></button>
          </div>
        </div>
      )}
      <div>
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Or paste URL</label>
        <input value={url} onChange={e => setUrl(e.target.value)} className="input-base text-sm" placeholder="https://..." />
      </div>

      {/* Explanation shown to students alongside the download */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Explanation</label>
          <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs">
            <button
              onClick={() => setContentMode("text")}
              className={cn("px-3 py-1 transition-colors", contentMode === "text" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}
            >
              Text
            </button>
            <button
              onClick={() => setContentMode("html")}
              className={cn("px-3 py-1 transition-colors border-l border-slate-200", contentMode === "html" ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50")}
            >
              HTML
            </button>
          </div>
        </div>
        {contentMode === "html" ? (
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            className="w-full h-40 font-mono text-sm border border-slate-200 rounded-xl p-4 resize-none focus:outline-none focus:ring-2 focus:ring-blue-200 bg-slate-950 text-emerald-400"
            placeholder={"<p>Write your HTML here…</p>"}
            spellCheck={false}
          />
        ) : (
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            className="w-full h-32 input-base resize-none text-sm leading-relaxed"
            placeholder="Explain what this document is and how students should use it…"
          />
        )}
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
              await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, { allow_download: next }, token);
              toast.success(next ? "Download enabled" : "Download disabled");
              onSaved();
            } catch { setAllowDownload(!next); toast.error("Failed to update"); }
          }}
          className={cn("relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none flex-shrink-0", allowDownload ? "bg-blue-600" : "bg-slate-300")}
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

function QuizEditor({ lesson, courseId, moduleId, token, onSaved }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void }) {
  const confirm = useConfirm();
  const questionsKey = token ? [`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}/questions`, token] : null;
  const { data: qRaw, mutate: mutateQ } = useSWR(questionsKey, ([url, t]) => api.get<any>(url, t), { dedupingInterval: 0 });
  const questions: QuizQuestion[] = (() => { try { const d = (qRaw as any)?.data ?? qRaw; return Array.isArray(d) ? d : []; } catch { return []; } })();

  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ question_text: "", options: ["", "", "", ""], correct_index: 0, explanation: "", question_type: "multiple_choice" });
  const [saving, setSaving] = useState(false);

  // quiz settings
  const [passingScore, setPassingScore] = useState(lesson.passing_score ?? 70);
  const [maxAttempts, setMaxAttempts] = useState(lesson.max_attempts ?? 3);
  const [settingsSaving, setSettingsSaving] = useState(false);

  useEffect(() => { setPassingScore(lesson.passing_score ?? 70); setMaxAttempts(lesson.max_attempts ?? 3); }, [lesson.id]);

  async function saveSettings() {
    setSettingsSaving(true);
    try {
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, { passing_score: passingScore, max_attempts: maxAttempts }, token);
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
      if (editId) { await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}/questions/${editId}`, payload, token); }
      else { await api.post(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}/questions`, payload, token); }
      toast.success(editId ? "Question updated" : "Question added");
      mutateQ(); resetForm();
    } catch { toast.error("Failed to save question"); }
    finally { setSaving(false); }
  }

  async function deleteQuestion(qId: string) {
    if (!(await confirm({ description: "Delete this question?", danger: true }))) return;
    await toast.promise(
      api.delete(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}/questions/${qId}`, token).then(() => mutateQ()),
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
        <button onClick={onMoveUp} disabled={index === 0} aria-label="Move up" className="text-slate-400 hover:text-navy-700 disabled:opacity-30 p-1"><ChevronUp size={14} /></button>
        <button onClick={onMoveDown} disabled={index === total - 1} aria-label="Move down" className="text-slate-400 hover:text-navy-700 disabled:opacity-30 p-1"><ChevronDown size={14} /></button>
        <button onClick={onRemove} aria-label="Remove block" className="text-slate-400 hover:text-red-500 p-1"><Trash2 size={14} /></button>
      </div>
      {open && <div className="p-3">
        <BlockForm block={block} onChange={onChange} token={token} />
      </div>}
    </div>
  );
}

function BlocksEditor({ lesson, courseId, moduleId, token, onSaved, onContentSaved }: {
  lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void; onContentSaved: (html: string) => void;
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
        const res: any = await api.post(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}/blocks/preview`, { blocks }, token);
        setPreviewHtml(res?.data?.content_body ?? res?.content_body ?? "");
      } catch { /* preview is best-effort */ }
    }, 600);
    return () => clearTimeout(t);
  }, [blocks, lesson.id, courseId, moduleId, token, showPreview]);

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
      const res: any = await api.put(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}/blocks`, { blocks }, token);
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

function HtmlEditor({ lesson, courseId, moduleId, token, onSaved }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void }) {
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
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, { content_body: finalCode }, token);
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
          courseId={courseId}
          moduleId={moduleId}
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

// Computed client-side from the same settings the admin is editing — mirrors
// exactly what the student will see (see the student player's availability logic).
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

function AssignmentEditor({ lesson, courseId, moduleId, token, onSaved }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void }) {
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
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, {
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
      await api.post(`/admin/courses/lessons/${lesson.id}/duplicate`, {}, token);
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
            <div className="rounded-xl overflow-hidden border border-slate-200">
              <MonacoEditor
                height={260}
                language="html"
                value={desc}
                onChange={(v) => setDesc(v ?? "")}
                options={{
                  minimap: { enabled: false },
                  fontSize: 13,
                  lineNumbers: "off",
                  wordWrap: "on",
                  scrollBeyondLastLine: false,
                  padding: { top: 10, bottom: 10 },
                  folding: false,
                  glyphMargin: false,
                  lineDecorationsWidth: 8,
                  renderLineHighlight: "none",
                  overviewRulerLanes: 0,
                }}
              />
            </div>
          )
        ) : (
          <RichTextEditor value={desc} onChange={setDesc} placeholder="Describe what students need to do…" minHeight={200} token={token} />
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
  const confirm = useConfirm();
  const { data: resourcesRaw, mutate } = useSWR(
    token && lessonId ? [`/admin/courses/lessons/${lessonId}/resources`, token] as const : null,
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
        await api.post(`/admin/courses/lessons/${lessonId}/resources`, {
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
    if (!(await confirm({ description: `Delete "${r.title}"?`, danger: true }))) return;
    await toast.promise(
      api.delete(`/admin/courses/lessons/${lessonId}/resources/${r.id}`, token).then(() => mutate()),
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

function LessonSettings({ lesson, courseId, moduleId, token, onSaved }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void }) {
  const [title, setTitle] = useState(lesson.title);
  const [type, setType] = useState(lesson.type);
  const [duration, setDuration] = useState(lesson.duration_minutes);
  const [published, setPublished] = useState(lesson.is_published);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setTitle(lesson.title); setType(lesson.type); setDuration(lesson.duration_minutes); setPublished(lesson.is_published); }, [lesson.id]);

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lesson.id}`, { title, type, duration_minutes: duration, is_published: published }, token);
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

// ─── Student View ─────────────────────────────────────────────────────────────

function StudentCourseView({ modules, course, onExit }: { modules: Module[]; course: any; onExit: () => void }) {
  const token = useAuthStore(s => s.accessToken) ?? "";
  const allLessons = modules.flatMap(m => m.lessons.map(l => ({ ...l, moduleName: m.title, moduleId: m.id })));
  const [selectedId, setSelectedId] = useState<string | null>(allLessons[0]?.id ?? null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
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
    if (!lesson || lesson.type !== "quiz") {
      setQuizQuestions([]); setQuizAnswers({}); setQuizSubmitted(false); return;
    }
    api.get<any>(`/admin/courses/${course.id}/modules/${lesson.moduleId}/lessons/${lesson.id}/questions`, token)
      .then(res => setQuizQuestions(res?.data ?? res ?? []))
      .catch(() => setQuizQuestions([]));
  }, [selectedId]);

  return (
    <div className="flex h-[calc(100vh-80px)] border border-slate-200 rounded-xl overflow-hidden">
      {/* Sidebar */}
      {sidebarOpen && (
        <div className="w-80 flex-shrink-0 bg-white border-r border-slate-200 flex flex-col">
          <div className="px-4 py-3.5 border-b border-slate-100 bg-navy-900 flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white truncate">{course.title}</p>
            <button onClick={() => setSidebarOpen(false)} className="text-white/60 hover:text-white flex-shrink-0" title="Collapse sidebar">
              <PanelLeftClose size={16} />
            </button>
          </div>
          <div className="p-3 border-b border-slate-100">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input placeholder="Search titles, descriptions" className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none" readOnly />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto py-2">
            {modules.map(mod => (
              <div key={mod.id}>
                <button onClick={() => setExpanded(p => ({ ...p, [mod.id]: !p[mod.id] }))} className="flex items-center gap-2 w-full px-3 py-2.5 hover:bg-slate-50 text-left">
                  {expanded[mod.id] ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
                  <span className="text-sm font-semibold text-navy-800 flex-1">{mod.title}</span>
                </button>
                {expanded[mod.id] && mod.lessons.map(l => {
                  const Icon = LESSON_ICONS[effectiveLessonType(l)] ?? FileText;
                  const isSelected = l.id === selectedId;
                  return (
                    <button key={l.id} onClick={() => setSelectedId(l.id)} className={cn("flex items-center gap-2.5 w-full pl-8 pr-3 py-2.5 text-left transition-colors", isSelected ? "bg-blue-600 text-white" : "hover:bg-slate-50 text-slate-700")}>
                      <GripVertical size={13} className={isSelected ? "text-blue-300" : "text-slate-300"} />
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

      {/* Content pane — PDF/HTML get full-height layout, everything else scrolls */}
      <div className={cn("flex-1 bg-white relative", (lesson?.download_url && /\.pdf$/i.test(lesson.download_url)) || lesson?.type === "html" ? "flex flex-col overflow-hidden" : "overflow-y-auto")}>
        {!sidebarOpen && (
          <button onClick={() => setSidebarOpen(true)} className="absolute top-3 left-3 z-10 w-8 h-8 rounded-lg bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-500 hover:text-navy-700 hover:bg-slate-50" title="Show modules">
            <PanelLeft size={16} />
          </button>
        )}
        {lesson ? (
          (lesson.download_url && /\.pdf$/i.test(lesson.download_url)) || lesson.type === "html" ? (
            /* ── Full-height PDF / HTML layout ── */
            <>
              <div className="px-6 py-3 border-b border-slate-100 flex items-center justify-between flex-shrink-0">
                <div>
                  <p className="text-xs text-slate-400">{lesson.moduleName}</p>
                  <h1 className="text-lg font-bold text-navy-900 leading-tight">{lesson.title}</h1>
                </div>
                <div className="flex items-center gap-3">
                  {lesson.download_url && (lesson.allow_download ?? true) && (
                    <a href={lesson.download_url} download target="_blank" rel="noreferrer" className="btn-primary !py-1.5 !px-3 !text-xs flex items-center gap-1">
                      <Download size={12} /> Download
                    </a>
                  )}
                  {prev && <button onClick={() => setSelectedId(prev.id)} className="flex items-center gap-1 text-xs text-slate-500 hover:text-navy-700"><ArrowLeft size={13} />{prev.title}</button>}
                  {next && <button onClick={() => setSelectedId(next.id)} className="flex items-center gap-1 text-xs text-slate-500 hover:text-navy-700">{next.title}<ArrowRight size={13} /></button>}
                </div>
              </div>
              {lesson.type === "html" ? (
                lesson.external_url ? (
                  // "Preserve Original Design" imports — real navigation so
                  // the hosted course's own relative asset paths resolve.
                  // key={lesson.id} forces a fresh <iframe> DOM node per
                  // lesson — reusing the same node across this branch and
                  // the srcDoc branch below left `sandbox` applying
                  // inconsistently, so the hosted Rise app threw "sandboxed
                  // and lacks the allow-same-origin flag" and never booted.
                  <iframe
                    key={lesson.id}
                    src={lesson.external_url}
                    className="flex-1 w-full"
                    title={lesson.title}
                    style={{ border: "none" }}
                    sandbox="allow-scripts allow-same-origin"
                  />
                ) : (
                  <iframe
                    key={lesson.id}
                    srcDoc={lesson.content ?? ""}
                    className="flex-1 w-full"
                    title={lesson.title}
                    style={{ border: "none" }}
                    sandbox="allow-scripts"
                  />
                )
              ) : (
                <iframe
                  src={lesson.download_url}
                  className="flex-1 w-full"
                  title={lesson.title}
                  style={{ border: "none" }}
                />
              )}
            </>
          ) : (
          <div className="max-w-3xl mx-auto px-8 py-8">
            <p className="text-xs text-slate-400 mb-1">{lesson.moduleName}</p>
            <h1 className="text-3xl font-bold text-navy-900 mb-6">{lesson.title}</h1>

            {/* Content by type */}
            {lesson.type === "video" && lesson.video_url && (
              <div className="rounded-xl overflow-hidden border border-slate-200 aspect-video mb-6">
                {(lesson.video_url.includes("youtube") || lesson.video_url.includes("youtu.be")) ? (
                  <iframe src={lesson.video_url.replace("watch?v=", "embed/").replace("youtu.be/", "www.youtube.com/embed/")} className="w-full h-full" allowFullScreen title={lesson.title} />
                ) : (
                  <video src={lesson.video_url} controls className="w-full h-full" />
                )}
              </div>
            )}
            {lesson.type === "video" && lesson.content && (
              (lesson.content as string).trim().startsWith("<") ? (
                <div className="prose prose-sm max-w-none text-slate-700 leading-relaxed mb-6" dangerouslySetInnerHTML={{ __html: sanitizeHtml(lesson.content) }} />
              ) : (
                <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap mb-6">{lesson.content}</p>
              )
            )}

            {(lesson.type === "reading" || lesson.type === "live_session") && lesson.content && (
              <ReadingContent html={lesson.content} />
            )}

            {lesson.download_url && !(/\.pdf$/i.test(lesson.download_url)) && (
              <div className="mb-6">
                <div className="flex items-center gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="w-10 h-10 rounded-lg bg-red-100 flex items-center justify-center flex-shrink-0">
                    <File size={20} className="text-red-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-slate-800 text-sm truncate">{lesson.download_url.split("/").pop()}</p>
                    <p className="text-xs text-slate-500">File</p>
                  </div>
                  {(lesson.allow_download ?? true) && (
                    <a href={lesson.download_url} download target="_blank" rel="noreferrer" className="btn-primary !py-2 !px-4 !text-xs flex items-center gap-1 flex-shrink-0">
                      <Download size={13} /> Download
                    </a>
                  )}
                </div>
              </div>
            )}

            {lesson.type === "quiz" && (
              quizQuestions.length > 0 ? (
                <div className="space-y-6">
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
                      <p className="font-semibold text-slate-800 mb-4 text-sm">{qi + 1}. {q.question_text}</p>
                      {q.question_type !== "short_answer" ? (
                        <div className="space-y-2">
                          {q.options.map((opt: string, oi: number) => {
                            const selected = quizAnswers[q.id] === oi;
                            const correct = quizSubmitted && oi === q.correct_index;
                            const wrong = quizSubmitted && selected && oi !== q.correct_index;
                            return (
                              <button key={oi} onClick={() => !quizSubmitted && setQuizAnswers(p => ({ ...p, [q.id]: oi }))}
                                className={cn("flex items-center gap-3 w-full p-3 rounded-lg border text-left text-sm transition-colors",
                                  correct ? "border-emerald-400 bg-emerald-50 text-emerald-700" :
                                  wrong ? "border-red-400 bg-red-50 text-red-700" :
                                  selected ? "border-blue-400 bg-blue-50 text-blue-700" :
                                  "border-slate-200 hover:border-slate-300 text-slate-700")}>
                                <span className="w-6 h-6 rounded-full border border-current flex-shrink-0 flex items-center justify-center text-xs font-bold">
                                  {String.fromCharCode(65 + oi)}
                                </span>
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <textarea className="w-full border border-slate-200 rounded-lg p-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-200" rows={3} placeholder="Write your answer here…" disabled={quizSubmitted} />
                      )}
                      {quizSubmitted && q.explanation && (
                        <p className="mt-3 text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200">{q.explanation}</p>
                      )}
                    </div>
                  ))}
                  {!quizSubmitted ? (
                    <button onClick={() => setQuizSubmitted(true)} className="btn-primary">Submit Quiz</button>
                  ) : (
                    <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-xl text-center">
                      <CheckCircle size={28} className="text-emerald-500 mx-auto mb-2" />
                      <p className="font-semibold text-emerald-700">Quiz Complete!</p>
                      <p className="text-sm text-emerald-600 mt-1">
                        Score: {Object.entries(quizAnswers).filter(([id, ans]) => {
                          const q = quizQuestions.find(q => q.id === id);
                          return q && q.correct_index === ans;
                        }).length} / {quizQuestions.filter(q => q.question_type !== "short_answer").length} correct
                      </p>
                      <button onClick={() => { setQuizAnswers({}); setQuizSubmitted(false); }} className="mt-3 text-xs text-emerald-600 underline">Retake</button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 bg-purple-50 border border-purple-100 rounded-xl text-center">
                  <HelpCircle size={36} className="text-purple-400 mx-auto mb-3" />
                  <p className="font-semibold text-purple-800">Quiz</p>
                  <p className="text-sm text-purple-600 mt-1">No questions added yet.</p>
                </div>
              )
            )}

            {lesson.type === "assignment" && (
              <div className="space-y-4">
                {lesson.content && (
                  <div className="p-5 bg-amber-50 border border-amber-100 rounded-xl">
                    <p className="font-semibold text-amber-800 text-sm mb-2">Instructions</p>
                    {(lesson.content as string).trim().startsWith("<") ? (
                      <div
                        className="text-sm text-slate-700 leading-relaxed [&_h1]:text-lg [&_h1]:font-bold [&_h1]:mb-2 [&_h1]:mt-1 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-2 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2 [&_li]:mb-0.5 [&_strong]:font-semibold"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(lesson.content as string) }}
                      />
                    ) : (
                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{lesson.content}</p>
                    )}
                  </div>
                )}
                {(lesson.max_score || lesson.due_date) && (
                  <p className="text-xs text-amber-600 font-medium">
                    {lesson.max_score ? `Max score: ${lesson.max_score} pts` : ""}
                    {lesson.max_score && lesson.due_date ? " · " : ""}
                    {lesson.due_date ? `Due: ${new Date(lesson.due_date).toLocaleDateString()}` : ""}
                  </p>
                )}
                <div>
                  <label className="text-sm font-semibold text-slate-700 mb-2 block">Written Response <span className="text-slate-400 font-normal">(optional)</span></label>
                  <textarea className="w-full h-32 border border-slate-200 rounded-xl p-3 text-sm resize-none focus:outline-none" placeholder="Write your response here…" readOnly />
                </div>
                <label className="flex flex-col items-center justify-center gap-2 h-20 border-2 border-dashed border-slate-200 rounded-xl cursor-not-allowed opacity-60">
                  <Upload size={16} className="text-slate-400" />
                  <span className="text-xs text-slate-500">Attach file (PDF, Word, etc.)</span>
                </label>
                <button className="btn-primary w-full justify-center opacity-60 cursor-not-allowed" disabled>
                  <Upload size={14} /> Submit Assignment
                </button>
                <p className="text-xs text-center text-slate-400">Preview only — students submit via the learning portal</p>
              </div>
            )}

            {!lesson.content && !lesson.video_url && !lesson.download_url && lesson.type !== "quiz" && lesson.type !== "assignment" && (
              <div className="text-center py-12 text-slate-400">
                <BookOpen size={32} className="mx-auto mb-3" />
                <p className="text-sm">No content added yet.</p>
              </div>
            )}

            {/* Prev / Next */}
            <div className="flex items-center justify-between mt-12 pt-6 border-t border-slate-100">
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
          )
        ) : (
          <div className="flex items-center justify-center h-full text-slate-400">
            <p>Select a lesson to preview</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── AI Assistant Panel ───────────────────────────────────────────────────────

type AiTab = "lesson" | "module" | "course";

type AiProgress = { label: string; done: number; total: number };

function ProgressBar({ p }: { p: AiProgress }) {
  return (
    <div className="p-3 bg-violet-50 rounded-xl border border-violet-100">
      <div className="flex items-center justify-between text-xs text-violet-700 mb-1.5">
        <span className="font-medium truncate">{p.label}</span>
        <span className="flex-shrink-0 ml-2">{p.done} / {p.total}</span>
      </div>
      <div className="h-1.5 bg-violet-200 rounded-full overflow-hidden">
        <div className="h-full bg-violet-600 rounded-full transition-all duration-300"
          style={{ width: `${p.total > 0 ? (p.done / p.total) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

function AiAssistantPanel({
  courseId, course, modules, token, selectedLesson, onRefresh, onClose,
}: {
  courseId: string;
  course: any;
  modules: Module[];
  token: string;
  selectedLesson: { lesson: Lesson; module: Module } | null;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<AiTab>("lesson");

  // ── Lesson tab ────────────────────────────────────────────────────────────
  const [lessonTopic, setLessonTopic] = useState("");
  const [numQ,        setNumQ]        = useState(5);
  const [wordCount,   setWordCount]   = useState(600);
  const [tone,        setTone]        = useState("professional");
  const [level,       setLevel]       = useState("intermediate");
  const [lessonBusy, setLessonBusy] = useState(false);

  // ── Module tab ────────────────────────────────────────────────────────────
  const [modTarget,       setModTarget]       = useState<string>("");        // module id or "new"
  const [modNewTitle,     setModNewTitle]      = useState("");
  const [modTopic,        setModTopic]         = useState("");
  const [modNumLessons,   setModNumLessons]    = useState(5);
  const [modGenContent,   setModGenContent]    = useState(true);
  const [modBusy,         setModBusy]          = useState(false);
  const [modProgress,     setModProgress]      = useState<AiProgress | null>(null);

  // ── Course tab ────────────────────────────────────────────────────────────
  const [courseTopic,     setCourseTopic]      = useState("");
  const [courseNumMods,   setCourseNumMods]    = useState(4);
  const [courseLPM,       setCourseLPM]        = useState(4);
  const [courseGenContent,setCourseGenContent] = useState(true);
  const [courseBusy,      setCourseBusy]       = useState(false);
  const [courseProgress,  setCourseProgress]   = useState<AiProgress | null>(null);

  useEffect(() => {
    if (selectedLesson) setTab("lesson");
  }, [selectedLesson?.lesson.id]);

  useEffect(() => {
    if (modules.length > 0 && !modTarget) setModTarget(modules[0].id);
  }, [modules.length]);

  // ── Shared helpers ─────────────────────────────────────────────────────────

  async function generateLessonContent(lessonId: string, moduleId: string, lesson: Lesson, topicStr: string) {
    const modTitle = modules.find(m => m.id === moduleId)?.title ?? "";
    if (lesson.type === "quiz") {
      const res = await api.post<any>("/ai/generate-course-content", {
        lesson_title: lesson.title, lesson_type: "quiz",
        topic: topicStr || lesson.title, course_title: course.title,
        module_title: modTitle, num_questions: numQ,
      }, token) as any;
      const questions: any[] = res?.data?.questions ?? res?.questions ?? [];
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        await api.post(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lessonId}/questions`, {
          question_text: q.question_text, question_type: "multiple_choice",
          options: q.options, correct_index: q.correct_index,
          explanation: q.explanation ?? "", points: 1, sort_order: i,
        }, token);
      }
    } else {
      const res = await api.post<any>("/ai/generate-course-content", {
        lesson_title: lesson.title, lesson_type: lesson.type,
        topic: topicStr || lesson.title, course_title: course.title,
        module_title: modTitle, word_count: wordCount,
        tone, level,
      }, token) as any;
      await api.patch(`/admin/courses/${courseId}/modules/${moduleId}/lessons/${lessonId}`, {
        content_body: res?.data?.content ?? res?.content ?? "",
      }, token);
    }
  }

  // ── Lesson tab handler ─────────────────────────────────────────────────────

  async function handleGenerateLesson() {
    if (!selectedLesson) return;
    setLessonBusy(true);
    try {
      await generateLessonContent(
        selectedLesson.lesson.id, selectedLesson.module.id, selectedLesson.lesson, lessonTopic
      );
      toast.success("Content generated and saved!");
      setLessonTopic("");
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || "Generation failed");
    } finally {
      setLessonBusy(false);
    }
  }

  // ── Module tab handler ─────────────────────────────────────────────────────

  async function handleGenerateModule() {
    const isNew = modTarget === "new";
    if (isNew && !modNewTitle.trim()) { toast.error("Enter a module title"); return; }
    if (!modTopic.trim()) { toast.error("Describe what this module should cover"); return; }
    setModBusy(true);
    setModProgress(null);
    try {
      // 1. Determine module title
      const moduleTitle = isNew ? modNewTitle.trim() : (modules.find(m => m.id === modTarget)?.title ?? "");

      // 2. AI generates lesson structure
      setModProgress({ label: "Designing lesson structure…", done: 0, total: 1 });
      const structRes = await api.post<any>("/ai/generate-module-structure", {
        course_title: course.title,
        module_title: moduleTitle,
        topic: modTopic,
        num_lessons: modNumLessons,
      }, token) as any;
      const aiLessons: Array<{ title: string; type: string; topic: string }> = structRes?.data?.lessons ?? structRes?.lessons ?? [];
      if (!aiLessons.length) throw new Error("AI returned no lessons");

      // 3. Create module if new
      let targetModuleId = modTarget;
      if (isNew) {
        const modRes = await api.post<any>(`/admin/courses/${courseId}/modules`, {
          title: moduleTitle, order_index: modules.length,
        }, token) as any;
        targetModuleId = (modRes?.data ?? modRes)?.id ?? (modRes?.id);
        if (!targetModuleId) throw new Error("Failed to create module");
        setModNewTitle("");
      }

      // 4. Create lessons
      setModProgress({ label: "Creating lessons…", done: 0, total: aiLessons.length });
      const createdLessons: Array<{ id: string; type: string; title: string; topic: string }> = [];
      for (let i = 0; i < aiLessons.length; i++) {
        const l = aiLessons[i];
        const r = await api.post<any>(`/admin/courses/${courseId}/modules/${targetModuleId}/lessons`, {
          title: l.title, type: l.type || "reading", order_index: i,
        }, token) as any;
        const created = r?.data ?? r;
        createdLessons.push({ id: created.id, type: l.type || "reading", title: l.title, topic: l.topic });
        setModProgress({ label: "Creating lessons…", done: i + 1, total: aiLessons.length });
      }

      await onRefresh();

      // 5. Optionally generate content
      if (modGenContent) {
        let failed = 0;
        for (let i = 0; i < createdLessons.length; i++) {
          const l = createdLessons[i];
          setModProgress({ label: `Generating content: ${l.title}`, done: i, total: createdLessons.length });
          try {
            const fakeLesson: Lesson = {
              id: l.id, module_id: targetModuleId, title: l.title, type: l.type,
              is_published: false, duration_minutes: 0, order_index: i,
            };
            await generateLessonContent(l.id, targetModuleId, fakeLesson, l.topic);
          } catch {
            failed++;
            toast.error(`Content failed: ${l.title}`);
          }
          setModProgress({ label: `Generating content…`, done: i + 1, total: createdLessons.length });
        }
        await onRefresh();
        toast.success(`Module built! ${createdLessons.length - failed} lessons generated${failed ? `, ${failed} failed` : ""}`);
      } else {
        toast.success(`Module created with ${createdLessons.length} lessons!`);
      }

      setModTopic("");
      setModProgress(null);
    } catch (err: any) {
      toast.error(err?.message || "Module generation failed");
      setModProgress(null);
    } finally {
      setModBusy(false);
    }
  }

  // ── Course tab handler ─────────────────────────────────────────────────────

  async function handleGenerateCourse() {
    if (!courseTopic.trim()) { toast.error("Describe what this course should teach"); return; }
    setCourseBusy(true);
    setCourseProgress(null);
    try {
      // 1. Generate full course structure
      setCourseProgress({ label: "Designing course structure…", done: 0, total: 1 });
      const structRes = await api.post<any>("/ai/generate-course-structure", {
        course_title: course.title || "Course",
        topic: courseTopic,
        num_modules: courseNumMods,
        lessons_per_module: courseLPM,
      }, token) as any;
      const aiModules: Array<{ title: string; description: string; lessons: Array<{ title: string; type: string; topic: string }> }> =
        structRes?.data?.modules ?? structRes?.modules ?? [];
      if (!aiModules.length) throw new Error("AI returned no modules");

      const totalLessons = aiModules.reduce((s, m) => s + m.lessons.length, 0);
      let lessonsCreated = 0;

      // 2. Create each module + its lessons
      const createdData: Array<{ moduleId: string; lessons: Array<{ id: string; type: string; title: string; topic: string }> }> = [];
      for (let mi = 0; mi < aiModules.length; mi++) {
        const am = aiModules[mi];
        setCourseProgress({ label: `Creating module ${mi + 1}/${aiModules.length}: ${am.title}`, done: lessonsCreated, total: totalLessons });

        const modRes = await api.post<any>(`/admin/courses/${courseId}/modules`, {
          title: am.title, order_index: modules.length + mi,
          description: am.description,
        }, token) as any;
        const moduleId = (modRes?.data ?? modRes)?.id ?? modRes?.id;
        if (!moduleId) throw new Error(`Failed to create module: ${am.title}`);

        const createdLessons: Array<{ id: string; type: string; title: string; topic: string }> = [];
        for (let li = 0; li < am.lessons.length; li++) {
          const al = am.lessons[li];
          const lr = await api.post<any>(`/admin/courses/${courseId}/modules/${moduleId}/lessons`, {
            title: al.title, type: al.type || "reading", order_index: li,
          }, token) as any;
          const created = lr?.data ?? lr;
          createdLessons.push({ id: created.id, type: al.type || "reading", title: al.title, topic: al.topic });
          lessonsCreated++;
          setCourseProgress({ label: `Creating lessons for "${am.title}"…`, done: lessonsCreated, total: totalLessons });
        }
        createdData.push({ moduleId, lessons: createdLessons });
      }

      await onRefresh();

      // 3. Optionally generate content for all lessons
      if (courseGenContent) {
        let done = 0;
        let failed = 0;
        for (const { moduleId, lessons } of createdData) {
          for (const l of lessons) {
            setCourseProgress({ label: `Generating: ${l.title}`, done, total: totalLessons });
            try {
              const fakeLesson: Lesson = {
                id: l.id, module_id: moduleId, title: l.title, type: l.type,
                is_published: false, duration_minutes: 0, order_index: 0,
              };
              await generateLessonContent(l.id, moduleId, fakeLesson, l.topic);
            } catch {
              failed++;
              toast.error(`Content failed: ${l.title}`);
            }
            done++;
            setCourseProgress({ label: `Generating content…`, done, total: totalLessons });
          }
        }
        await onRefresh();
        toast.success(`Course built! ${aiModules.length} modules, ${totalLessons - failed} lessons${failed ? ` (${failed} failed)` : ""}`);
      } else {
        toast.success(`Course structure created! ${aiModules.length} modules, ${totalLessons} lessons`);
      }

      setCourseTopic("");
      setCourseProgress(null);
    } catch (err: any) {
      toast.error(err?.message || "Course generation failed");
      setCourseProgress(null);
    } finally {
      setCourseBusy(false);
    }
  }

  const anyBusy = lessonBusy || modBusy || courseBusy;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !anyBusy) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [anyBusy, onClose]);

  return (
    <>
      <div className="fixed inset-0 bg-black/20 z-30" onClick={anyBusy ? undefined : onClose} />
      <div role="dialog" aria-modal="true" className="fixed right-0 top-0 h-full w-full max-w-[400px] bg-white border-l border-slate-200 shadow-2xl z-40 flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-r from-violet-600 to-indigo-600 flex-shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-white" />
            <span className="text-white font-bold text-sm">AI Course Assistant</span>
          </div>
          <button onClick={onClose} disabled={anyBusy} aria-label="Close" className="text-white/70 hover:text-white transition-colors disabled:opacity-40"><X size={16} /></button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-200 flex-shrink-0">
          {([
            { id: "lesson", label: "Lesson" },
            { id: "module", label: "Module" },
            { id: "course", label: "Full Course" },
          ] as { id: AiTab; label: string }[]).map(({ id, label }) => (
            <button key={id} onClick={() => setTab(id)}
              className={cn("flex-1 py-2.5 text-xs font-semibold transition-colors",
                tab === id
                  ? "text-violet-700 border-b-2 border-violet-600 bg-violet-50/40"
                  : "text-slate-500 hover:text-slate-700"
              )}>
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto">

          {/* ── Lesson Tab ── */}
          {tab === "lesson" && (
            <div className="p-4 space-y-4">
              {selectedLesson ? (
                <>
                  <div className="p-3 bg-violet-50 rounded-xl border border-violet-100">
                    <p className="text-[10px] font-semibold text-violet-500 uppercase tracking-wide">
                      {LESSON_TYPE_LABEL[effectiveLessonType(selectedLesson.lesson)] ?? selectedLesson.lesson.type}
                    </p>
                    <p className="text-sm font-semibold text-violet-900 mt-0.5">{selectedLesson.lesson.title}</p>
                    <p className="text-xs text-violet-500 mt-0.5">{selectedLesson.module.title}</p>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Topic / Focus</label>
                    <textarea
                      value={lessonTopic}
                      onChange={e => setLessonTopic(e.target.value)}
                      placeholder={`What should this ${selectedLesson.lesson.type} lesson cover? Be specific for better results.`}
                      className="w-full h-28 input-base text-sm resize-none"
                    />
                  </div>

                  {selectedLesson.lesson.type === "quiz" ? (
                    <div>
                      <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Questions to Generate</label>
                      <input type="number" min={1} max={20} value={numQ}
                        onChange={e => setNumQ(Math.max(1, Math.min(20, +e.target.value)))}
                        className="input-base w-24 text-sm" />
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Word Count</label>
                        <input
                          type="number" min={100} max={5000} step={50}
                          value={wordCount}
                          onChange={e => setWordCount(Math.max(100, Math.min(5000, +e.target.value)))}
                          className="input-base text-sm w-full"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Tone</label>
                        <select value={tone} onChange={e => setTone(e.target.value)} className="input-base text-sm w-full">
                          <option value="professional">Professional</option>
                          <option value="academic">Academic</option>
                          <option value="conversational">Conversational</option>
                          <option value="technical">Technical</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Level</label>
                        <select value={level} onChange={e => setLevel(e.target.value)} className="input-base text-sm w-full">
                          <option value="beginner">Beginner</option>
                          <option value="intermediate">Intermediate</option>
                          <option value="advanced">Advanced</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <button onClick={handleGenerateLesson} disabled={lessonBusy}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 transition-all disabled:opacity-60 shadow-sm">
                    {lessonBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {lessonBusy ? "Generating…"
                      : selectedLesson.lesson.type === "quiz" ? `Generate ${numQ} Questions`
                      : "Generate Content"}
                  </button>
                  <p className="text-xs text-slate-400 text-center">
                    {selectedLesson.lesson.type === "quiz"
                      ? "Questions will be added to this quiz."
                      : "Content is saved and loaded in the editor."}
                  </p>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-violet-50 flex items-center justify-center mb-4">
                    <Sparkles size={24} className="text-violet-300" />
                  </div>
                  <p className="text-sm font-semibold text-slate-600">No lesson selected</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-[220px]">Select a lesson from the sidebar to generate its content.</p>
                </div>
              )}
            </div>
          )}

          {/* ── Module Tab ── */}
          {tab === "module" && (
            <div className="p-4 space-y-4">
              <p className="text-xs text-slate-500 leading-relaxed">
                Describe a module and AI will create all lessons and optionally fill in the content.
              </p>

              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Target Module</label>
                <select value={modTarget} onChange={e => setModTarget(e.target.value)} className="input-base text-sm">
                  {modules.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
                  <option value="new">+ Create new module</option>
                </select>
              </div>

              {modTarget === "new" && (
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">New Module Title</label>
                  <input value={modNewTitle} onChange={e => setModNewTitle(e.target.value)}
                    placeholder="e.g. Module 3: Advanced AI Applications"
                    className="input-base text-sm" />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">What should this module cover?</label>
                <textarea
                  value={modTopic}
                  onChange={e => setModTopic(e.target.value)}
                  placeholder="Describe the topics, learning goals, and what students should know by the end of this module…"
                  className="w-full h-28 input-base text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Number of Lessons</label>
                  <input type="number" min={1} max={12} value={modNumLessons}
                    onChange={e => setModNumLessons(Math.max(1, Math.min(12, +e.target.value)))}
                    className="input-base text-sm" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Questions/Quiz</label>
                  <input type="number" min={1} max={20} value={numQ}
                    onChange={e => setNumQ(Math.max(1, Math.min(20, +e.target.value)))}
                    className="input-base text-sm" />
                </div>
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={modGenContent} onChange={e => setModGenContent(e.target.checked)} className="rounded" />
                <span className="text-sm text-slate-700">Also generate lesson content</span>
              </label>

              {modProgress && <ProgressBar p={modProgress} />}

              <button onClick={handleGenerateModule} disabled={modBusy}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 transition-all disabled:opacity-60 shadow-sm">
                {modBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {modBusy ? "Building Module…" : "Build Module"}
              </button>
            </div>
          )}

          {/* ── Course Tab ── */}
          {tab === "course" && (
            <div className="p-4 space-y-4">
              <p className="text-xs text-slate-500 leading-relaxed">
                Describe your course goals and AI will generate the full module and lesson structure, then fill in all the content.
              </p>

              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Course Topic & Goals</label>
                <textarea
                  value={courseTopic}
                  onChange={e => setCourseTopic(e.target.value)}
                  placeholder="What is this course about? Who is the audience? What will students be able to do after completing it?"
                  className="w-full h-32 input-base text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Modules</label>
                  <input type="number" min={1} max={10} value={courseNumMods}
                    onChange={e => setCourseNumMods(Math.max(1, Math.min(10, +e.target.value)))}
                    className="input-base text-sm" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Lessons / Module</label>
                  <input type="number" min={1} max={10} value={courseLPM}
                    onChange={e => setCourseLPM(Math.max(1, Math.min(10, +e.target.value)))}
                    className="input-base text-sm" />
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-500 flex items-center justify-between">
                <span>Total lessons to create</span>
                <span className="font-bold text-slate-700">{courseNumMods * courseLPM}</span>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Questions per Quiz</label>
                <input type="number" min={1} max={20} value={numQ}
                  onChange={e => setNumQ(Math.max(1, Math.min(20, +e.target.value)))}
                  className="input-base w-24 text-sm" />
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={courseGenContent} onChange={e => setCourseGenContent(e.target.checked)} className="rounded" />
                <span className="text-sm text-slate-700">Also generate all lesson content</span>
              </label>

              {courseProgress && <ProgressBar p={courseProgress} />}

              <button onClick={handleGenerateCourse} disabled={courseBusy}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 transition-all disabled:opacity-60 shadow-sm">
                {courseBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {courseBusy ? "Building Course…" : "Build Full Course"}
              </button>

              <p className="text-xs text-slate-400 text-center leading-relaxed">
                This will add {courseNumMods} modules with {courseNumMods * courseLPM} lessons to the existing course.
              </p>
            </div>
          )}

        </div>
      </div>
    </>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function CourseBuilderPage() {
  const confirm = useConfirm();
  const params = useParams();
  const courseId = params.id as string;
  const token = useAuthStore((s) => s.accessToken)!;

  const [showStudentView, setShowStudentView] = useState(false);
  const [selectedLesson, setSelectedLesson] = useState<{ lesson: Lesson; module: Module } | null>(null);
  const [activeTab, setActiveTab] = useState<"content" | "settings">("content");
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  async function handlePublishAll() {
    if (!(await confirm({ description: "Publish all modules and lessons in this course? Students will immediately have access.", danger: false }))) return;
    setPublishing(true);
    try {
      const res = await api.post<any>(`/admin/courses/${courseId}/publish-all`, {}, token) as any;
      const { modules: m, lessons: l } = res?.data ?? res;
      toast.success(`Published ${m} modules and ${l} lessons`);
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Publish failed");
    } finally {
      setPublishing(false);
    }
  }

  // Add module
  const [addingModule, setAddingModule] = useState(false);
  const [moduleTitle, setModuleTitle] = useState("");

  // Add lesson
  const [addingLessonToModule, setAddingLessonToModule] = useState<Module | null>(null);
  const [newLessonTitle, setNewLessonTitle] = useState("");
  const [newLessonType, setNewLessonType] = useState("reading");

  // Add sublesson — a lightweight modal (title only; kind/visibility/etc.
  // are set afterward in the Sublesson Settings panel of its editor, same
  // "create bare, configure after" flow as adding a lesson).
  const [addingSublessonTo, setAddingSublessonTo] = useState<{ lesson: Lesson; module: Module } | null>(null);
  const [newSublessonTitle, setNewSublessonTitle] = useState("");

  // Close whichever "add" modal is open on Escape
  useEffect(() => {
    if (!addingModule && !addingLessonToModule && !addingSublessonTo) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (addingModule) setAddingModule(false);
      if (addingLessonToModule) setAddingLessonToModule(null);
      if (addingSublessonTo) setAddingSublessonTo(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [addingModule, addingLessonToModule, addingSublessonTo]);

  const { data: courseRaw } = useSWR(
    token && courseId ? [`/admin/courses/${courseId}`, token] : null,
    ([url, t]) => api.get<any>(url, t)
  );
  const course = (courseRaw as any)?.data ?? courseRaw ?? { id: courseId, title: "" };

  const { data: modulesRaw, mutate } = useSWR(
    token && courseId ? [`/admin/courses/${courseId}/modules`, token] : null,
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

  // Keep selected lesson in sync after refresh
  useEffect(() => {
    if (!selectedLesson) return;
    const mod = modules.find(m => m.id === selectedLesson.module.id);
    const lesson = mod?.lessons.find(l => l.id === selectedLesson.lesson.id);
    if (mod && lesson) setSelectedLesson({ lesson, module: mod });
  }, [modulesRaw]);

  async function handleAddModule() {
    if (!moduleTitle.trim()) return;
    await toast.promise(
      api.post(`/admin/courses/${courseId}/modules`, { title: moduleTitle, order_index: modules.length }, token)
        .then(() => { setAddingModule(false); setModuleTitle(""); mutate(); }),
      { loading: "Creating…", success: "Module created", error: "Failed" }
    );
  }

  async function handleDeleteModule(mod: Module) {
    if (!(await confirm({ description: `Delete "${mod.title}" and all its lessons?`, danger: true }))) return;
    await toast.promise(
      api.delete(`/admin/courses/${courseId}/modules/${mod.id}`, token).then(() => { if (selectedLesson?.module.id === mod.id) setSelectedLesson(null); mutate(); }),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  async function handleAddLesson(mod: Module) {
    setAddingLessonToModule(mod);
    setNewLessonTitle(""); setNewLessonType("reading");
  }

  async function submitAddLesson() {
    if (!addingLessonToModule || !newLessonTitle.trim()) return;
    const mod = addingLessonToModule;
    // "Lab" isn't a real Lesson.type (see effectiveLessonType's docblock) —
    // create it as a reading lesson, then immediately attach an empty lab
    // cell, the same default the ReadingEditor's lab checkbox uses. The
    // lesson opens straight into the lab editor instead of a blank Reading
    // page the admin would then have to know to check a box on.
    const isLab = newLessonType === "lab";
    await toast.promise(
      (async () => {
        const res = await api.post<any>(`/admin/courses/${courseId}/modules/${mod.id}/lessons`, {
          title: newLessonTitle, type: isLab ? "reading" : newLessonType, order_index: mod.lessons.length,
        }, token) as any;
        if (isLab) {
          const lessonId = (res?.data ?? res)?.id;
          if (lessonId) {
            await api.patch(`/admin/courses/${courseId}/modules/${mod.id}/lessons/${lessonId}`, {
              lab_cells_json: [{ type: "markdown", content: "" }],
            }, token);
          }
        }
        setAddingLessonToModule(null); mutate();
      })(),
      { loading: "Creating…", success: "Lesson created", error: "Failed" }
    );
  }

  function handleAddSublesson(lesson: Lesson, mod: Module) {
    setAddingSublessonTo({ lesson, module: mod });
    setNewSublessonTitle("");
  }

  async function submitAddSublesson() {
    if (!addingSublessonTo || !newSublessonTitle.trim()) return;
    const { lesson, module: mod } = addingSublessonTo;
    await toast.promise(
      api.post(`/admin/courses/${courseId}/modules/${mod.id}/lessons/${lesson.id}/sublessons`, {
        title: newSublessonTitle,
      }, token).then(() => { setAddingSublessonTo(null); mutate(); }),
      { loading: "Creating…", success: "Sublesson created", error: "Failed" }
    );
  }

  async function handleDeleteLesson(lesson: Lesson, mod: Module) {
    if (!(await confirm({ description: `Delete "${lesson.title}"?`, danger: true }))) return;
    await toast.promise(
      api.delete(`/admin/courses/${courseId}/modules/${mod.id}/lessons/${lesson.id}`, token).then(() => { if (selectedLesson?.lesson.id === lesson.id) setSelectedLesson(null); mutate(); }),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  if (!modulesRaw && !courseRaw) {
    return (
      <div className="p-8 flex items-center justify-center h-full">
        <div className="text-center">
          <Loader2 size={24} className="animate-spin text-slate-300 mx-auto mb-3" />
          <p className="text-slate-400 text-sm">Loading course…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-64px)]">
      {/* Top bar */}
      <div className="flex items-center justify-between px-6 py-3 bg-navy-900 border-b border-navy-800 flex-shrink-0">
        <div className="flex items-center gap-3">
          <Link href={`/courses/${courseId}`} className="text-navy-300 hover:text-white transition-colors">
            <ChevronLeft size={16} />
          </Link>
          <span className="text-white font-semibold text-sm truncate max-w-xs">{course.title || "Course Builder"}</span>
          <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium", course.status === "active" ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-500/20 text-slate-300")}>
            {course.status ?? "draft"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-navy-400">{modules.length} modules · {modules.reduce((s, m) => s + m.lessons.length, 0)} lessons</span>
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
          {!showStudentView && (
            <button
              onClick={() => setAiPanelOpen(o => !o)}
              className={cn("px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 border", aiPanelOpen ? "bg-violet-500 text-white border-violet-400" : "bg-navy-800 text-navy-200 border-navy-700 hover:bg-navy-700")}
            >
              <Sparkles size={12} />
              AI Assistant
            </button>
          )}
          <button
            onClick={() => setShowStudentView(!showStudentView)}
            className={cn("px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 border", showStudentView ? "bg-blue-500 text-white border-blue-400" : "bg-navy-800 text-navy-200 border-navy-700 hover:bg-navy-700")}
          >
            {showStudentView ? <EyeOff size={12} /> : <Eye size={12} />}
            {showStudentView ? "Exit Preview" : "Student View"}
          </button>
        </div>
      </div>

      {showStudentView ? (
        <div className="flex-1 overflow-auto p-6 bg-slate-50">
          <StudentCourseView modules={modules} course={course} onExit={() => setShowStudentView(false)} />
        </div>
      ) : (
        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar */}
          <div className="w-72 flex-shrink-0 flex flex-col border-r border-slate-200 overflow-hidden">
            <CourseSidebar
              modules={modules}
              selectedLessonId={selectedLesson?.lesson.id ?? null}
              onSelectLesson={(l, m) => { setSelectedLesson({ lesson: l, module: m }); setActiveTab("content"); }}
              onAddModule={() => setAddingModule(true)}
              onDeleteModule={handleDeleteModule}
              onAddLesson={handleAddLesson}
              onDeleteLesson={handleDeleteLesson}
              onAddSublesson={handleAddSublesson}
              courseId={courseId}
              courseTitle={course.title}
              token={token}
              onRefresh={mutate}
              studentView={false}
            />
          </div>

          {/* Content area */}
          <div className="flex-1 overflow-y-auto bg-white">
            {selectedLesson ? (
              <div className="max-w-3xl mx-auto px-8 py-8">
                {/* Lesson header */}
                <div className="flex items-center gap-2 mb-1">
                  {(() => { const effType = effectiveLessonType(selectedLesson.lesson); const Icon = LESSON_ICONS[effType] ?? FileText; const col = LESSON_COLORS[effType] ?? "text-slate-600 bg-slate-100"; return <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0", col)}><Icon size={14} /></div>; })()}
                  <p className="text-xs text-slate-400">{LESSON_TYPE_LABEL[effectiveLessonType(selectedLesson.lesson)] ?? selectedLesson.lesson.type} · {selectedLesson.module.title}</p>
                </div>
                <h1 className="text-2xl font-bold text-navy-900 mb-6">{selectedLesson.lesson.title}</h1>

                {/* Tabs */}
                <div className="flex gap-1 border-b border-slate-200 mb-6">
                  {(["content", "settings"] as const).map(tab => (
                    <button key={tab} onClick={() => setActiveTab(tab)} className={cn("px-4 py-2 text-xs font-semibold capitalize transition-colors border-b-2", activeTab === tab ? "text-navy-700 border-navy-700" : "text-slate-500 border-transparent hover:text-slate-700")}>
                      {tab === "content" ? "Content" : "Settings"}
                    </button>
                  ))}
                </div>

                {activeTab === "content" && (
                  <>
                    {selectedLesson.lesson.type === "reading" && <ReadingEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} sublessons={modules.find(m => m.id === selectedLesson.module.id)?.lessons.filter(l => l.parent_lesson_id === selectedLesson.lesson.id) ?? []} />}
                    {selectedLesson.lesson.type === "video" && <VideoEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "html" && <HtmlEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "download" && <DownloadEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "quiz" && <QuizEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "assignment" && <AssignmentEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "live_session" && <ReadingEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} sublessons={modules.find(m => m.id === selectedLesson.module.id)?.lessons.filter(l => l.parent_lesson_id === selectedLesson.lesson.id) ?? []} />}
                  </>
                )}

                {activeTab === "settings" && (
                  <LessonSettings lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} />
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center px-8">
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
              <option value="lab">Lab</option>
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

      {/* Add sublesson modal — kind/visibility/etc. are configured
          afterward in the created sublesson's own Settings panel, not here. */}
      {addingSublessonTo && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
            <p className="font-bold text-navy-900 mb-1">New Sublesson</p>
            <p className="text-xs text-slate-500 mb-4">under &ldquo;{addingSublessonTo.lesson.title}&rdquo;</p>
            <input
              value={newSublessonTitle}
              onChange={e => setNewSublessonTitle(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") submitAddSublesson(); if (e.key === "Escape") setAddingSublessonTo(null); }}
              className="input-base mb-4"
              placeholder="Sublesson title"
              autoFocus
            />
            <p className="text-[11px] text-slate-400 mb-4">
              Hidden from the main course structure by default — students reach it through a link you place inside &ldquo;{addingSublessonTo.lesson.title}&rdquo;.
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setAddingSublessonTo(null)} className="btn-outline !py-2 !px-4 !text-sm">Cancel</button>
              <button onClick={submitAddSublesson} className="btn-primary !py-2 !px-4 !text-sm">Create Sublesson</button>
            </div>
          </div>
        </div>
      )}

      {/* AI Assistant Panel */}
      {aiPanelOpen && !showStudentView && (
        <AiAssistantPanel
          courseId={courseId}
          course={course}
          modules={modules}
          token={token}
          selectedLesson={selectedLesson}
          onRefresh={async () => { await mutate(); }}
          onClose={() => setAiPanelOpen(false)}
        />
      )}
    </div>
  );
}
