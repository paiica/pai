"use client";

import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import {
  Video, Download, Save, Loader2,
} from "lucide-react";
import { cn } from "./utils";
import { updateLesson } from "./adapter";
import { CleaningNotice, toastSaved } from "./cleaning-notice";
import type { BuilderLesson, LessonPaths } from "./types";

export function VideoEditor({ lesson, paths, token, onSaved }: { lesson: BuilderLesson; paths: LessonPaths; token: string; onSaved: () => void }) {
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
      await updateLesson(paths, { video_url: url, content_body: content }, token);
      toastSaved(content); onSaved();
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

      <CleaningNotice html={content} />
      <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
      </button>
    </div>
  );
}

// ─── Download Editor ──────────────────────────────────────────────────────────

