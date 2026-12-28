"use client";

import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import {
  Video, Download, Save, Loader2, Settings, Type,
} from "lucide-react";
import { updateLesson } from "./adapter";
import type { BuilderLesson, LessonPaths } from "./types";
import { LessonTypeOptions, lessonFieldsFromPicker, lessonPickerValue } from "./lesson-kinds";

// ─── Lesson Settings Panel ────────────────────────────────────────────────────

export function LessonSettings({ lesson, paths, token, onSaved }: { lesson: BuilderLesson; paths: LessonPaths; token: string; onSaved: () => void }) {
  const [title, setTitle] = useState(lesson.title);
  const [type, setType] = useState(lessonPickerValue(lesson));
  const [duration, setDuration] = useState(lesson.duration_minutes);
  const [published, setPublished] = useState(lesson.is_published);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setTitle(lesson.title); setType(lessonPickerValue(lesson)); setDuration(lesson.duration_minutes); setPublished(lesson.is_published); }, [lesson.id]);

  async function save() {
    setSaving(true);
    try {
      await updateLesson(paths, { title, ...lessonFieldsFromPicker(type, lessonPickerValue(lesson)), duration_minutes: duration, is_published: published }, token);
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
            <LessonTypeOptions />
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

