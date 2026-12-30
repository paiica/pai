"use client";

import { useState, useEffect, useCallback, useRef, useMemo, useId } from "react";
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
import "@/lib/course-builder-setup";
import {
  VideoEditor, QuizEditor, HtmlEditor, AssignmentEditor, LessonSettings, type LessonPaths, type QuizQuestion,
  assessmentKindLabel, lessonFieldsFromPicker,
  CleaningNotice, CleaningMark, toastSaved,
} from "@paii/course-builder";

function adminLessonPaths(courseId: string, moduleId: string, lessonId: string): LessonPaths {
  return {
    lesson: `/admin/courses/${courseId}/modules/${moduleId}/lessons/${lessonId}`,
    lessonRoot: `/admin/courses/lessons/${lessonId}`,
    updateMethod: "patch",
  };
}

// Wraps a dangerouslySetInnerHTML render with the click-to-categorize sorting
// enhancer (accordion/tabs/flashcards need no JS — this is only for sorting).
// Same cleaning, enhancer and text size as the student course player's
// ReadingContent, so the preview shows what learners actually get.
function ReadingContent({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    return enhanceSortingExercises(ref.current);
  }, [html]);
  return <div ref={ref} className="relative prose prose-slate prose-lg max-w-none text-slate-700 leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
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
                    {assessmentKindLabel(lesson) && (
                      <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0", isSelected ? "bg-white/15 text-white" : "bg-amber-50 text-amber-700")}>{assessmentKindLabel(lesson)}</span>
                    )}
                    {/* Warns when the HTML cleaner will remove part of this lesson for learners. */}
                    {!lesson.external_url && <CleaningMark html={lesson.content} />}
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
                        <CleaningMark html={sub.content} />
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
// Same light markdown the student LabPanel uses for lab captions and
// exercise prompts (escaped first, so cell text can't inject HTML).
function renderLabMarkdown(src: string): string {
  return src
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/^### (.*)$/gm, "<h4>$1</h4>")
    .replace(/^## (.*)$/gm, "<h3>$1</h3>")
    .replace(/^# (.*)$/gm, "<h2>$1</h2>")
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s"]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\n/g, "<br/>");
}

// Read-only view of a lesson's lab for the admin Student View: what the
// student sees under the lesson (captions, code cells, exercise task and
// starter code). Code doesn't run here and an exercise's hidden tests are
// never shown, matching the student player.
function LabPreview({ cells }: { cells: LabCell[] }) {
  return (
    <section className="mt-10 rounded-2xl border border-teal-200 bg-teal-50/40 p-5">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
          <FlaskConical size={16} className="text-teal-600" /> Lab
        </h2>
        <span className="text-[11px] text-slate-500">Preview only. Students run code and check exercises in the course player.</span>
      </div>
      <div className="space-y-3">
        {cells.map((cell, i) => {
          if (cell.type === "markdown") {
            return (
              <div key={i} className="text-sm text-slate-700 leading-relaxed [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:rounded"
                dangerouslySetInnerHTML={{ __html: renderLabMarkdown(cell.content) }} />
            );
          }
          const isExercise = cell.type === "exercise";
          return (
            <div key={i} className={cn("rounded-xl overflow-hidden border bg-white", isExercise ? "border-navy-200" : "border-slate-200")}>
              <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 bg-slate-50">
                <span className={cn("text-[11px] font-semibold uppercase tracking-wide", isExercise ? "text-navy-700" : "text-slate-500")}>
                  {isExercise ? "Exercise" : "Code"}
                </span>
                {cell.runnable === false && (
                  <span className="text-[11px] text-amber-600">{cell.skip_reason ?? "Not runnable in this sandbox"}</span>
                )}
              </div>
              {isExercise && cell.prompt && (
                <div className="px-4 py-3 text-sm text-slate-700 leading-relaxed border-b border-slate-100 [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:rounded"
                  dangerouslySetInnerHTML={{ __html: renderLabMarkdown(cell.prompt) }} />
              )}
              <pre className="m-0 px-4 py-3 bg-[#171527] text-[#e5e4ef] text-[13px] leading-relaxed overflow-x-auto font-mono whitespace-pre">{cell.content || " "}</pre>
              {isExercise && (
                <div className="px-4 py-2 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100">
                  {cell.test_code?.trim() ? "Graded by hidden tests when the student clicks Check my work." : "No tests set yet, so this exercise can't be checked."}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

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
  const fieldId = useId();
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
      toastSaved(content); onSaved();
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
              className="relative min-h-[280px] rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 leading-relaxed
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
              <label htmlFor={`${fieldId}-type`} className="text-xs font-semibold text-slate-600 mb-1.5 block">Type</label>
              <select id={`${fieldId}-type`} value={sublessonKind} onChange={e => setSublessonKind(e.target.value as SublessonKind | "")} className="input-base text-sm">
                <option value="">— Select —</option>
                {(Object.keys(SUBLESSON_KIND_LABEL) as SublessonKind[]).map(k => (
                  <option key={k} value={k}>{SUBLESSON_KIND_LABEL[k]}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${fieldId}-open-behavior`} className="text-xs font-semibold text-slate-600 mb-1.5 block">Open Behavior</label>
              <select id={`${fieldId}-open-behavior`} value={openBehavior} onChange={e => setOpenBehavior(e.target.value as typeof openBehavior)} className="input-base text-sm">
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

      <CleaningNotice html={content} />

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

// ─── Download Editor ──────────────────────────────────────────────────────────

function DownloadEditor({ lesson, courseId, moduleId, token, onSaved }: { lesson: Lesson; courseId: string; moduleId: string; token: string; onSaved: () => void }) {
  const fieldId = useId();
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
      toastSaved(content); onSaved();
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
        <label htmlFor={`${fieldId}-or-paste-url`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 block">Or paste URL</label>
        <input id={`${fieldId}-or-paste-url`} value={url} onChange={e => setUrl(e.target.value)} className="input-base text-sm" placeholder="https://..." />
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
      <CleaningNotice html={content} />
      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
      </button>
    </div>
  );
}

// ─── Student View ─────────────────────────────────────────────────────────────

function StudentCourseView({ modules, course, onExit }: { modules: Module[]; course: any; onExit: () => void }) {
  const fieldId = useId();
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
                  // Rendered the way the student course player shows it
                  // (cleaned HTML, lesson scripts removed, shared sorting
                  // enhancer), not in a script-running iframe, so a lesson
                  // that only works with its own scripts looks broken here
                  // too instead of only for learners.
                  <div key={lesson.id} className="flex-1 overflow-y-auto">
                    <div className="max-w-3xl mx-auto px-8 py-8">
                      <ReadingContent html={lesson.content ?? ""} />
                    </div>
                  </div>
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
                <div className="relative prose prose-sm max-w-none text-slate-700 leading-relaxed mb-6" dangerouslySetInnerHTML={{ __html: sanitizeHtml(lesson.content) }} />
              ) : (
                <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap mb-6">{lesson.content}</p>
              )
            )}

            {(lesson.type === "reading" || lesson.type === "live_session") && lesson.content && (
              <ReadingContent html={lesson.content} />
            )}

            {Array.isArray(lesson.lab_cells_json) && lesson.lab_cells_json.length > 0 && (
              <LabPreview cells={lesson.lab_cells_json} />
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
                        className="relative text-sm text-slate-700 leading-relaxed [&_h1]:text-lg [&_h1]:font-bold [&_h1]:mb-2 [&_h1]:mt-1 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-2 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2 [&_li]:mb-0.5 [&_strong]:font-semibold"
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
                  <label htmlFor={`${fieldId}-written-response-optional`} className="text-sm font-semibold text-slate-700 mb-2 block">Written Response <span className="text-slate-400 font-normal">(optional)</span></label>
                  <textarea id={`${fieldId}-written-response-optional`} className="w-full h-32 border border-slate-200 rounded-xl p-3 text-sm resize-none focus:outline-none" placeholder="Write your response here…" readOnly />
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
  const fieldId = useId();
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
                      {assessmentKindLabel(selectedLesson.lesson) ?? LESSON_TYPE_LABEL[effectiveLessonType(selectedLesson.lesson)] ?? selectedLesson.lesson.type}
                    </p>
                    <p className="text-sm font-semibold text-violet-900 mt-0.5">{selectedLesson.lesson.title}</p>
                    <p className="text-xs text-violet-500 mt-0.5">{selectedLesson.module.title}</p>
                  </div>

                  <div>
                    <label htmlFor={`${fieldId}-topic-focus`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Topic / Focus</label>
                    <textarea
                      id={`${fieldId}-topic-focus`}
                      value={lessonTopic}
                      onChange={e => setLessonTopic(e.target.value)}
                      placeholder={`What should this ${selectedLesson.lesson.type} lesson cover? Be specific for better results.`}
                      className="w-full h-28 input-base text-sm resize-none"
                    />
                  </div>

                  {selectedLesson.lesson.type === "quiz" ? (
                    <div>
                      <label htmlFor={`${fieldId}-questions-to-generate`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Questions to Generate</label>
                      <input id={`${fieldId}-questions-to-generate`} type="number" min={1} max={20} value={numQ}
                        onChange={e => setNumQ(Math.max(1, Math.min(20, +e.target.value)))}
                        className="input-base w-24 text-sm" />
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label htmlFor={`${fieldId}-word-count`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Word Count</label>
                        <input
                          id={`${fieldId}-word-count`}
                          type="number" min={100} max={5000} step={50}
                          value={wordCount}
                          onChange={e => setWordCount(Math.max(100, Math.min(5000, +e.target.value)))}
                          className="input-base text-sm w-full"
                        />
                      </div>
                      <div>
                        <label htmlFor={`${fieldId}-tone`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Tone</label>
                        <select id={`${fieldId}-tone`} value={tone} onChange={e => setTone(e.target.value)} className="input-base text-sm w-full">
                          <option value="professional">Professional</option>
                          <option value="academic">Academic</option>
                          <option value="conversational">Conversational</option>
                          <option value="technical">Technical</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor={`${fieldId}-level`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Level</label>
                        <select id={`${fieldId}-level`} value={level} onChange={e => setLevel(e.target.value)} className="input-base text-sm w-full">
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
                <label htmlFor={`${fieldId}-target-module`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Target Module</label>
                <select id={`${fieldId}-target-module`} value={modTarget} onChange={e => setModTarget(e.target.value)} className="input-base text-sm">
                  {modules.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
                  <option value="new">+ Create new module</option>
                </select>
              </div>

              {modTarget === "new" && (
                <div>
                  <label htmlFor={`${fieldId}-new-module-title`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">New Module Title</label>
                  <input id={`${fieldId}-new-module-title`} value={modNewTitle} onChange={e => setModNewTitle(e.target.value)}
                    placeholder="e.g. Module 3: Advanced AI Applications"
                    className="input-base text-sm" />
                </div>
              )}

              <div>
                <label htmlFor={`${fieldId}-what-should-this-module`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">What should this module cover?</label>
                <textarea
                  id={`${fieldId}-what-should-this-module`}
                  value={modTopic}
                  onChange={e => setModTopic(e.target.value)}
                  placeholder="Describe the topics, learning goals, and what students should know by the end of this module…"
                  className="w-full h-28 input-base text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${fieldId}-number-of-lessons`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Number of Lessons</label>
                  <input id={`${fieldId}-number-of-lessons`} type="number" min={1} max={12} value={modNumLessons}
                    onChange={e => setModNumLessons(Math.max(1, Math.min(12, +e.target.value)))}
                    className="input-base text-sm" />
                </div>
                <div>
                  <label htmlFor={`${fieldId}-questions-quiz`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Questions/Quiz</label>
                  <input id={`${fieldId}-questions-quiz`} type="number" min={1} max={20} value={numQ}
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
                <label htmlFor={`${fieldId}-course-topic-goals`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Course Topic & Goals</label>
                <textarea
                  id={`${fieldId}-course-topic-goals`}
                  value={courseTopic}
                  onChange={e => setCourseTopic(e.target.value)}
                  placeholder="What is this course about? Who is the audience? What will students be able to do after completing it?"
                  className="w-full h-32 input-base text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${fieldId}-modules`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Modules</label>
                  <input id={`${fieldId}-modules`} type="number" min={1} max={10} value={courseNumMods}
                    onChange={e => setCourseNumMods(Math.max(1, Math.min(10, +e.target.value)))}
                    className="input-base text-sm" />
                </div>
                <div>
                  <label htmlFor={`${fieldId}-lessons-module`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Lessons / Module</label>
                  <input id={`${fieldId}-lessons-module`} type="number" min={1} max={10} value={courseLPM}
                    onChange={e => setCourseLPM(Math.max(1, Math.min(10, +e.target.value)))}
                    className="input-base text-sm" />
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-500 flex items-center justify-between">
                <span>Total lessons to create</span>
                <span className="font-bold text-slate-700">{courseNumMods * courseLPM}</span>
              </div>

              <div>
                <label htmlFor={`${fieldId}-questions-per-quiz`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Questions per Quiz</label>
                <input id={`${fieldId}-questions-per-quiz`} type="number" min={1} max={20} value={numQ}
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
          title: newLessonTitle, ...(isLab ? { type: "reading" } : lessonFieldsFromPicker(newLessonType)), order_index: mod.lessons.length,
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
                  <p className="text-xs text-slate-400">{assessmentKindLabel(selectedLesson.lesson) ?? LESSON_TYPE_LABEL[effectiveLessonType(selectedLesson.lesson)] ?? selectedLesson.lesson.type} · {selectedLesson.module.title}</p>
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
                    {selectedLesson.lesson.type === "video" && <VideoEditor lesson={selectedLesson.lesson} paths={adminLessonPaths(courseId, selectedLesson.module.id, selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "html" && <HtmlEditor lesson={selectedLesson.lesson} paths={adminLessonPaths(courseId, selectedLesson.module.id, selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "download" && <DownloadEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "quiz" && <QuizEditor lesson={selectedLesson.lesson} paths={adminLessonPaths(courseId, selectedLesson.module.id, selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "assignment" && <AssignmentEditor lesson={selectedLesson.lesson} paths={adminLessonPaths(courseId, selectedLesson.module.id, selectedLesson.lesson.id)} token={token} onSaved={mutate} />}
                    {selectedLesson.lesson.type === "live_session" && <ReadingEditor lesson={selectedLesson.lesson} courseId={courseId} moduleId={selectedLesson.module.id} token={token} onSaved={mutate} sublessons={modules.find(m => m.id === selectedLesson.module.id)?.lessons.filter(l => l.parent_lesson_id === selectedLesson.lesson.id) ?? []} />}
                  </>
                )}

                {activeTab === "settings" && (
                  <LessonSettings lesson={selectedLesson.lesson} paths={adminLessonPaths(courseId, selectedLesson.module.id, selectedLesson.lesson.id)} token={token} onSaved={mutate} />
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
              <option value="course_exam">Course exam</option>
              <option value="assignment">Assignment</option>
              <option value="project">Project</option>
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
