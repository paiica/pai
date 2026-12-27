"use client";

import { useState, useEffect, useRef } from "react";
import toast from "react-hot-toast";
import {
  Link2, Save, Loader2, Bold, Italic, List, ListOrdered, LayoutGrid,
} from "lucide-react";
import { cn } from "./utils";
import { updateLesson } from "./adapter";
import { enhanceSortingExercises } from "./interactive-content";
import { BlocksEditor } from "./blocks";
import { CleaningNotice, toastSaved } from "./cleaning-notice";
import type { BuilderLesson, LessonPaths } from "./types";

// ─── HTML Editor ─────────────────────────────────────────────────────────────

export function VisualToolbarButton({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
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

// Course lessons keep their HTML in `content`; certification lessons in
// `content_body`. Both save it as `content_body`.
export function HtmlEditor({ lesson, paths, token, onSaved, contentKey = "content" }: {
  lesson: BuilderLesson; paths: LessonPaths; token: string; onSaved: () => void; contentKey?: "content" | "content_body";
}) {
  const savedHtml = (contentKey === "content_body" ? lesson.content_body : lesson.content) ?? "";
  // The course player shows html lessons through the HTML cleaner; the
  // certification player shows them as-is in a sandboxed frame. So only
  // course lessons need the notice about parts the cleaner removes.
  const cleanedForLearners = contentKey === "content";
  const [code, setCode] = useState(savedHtml);
  const [mode, setMode] = useState<"blocks" | "code" | "visual" | "preview">(
    () => (lesson.blocks_json?.length || !savedHtml) ? "blocks" : "code"
  );
  const [saving, setSaving] = useState(false);
  const liveRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCode(savedHtml);
    setMode((lesson.blocks_json?.length || !savedHtml) ? "blocks" : "code");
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
      await updateLesson(paths, { content_body: finalCode }, token);
      if (cleanedForLearners) toastSaved(finalCode); else toast.success("Saved");
      onSaved();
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
          paths={paths}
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
      {cleanedForLearners && <CleaningNotice html={code} />}
      {mode !== "blocks" && (
        <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
        </button>
      )}
    </div>
  );
}

