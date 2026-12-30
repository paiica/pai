"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Circle, Eye } from "lucide-react";
import { cn } from "@/lib/utils";

// One certification's or course's module-by-module progress, from
// GET /users/:id/learning-progress. Each module shows lessons done out of
// lessons in it; expanding a module lists its lessons with a tick and the
// date completed ("Opened" for a lesson started but not finished).

export interface LessonProgressRow {
  id: string; title: string; type: string;
  completed: boolean; completed_at: string | null; opened: boolean;
}
export interface ModuleProgressRow {
  id: string; title: string; completed_count: number; total_count: number;
  lessons: LessonProgressRow[];
}
export interface LearningProgress {
  completed_lessons: number; total_lessons: number;
  last_activity_at: string | null; modules: ModuleProgressRow[];
}

function fmt(iso: string | null | undefined, withTime = false) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return withTime
    ? d.toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })
    : d.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ModuleProgress({ progress, loading }: { progress?: LearningProgress | null; loading?: boolean }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (loading) return <p className="text-xs text-slate-400">Loading module progress…</p>;
  if (!progress || progress.modules.length === 0) {
    return <p className="text-xs text-slate-400">No published modules yet.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 flex-wrap">
        <span className="font-semibold text-slate-700">
          {plural(progress.modules.length, "module")} · {progress.completed_lessons} of {plural(progress.total_lessons, "lesson")} completed
        </span>
        <span>Last activity: {fmt(progress.last_activity_at, true)}</span>
      </div>
      <ul className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
        {progress.modules.map((m) => {
          const pct = m.total_count > 0 ? Math.round((m.completed_count / m.total_count) * 100) : 0;
          const isOpen = !!open[m.id];
          const done = m.total_count > 0 && m.completed_count === m.total_count;
          return (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))}
                className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 transition-colors"
                aria-expanded={isOpen}
              >
                {isOpen ? <ChevronDown size={14} className="text-slate-400 flex-shrink-0" /> : <ChevronRight size={14} className="text-slate-400 flex-shrink-0" />}
                <span className="text-sm text-slate-700 truncate flex-1 min-w-0">{m.title}</span>
                <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden flex-shrink-0">
                  <div className={cn("h-full rounded-full", done ? "bg-emerald-500" : "bg-teal-500")} style={{ width: `${pct}%` }} />
                </div>
                <span
                  className={cn("text-xs w-24 text-right flex-shrink-0 whitespace-nowrap", done ? "text-emerald-600 font-semibold" : "text-slate-500")}
                  title={`${m.completed_count} of ${plural(m.total_count, "lesson")} in this module completed`}
                >
                  {m.completed_count}/{m.total_count} {m.total_count === 1 ? "lesson" : "lessons"}
                </span>
              </button>
              {isOpen && (
                <ul className="bg-slate-50/60 px-3 pb-2">
                  {m.lessons.length === 0 && <li className="text-xs text-slate-400 py-1.5 pl-6">No published lessons.</li>}
                  {m.lessons.map((l) => (
                    <li key={l.id} className="flex items-center gap-2 py-1.5 pl-6 text-xs">
                      {l.completed
                        ? <CheckCircle2 size={13} className="text-emerald-500 flex-shrink-0" />
                        : l.opened
                          ? <Eye size={13} className="text-amber-500 flex-shrink-0" />
                          : <Circle size={13} className="text-slate-300 flex-shrink-0" />}
                      <span className={cn("truncate flex-1 min-w-0", l.completed ? "text-slate-700" : "text-slate-500")}>{l.title}</span>
                      <span className="text-slate-400 capitalize flex-shrink-0">{l.type.replace("_", " ")}</span>
                      <span className="text-slate-400 w-24 text-right flex-shrink-0">
                        {l.completed ? fmt(l.completed_at) : l.opened ? "Opened" : "Not started"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
