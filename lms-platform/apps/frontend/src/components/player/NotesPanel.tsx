"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Check, StickyNote, X } from "lucide-react";
import { api } from "@/lib/api";

/**
 * Private per-lesson notes, autosaved one second after the student stops
 * typing. `apiBasePath` is "/learn" (certifications) or
 * "/prep-courses/learn" (prep courses); the endpoints are
 * GET/PUT {apiBasePath}/{enrollmentId}/lesson/{lessonId}/note.
 */
export default function NotesPanel({
  apiBasePath, enrollmentId, lessonId, token, onClose,
}: { apiBasePath: string; enrollmentId: string; lessonId: string; token: string; onClose: () => void }) {
  const { data } = useSWR(
    [`${apiBasePath}/${enrollmentId}/lesson/${lessonId}/note`, token],
    ([url, t]) => api.get<any>(url, t).then((r) => (r as any).data ?? r)
  );

  const [content, setContent] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const loadedLessonRef = useRef<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (data && loadedLessonRef.current !== lessonId) {
      setContent(data.content ?? "");
      loadedLessonRef.current = lessonId;
    }
  }, [data, lessonId]);

  function handleChange(value: string) {
    setContent(value);
    setSaveState("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await api.put(`${apiBasePath}/${enrollmentId}/lesson/${lessonId}/note`, { content: value }, token);
        setSaveState("saved");
      } catch {
        setSaveState("idle");
      }
    }, 1000);
  }

  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current); }, []);

  return (
    <div className="fixed right-0 top-14 bottom-0 w-96 max-w-full z-40 bg-white border-l border-slate-200 shadow-2xl flex flex-col">
      <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-slate-100 flex-shrink-0">
        <div className="w-8 h-8 rounded-lg bg-teal-50 flex items-center justify-center flex-shrink-0">
          <StickyNote size={15} className="text-teal-600" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-navy-900">My Notes</p>
          <p className="text-[11px] text-slate-400 flex items-center gap-1">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && (<><Check size={10} className="text-emerald-500" /> Saved</>)}
            {saveState === "idle" && "Private — only you can see this"}
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close notes"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors flex-shrink-0"
        >
          <X size={16} />
        </button>
      </div>
      <textarea
        value={content}
        onChange={(e) => handleChange(e.target.value)}
        placeholder="Jot down anything you want to remember from this lesson…"
        className="flex-1 p-4 text-sm text-slate-700 leading-relaxed resize-none focus:outline-none"
      />
    </div>
  );
}
