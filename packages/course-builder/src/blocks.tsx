"use client";

import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import {
  Plus, Trash2, Check, Video, HelpCircle, X, ChevronDown, ChevronUp, Save, Upload, GripVertical, Loader2, Code2, List, Type, Image as ImageIcon, Layers, Columns, Milestone, ListChecks, Shuffle, Minus, Info,
} from "lucide-react";
import { cn } from "./utils";
import { api, refreshAccessToken, RichTextEditor } from "./adapter";
import type { BuilderLesson, LessonPaths } from "./types";

// ─── Block Builder ───────────────────────────────────────────────────────────
// Composes a lesson page from a palette of blocks — each block's shape
// matches the Rise export schema exactly (confirmed while building the
// redesign/migrations earlier this session), so it renders through the
// same shared backend dispatch (`renderBlockItems` in rise-html-blocks.ts)
// used for Rise imports. No new rendering logic, just a UI that produces
// the same item shapes by hand.

export type LessonBlock = { _id: string; type: string; [key: string]: any };

export function newBlockId(): string {
  return `blk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export const BLOCK_TYPES: Array<{ key: string; label: string; icon: React.ElementType; create: () => LessonBlock }> = [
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

export function blockTypeMeta(block: LessonBlock) {
  if (block.type === "interactive") {
    const key = block.family === "flashcard" ? "flashcards" : block.variant;
    return BLOCK_TYPES.find((t) => t.key === key);
  }
  return BLOCK_TYPES.find((t) => t.key === block.type);
}

export function BlockField({ label, value, onChange, textarea, placeholder }: {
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

export function TextBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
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

export function VideoBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  return (
    <div className="space-y-3">
      <BlockField label="Video URL (YouTube, Vimeo, or direct .mp4)" value={block.url ?? ""} onChange={(v) => onChange({ ...block, url: v })} placeholder="https://youtube.com/watch?v=…" />
      <BlockField label="Caption (optional)" value={block.caption ?? ""} onChange={(v) => onChange({ ...block, caption: v })} placeholder="Shown below the video" />
    </div>
  );
}

export const CALLOUT_VARIANTS = [
  { key: "note", label: "Note" },
  { key: "tip", label: "Tip" },
  { key: "warning", label: "Warning" },
];

export function CalloutBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  return (
    <div className="space-y-3">
      <select value={block.variant ?? "note"} onChange={(e) => onChange({ ...block, variant: e.target.value })} className="input-base text-sm">
        {CALLOUT_VARIANTS.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
      </select>
      <BlockField label="Text" value={block.text ?? ""} onChange={(v) => onChange({ ...block, text: v })} textarea placeholder="Write the callout text…" />
    </div>
  );
}

export function CodeBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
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

export function ListBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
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

export function ImageBlockForm({ block, onChange, token }: { block: LessonBlock; onChange: (b: LessonBlock) => void; token: string }) {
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
        const refreshed = await refreshAccessToken();
        if (!refreshed) throw new Error("Session expired");
        activeToken = refreshed;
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

export function EntriesListForm({ block, onChange, showDate, showStepType }: {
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

export function FlashcardsBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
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

export function SortingBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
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

export function KnowledgeCheckBlockForm({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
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

export function BlockForm({ block, onChange, token }: { block: LessonBlock; onChange: (b: LessonBlock) => void; token: string }) {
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

export function BlockCard({ block, index, total, onChange, onRemove, onMoveUp, onMoveDown, token }: {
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

export function BlocksEditor({ lesson, paths, token, onSaved, onContentSaved }: {
  lesson: BuilderLesson; paths: LessonPaths; token: string; onSaved: () => void; onContentSaved: (html: string) => void;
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
        const res: any = await api.post(`${paths.lesson}/blocks/preview`, { blocks }, token);
        setPreviewHtml(res?.data?.content_body ?? res?.content_body ?? "");
      } catch { /* preview is best-effort */ }
    }, 600);
    return () => clearTimeout(t);
  }, [blocks, lesson.id, paths.lesson, token, showPreview]);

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
      const res: any = await api.put(`${paths.lesson}/blocks`, { blocks }, token);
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

