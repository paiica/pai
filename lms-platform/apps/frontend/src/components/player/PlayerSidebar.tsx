"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronDown, CheckCircle, Circle, Video, FileText, HelpCircle,
  File, Download, Link2, Search, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PlayerGroup, PlayerModule } from "./types";

const LESSON_ICONS: Record<string, React.ElementType> = {
  video: Video,
  reading: FileText,
  quiz: HelpCircle,
  assignment: File,
  download: Download,
  live_session: Link2,
};

function lessonsOf(mod: PlayerModule) {
  return Array.isArray(mod.lessons) ? mod.lessons : [];
}

function ModuleSection({
  mod, lessonHref, currentLessonId, search, showCompletion, onNavigate,
}: {
  mod: PlayerModule;
  lessonHref: (lessonId: string) => string;
  currentLessonId: string | null;
  search: string;
  showCompletion: boolean;
  onNavigate: () => void;
}) {
  const lessons = lessonsOf(mod);
  const hasActive = lessons.some((l) => l.id === currentLessonId);
  const [open, setOpen] = useState(true);

  const filteredLessons = search
    ? lessons.filter((l) => l.title.toLowerCase().includes(search.toLowerCase()))
    : lessons;

  if (search && filteredLessons.length === 0) return null;

  return (
    <div className="border-b border-slate-100 last:border-0">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={cn(
          "w-full flex items-start gap-2.5 px-4 py-3.5 text-left hover:bg-slate-50 transition-colors",
          hasActive && "bg-teal-50/60"
        )}
      >
        <ChevronDown
          size={16}
          className={cn("mt-0.5 flex-shrink-0 text-slate-400 transition-transform", !open && "-rotate-90")}
        />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-navy-900 leading-snug">{mod.title}</p>
          <p className="text-xs text-slate-400 mt-0.5">
            {showCompletion
              ? `${mod.completed_count ?? 0}/${mod.total_count ?? lessons.length} Completed`
              : `${lessons.length} lesson${lessons.length !== 1 ? "s" : ""}`}
          </p>
        </div>
      </button>

      {open && (
        <div>
          {filteredLessons.map((lesson) => {
            const Icon = LESSON_ICONS[lesson.type] ?? FileText;
            const isActive = lesson.id === currentLessonId;
            return (
              <Link
                key={lesson.id}
                href={lessonHref(lesson.id)}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 pl-9 pr-4 py-3 text-left hover:bg-slate-50 transition-colors relative group",
                  isActive && "bg-teal-50"
                )}
              >
                {isActive && <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-teal-600 rounded-r-full" />}
                <Icon size={16} className={cn("flex-shrink-0", isActive ? "text-teal-600" : "text-slate-400")} />
                <span
                  className={cn(
                    "flex-1 text-sm leading-snug line-clamp-2",
                    isActive ? "text-teal-700 font-semibold" : lesson.completed ? "text-slate-400" : "text-slate-700"
                  )}
                >
                  {lesson.title}
                </span>
                {(lesson.duration_minutes ?? 0) > 0 && (
                  <span className="text-xs text-slate-400 flex-shrink-0">{lesson.duration_minutes}m</span>
                )}
                {showCompletion && (
                  <div className="flex-shrink-0">
                    {lesson.completed ? (
                      <CheckCircle size={15} className="text-emerald-500" />
                    ) : (
                      <Circle size={15} className="text-slate-200 group-hover:text-slate-300" />
                    )}
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function PlayerSidebar({
  open, modules, groups, activeGroup, onPickGroup, lessonHref, currentLessonId,
  showCompletion, onNavigate,
}: {
  open: boolean;
  /** The whole outline — only used for the "still loading" check. */
  modules: PlayerModule[];
  groups: PlayerGroup[];
  activeGroup: PlayerGroup | undefined;
  onPickGroup: (key: string) => void;
  lessonHref: (lessonId: string) => string;
  currentLessonId: string | null;
  showCompletion: boolean;
  onNavigate: () => void;
}) {
  const [search, setSearch] = useState("");

  return (
    <div
      className={cn(
        "flex-shrink-0 border-r border-slate-200 flex flex-col overflow-hidden bg-white transition-transform duration-300 z-40",
        "fixed inset-y-14 left-0 w-[85vw] max-w-sm shadow-2xl",
        "lg:static lg:inset-auto lg:w-80 lg:max-w-none lg:shadow-none lg:translate-x-0 lg:transition-none",
        open ? "translate-x-0" : "-translate-x-full",
        !open && "lg:hidden"
      )}
    >
      {/* Course switcher — only when this player bundles more than one
          course's content; each course's module list stays separate (not
          merged into one scrolling list), and this picks which one the
          sidebar below shows. */}
      {groups.length > 1 && (
        <div className="px-3 pt-3 pb-2.5 border-b border-slate-100 bg-slate-50/60">
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">
            Courses in this program
          </p>
          <div className="flex flex-col gap-1">
            {groups.map((group) => (
              <button
                key={group.key}
                onClick={() => onPickGroup(group.key)}
                title={group.label}
                className={cn(
                  "px-3 py-2 rounded-lg text-xs font-semibold text-left transition-colors truncate",
                  activeGroup?.key === group.key
                    ? "bg-navy-900 text-white"
                    : "bg-white border border-slate-200 text-slate-600 hover:border-slate-300"
                )}
              >
                {group.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search */}
      <div className="px-3 py-3 border-b border-slate-100">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search lessons"
            aria-label="Search lessons"
            className="w-full pl-9 pr-7 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-200 focus:border-teal-300 bg-slate-50"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Module list — only the active course's modules. */}
      <div className="flex-1 overflow-y-auto">
        {modules.length === 0 ? (
          <div className="p-4 text-center text-slate-400 text-sm">Loading…</div>
        ) : !activeGroup ? (
          <div className="p-4 text-center text-slate-400 text-sm">No content yet</div>
        ) : (
          activeGroup.modules.map((mod) => (
            <ModuleSection
              key={mod.id}
              mod={mod}
              lessonHref={lessonHref}
              currentLessonId={currentLessonId}
              search={search}
              showCompletion={showCompletion}
              onNavigate={onNavigate}
            />
          ))
        )}
      </div>
    </div>
  );
}
