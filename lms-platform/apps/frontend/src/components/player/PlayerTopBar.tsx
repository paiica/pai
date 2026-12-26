"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Menu, Maximize, Minimize, StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import ContentZoomControl from "@/components/ContentZoomControl";
import type { useContentZoom } from "@/lib/useContentZoom";
import type { FlatLesson, PlayerBackLink } from "./types";

export default function PlayerTopBar({
  title, titleIcon: TitleIcon, backLinks,
  onToggleSidebar, notesOpen, onToggleNotes, isFullscreen, onToggleFullscreen, zoom,
  currentLessonId, currentIdx, totalLessons, prevLesson, nextLesson,
  overviewHref, lessonHref, progressPct, onAdvance,
}: {
  title: string | undefined;
  titleIcon: React.ElementType;
  backLinks: PlayerBackLink[];
  onToggleSidebar: () => void;
  notesOpen: boolean;
  onToggleNotes: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  zoom: ReturnType<typeof useContentZoom>;
  currentLessonId: string | null;
  currentIdx: number;
  totalLessons: number;
  prevLesson: FlatLesson | null;
  nextLesson: FlatLesson | null;
  overviewHref: string;
  lessonHref: (lessonId: string) => string;
  /** Overall completion; null when this player can't compute it. */
  progressPct: number | null;
  /** Called when the student moves forward (next arrow or Finish). */
  onAdvance?: () => void;
}) {
  const iconBtn = "w-8 h-8 rounded-lg flex items-center justify-center transition-colors";

  return (
    <div className="h-14 bg-[#171527] flex items-center px-4 gap-3 flex-shrink-0 border-b border-white/10">
      <button
        onClick={onToggleSidebar}
        className={cn(iconBtn, "text-white/60 hover:text-white hover:bg-white/10")}
        title="Lessons"
        aria-label="Toggle lesson list"
      >
        <Menu size={17} />
      </button>

      <button
        onClick={onToggleNotes}
        className={cn(iconBtn, notesOpen ? "text-teal-400 bg-white/10" : "text-white/60 hover:text-white hover:bg-white/10")}
        title="My notes"
        aria-label="My notes"
        aria-pressed={notesOpen}
      >
        <StickyNote size={16} />
      </button>

      <button
        onClick={onToggleFullscreen}
        className={cn(iconBtn, "text-white/60 hover:text-white hover:bg-white/10")}
        title={isFullscreen ? "Exit full screen" : "Full screen"}
        aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
      >
        {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
      </button>

      <ContentZoomControl
        zoomLevel={zoom.zoomLevel}
        min={zoom.min}
        max={zoom.max}
        onZoomIn={zoom.zoomIn}
        onZoomOut={zoom.zoomOut}
        onReset={zoom.reset}
      />

      <div className="h-5 w-px bg-white/20 hidden sm:block" />

      {backLinks.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          title={link.title}
          className="hidden sm:flex items-center gap-1 text-white/60 hover:text-white text-xs font-medium transition-colors whitespace-nowrap"
        >
          <ChevronLeft size={14} /> {link.label}
        </Link>
      ))}

      <div className="h-5 w-px bg-white/20 hidden sm:block" />

      <div className="flex items-center gap-2 flex-1 min-w-0">
        <div className="w-6 h-6 rounded bg-teal-500/20 flex items-center justify-center flex-shrink-0">
          <TitleIcon size={13} className="text-teal-400" />
        </div>
        <span className="text-white font-semibold text-sm truncate">{title ?? "Loading…"}</span>
      </div>

      {/* Overall progress — on the overview page only */}
      {!currentLessonId && progressPct !== null && totalLessons > 0 && (
        <div className="hidden sm:flex items-center gap-2 mr-2">
          <div className="w-24 h-1 bg-white/10 rounded-full overflow-hidden">
            <div className="h-full bg-teal-400 rounded-full" style={{ width: `${progressPct}%` }} />
          </div>
          <span className="text-white/40 text-xs">{progressPct}%</span>
        </div>
      )}

      {/* Lesson navigation */}
      {currentLessonId && (
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <span className="text-white/40 text-xs">
            <span className="hidden sm:inline">Lesson </span>
            {currentIdx + 1}<span className="hidden sm:inline"> of {totalLessons}</span>
            <span className="sm:hidden">/{totalLessons}</span>
          </span>
          <Link
            href={prevLesson ? lessonHref(prevLesson.id) : overviewHref}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
            title={prevLesson ? "Previous lesson" : "Back to overview"}
            aria-label={prevLesson ? "Previous lesson" : "Back to overview"}
          >
            <ChevronLeft size={15} />
          </Link>
          {nextLesson ? (
            <Link
              href={lessonHref(nextLesson.id)}
              onClick={onAdvance}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
              title="Next lesson"
              aria-label="Next lesson"
            >
              <ChevronRight size={15} />
            </Link>
          ) : (
            <Link
              href={overviewHref}
              onClick={onAdvance}
              className="h-8 px-3 rounded-lg bg-teal-500 hover:bg-teal-400 flex items-center justify-center text-white text-xs font-semibold transition-colors"
            >
              Finish
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
