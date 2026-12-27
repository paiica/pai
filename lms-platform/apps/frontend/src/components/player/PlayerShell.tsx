"use client";

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import toast from "react-hot-toast";
import AiProfessorWidget from "@/components/AiProfessorWidget";
import TextSelectionAskPopup from "@/components/TextSelectionAskPopup";
import { useContentZoom } from "@/lib/useContentZoom";
import PlayerTopBar from "./PlayerTopBar";
import PlayerSidebar from "./PlayerSidebar";
import NotesPanel from "./NotesPanel";
import type { FlatLesson, PlayerBackLink, PlayerGroup, PlayerModule } from "./types";

// Lesson types whose completion is the student's own say-so (they already
// have a mark-complete button, or complete on open), so moving on to the
// next lesson marks them complete too. Not quizzes (pass to complete) or
// assignments (submit to complete).
const AUTO_COMPLETE_TYPES = new Set(["reading", "html", "download", "live_session", "video"]);

/**
 * The one lesson-player shell shared by certifications and prep courses:
 * top bar (sidebar/notes/fullscreen/zoom toggles, back links, title,
 * lesson counter, prev/next), sidebar (course switcher, search, module
 * list), the content area (reading-progress bar, zoom, the route's page as
 * children, "Up next" card), the notes panel and the AI Professor.
 *
 * It does no fetching of its own outline. Each route's layout.tsx fetches
 * its own endpoint and passes the result in; the only requests this shell
 * makes are the ones NotesPanel and AiProfessorWidget already made, under
 * `apiBasePath`.
 */
export default function PlayerShell({
  enrollmentId, token, basePath, apiBasePath, title, titleIcon, backLinks,
  modules, groups, showCompletion, completeLesson, children,
}: {
  enrollmentId: string;
  token: string;
  /** Route prefix: overview at basePath, lessons at basePath/lesson/:id. */
  basePath: string;
  /** API prefix for notes and the AI Professor: "/learn" or "/prep-courses/learn". */
  apiBasePath: "/learn" | "/prep-courses/learn";
  title: string | undefined;
  titleIcon: React.ElementType;
  backLinks: PlayerBackLink[];
  /** The whole outline, flat, in curriculum order (drives prev/next). */
  modules: PlayerModule[];
  /** The same modules grouped by course (drives the sidebar). */
  groups: PlayerGroup[];
  /** Whether the outline carries per-lesson completion (certifications only today). */
  showCompletion: boolean;
  /**
   * Marks a lesson complete (the route's own POST .../complete) and refreshes
   * the outline. When given, moving forward with Next marks the lesson being
   * left complete, the same as pressing its "Mark as complete" button.
   */
  completeLesson?: (lessonId: string) => Promise<unknown>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [notesOpen, setNotesOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [readingPct, setReadingPct] = useState(0);
  const [pendingSelectionQuestion, setPendingSelectionQuestion] = useState<{ text: string; nonce: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const zoom = useContentZoom();

  const lessonHref = useCallback((lessonId: string) => `${basePath}/lesson/${lessonId}`, [basePath]);

  // Sidebar defaults open on desktop, closed on mobile (it's a full-screen
  // overlay drawer below the lg breakpoint — see PlayerSidebar).
  useEffect(() => {
    setSidebarOpen(window.innerWidth >= 1024);
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  }

  function closeSidebarOnMobile() {
    if (window.innerWidth < 1024) setSidebarOpen(false);
  }

  const lessonMatch = pathname.match(/\/lesson\/([^/]+)/);
  const currentLessonId = lessonMatch?.[1] ?? null;

  const allLessons = useMemo<FlatLesson[]>(() => {
    const lessonGroup = new Map<string, { key: string; label: string }>();
    for (const group of groups) {
      for (const mod of group.modules) {
        for (const lesson of Array.isArray(mod.lessons) ? mod.lessons : []) {
          lessonGroup.set(lesson.id, { key: group.key, label: group.label });
        }
      }
    }
    return modules.flatMap((m) =>
      (Array.isArray(m.lessons) ? m.lessons : []).map((l) => ({
        ...l, moduleId: m.id, moduleTitle: m.title,
        groupKey: lessonGroup.get(l.id)?.key, groupLabel: lessonGroup.get(l.id)?.label,
      }))
    );
  }, [modules, groups]);

  const currentIdx = allLessons.findIndex((l) => l.id === currentLessonId);
  const currentLesson = currentIdx >= 0 ? allLessons[currentIdx] : undefined;
  const prevLesson = currentIdx > 0 ? allLessons[currentIdx - 1] : null;
  const nextLesson = currentIdx >= 0 && currentIdx < allLessons.length - 1 ? allLessons[currentIdx + 1] : null;
  const nextStartsNewModule = !!nextLesson && currentLesson?.moduleId !== nextLesson.moduleId;
  const nextStartsNewCourse = !!nextLesson && currentLesson?.groupKey !== nextLesson.groupKey;

  // Moving forward (the "Up next" card, the top bar's next arrow or Finish,
  // the right-arrow key) counts as finishing the lesson being left, for the
  // lesson types a student can already mark complete themselves. Quizzes
  // still complete only when passed and assignments when submitted. Going
  // back or jumping around from the sidebar marks nothing. The request runs
  // alongside the navigation; a refusal (e.g. a required Sublesson not
  // opened yet) shows its message but never blocks moving on.
  const completeOnAdvance = useCallback(() => {
    if (!completeLesson || !currentLesson || currentLesson.completed) return;
    if (!AUTO_COMPLETE_TYPES.has(currentLesson.type)) return;
    completeLesson(currentLesson.id).catch((err: any) => {
      toast.error(err?.message || "Couldn't mark the lesson complete");
    });
  }, [completeLesson, currentLesson]);

  // Which course's modules the sidebar shows — defaults to whichever group
  // contains the active lesson (or the first group on the overview page). A
  // manual pick from the course switcher overrides that until the student
  // navigates to a lesson, at which point it follows the real lesson again.
  const activeGroupKeyFromLesson = currentLesson?.groupKey ?? null;
  const [manualGroupKey, setManualGroupKey] = useState<string | null>(null);
  useEffect(() => { setManualGroupKey(null); }, [currentLessonId]);
  const activeGroupKey = manualGroupKey ?? activeGroupKeyFromLesson ?? groups[0]?.key ?? null;
  const activeGroup = groups.find((g) => g.key === activeGroupKey) ?? groups[0];

  // The AI Professor flag depends on which course the lesson being viewed
  // actually belongs to — deliberately keyed off the real lesson's group
  // (not activeGroup, which can briefly diverge via the course switcher).
  const currentLessonGroupKey = activeGroupKeyFromLesson ?? groups[0]?.key ?? null;
  const aiProfessorEnabled = !!groups.find((g) => g.key === currentLessonGroupKey)?.aiProfessorEnabled;

  const totalCompleted = allLessons.filter((l) => l.completed).length;
  const progressPct = !showCompletion
    ? null
    : allLessons.length > 0 ? Math.round((totalCompleted / allLessons.length) * 100) : 0;

  // Keyboard shortcuts — left/right arrow between lessons. Ignored while
  // typing in the notes textarea, the AI Professor chat input, or the
  // sidebar search box.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
      if (!currentLessonId) return;
      if (e.key === "ArrowLeft" && prevLesson) {
        router.push(lessonHref(prevLesson.id));
      } else if (e.key === "ArrowRight" && nextLesson) {
        completeOnAdvance();
        router.push(lessonHref(nextLesson.id));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentLessonId, prevLesson, nextLesson, lessonHref, router, completeOnAdvance]);

  // Reading progress bar — fills as the student scrolls through the lesson.
  const handleScroll = useCallback(() => {
    const el = mainRef.current;
    if (!el) return;
    const scrollable = el.scrollHeight - el.clientHeight;
    setReadingPct(scrollable > 0 ? Math.min(100, Math.round((el.scrollTop / scrollable) * 100)) : 0);
  }, []);

  useEffect(() => {
    setReadingPct(0);
    mainRef.current?.scrollTo({ top: 0 });
  }, [currentLessonId]);

  return (
    <div ref={containerRef} className="flex flex-col h-screen overflow-hidden bg-white">
      <PlayerTopBar
        title={title}
        titleIcon={titleIcon}
        backLinks={backLinks}
        onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
        notesOpen={notesOpen}
        onToggleNotes={() => setNotesOpen((o) => !o)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        zoom={zoom}
        currentLessonId={currentLessonId}
        currentIdx={currentIdx}
        totalLessons={allLessons.length}
        prevLesson={prevLesson}
        nextLesson={nextLesson}
        overviewHref={basePath}
        lessonHref={lessonHref}
        progressPct={progressPct}
        onAdvance={completeOnAdvance}
      />

      <div className="flex flex-1 min-h-0 relative">
        {/* Mobile backdrop */}
        {sidebarOpen && (
          <div className="fixed inset-0 top-14 z-30 bg-black/40 lg:hidden" onClick={() => setSidebarOpen(false)} />
        )}

        <PlayerSidebar
          open={sidebarOpen}
          modules={modules}
          groups={groups}
          activeGroup={activeGroup}
          onPickGroup={setManualGroupKey}
          lessonHref={lessonHref}
          currentLessonId={currentLessonId}
          showCompletion={showCompletion}
          onNavigate={closeSidebarOnMobile}
        />

        <main ref={mainRef} onScroll={handleScroll} className="flex-1 min-w-0 overflow-y-auto bg-white">
          {currentLessonId && (
            <div className="sticky top-0 z-20 h-[3px] bg-slate-100">
              <div className="h-full bg-teal-500 transition-[width] duration-150" style={{ width: `${readingPct}%` }} />
            </div>
          )}
          <div
            style={{
              width: `${10000 / zoom.zoomLevel}%`,
              transform: `scale(${zoom.zoomLevel / 100})`,
              transformOrigin: "top left",
            }}
          >
            {children}
          </div>
          {currentLessonId && (
            <div className="max-w-3xl mx-auto px-6 pb-16 pt-2">
              <div className="flex items-center justify-between gap-4 p-5 rounded-2xl border border-slate-200 bg-slate-50">
                <div className="min-w-0">
                  <p className="text-xs text-slate-400 font-medium mb-0.5">
                    {nextLesson ? (nextStartsNewCourse ? "New course" : nextStartsNewModule ? "Next module" : "Up next") : "Course complete"}
                  </p>
                  <p className="text-sm font-semibold text-navy-900 truncate">
                    {nextLesson
                      ? (nextStartsNewCourse ? nextLesson.groupLabel : nextStartsNewModule ? nextLesson.moduleTitle : nextLesson.title)
                      : "You've reached the end of this course"}
                  </p>
                </div>
                <Link
                  href={nextLesson ? lessonHref(nextLesson.id) : basePath}
                  onClick={completeOnAdvance}
                  className="btn-primary !py-2.5 !px-5 flex items-center gap-2 flex-shrink-0 max-w-[260px]"
                >
                  <span className="truncate">
                    {nextLesson
                      ? (nextStartsNewCourse ? `Start ${nextLesson.groupLabel}` : nextStartsNewModule ? "Next Module" : "Next Lesson")
                      : "Finish"}
                  </span>
                  <ChevronRight size={16} className="flex-shrink-0" />
                </Link>
              </div>
            </div>
          )}
        </main>

        {currentLessonId && aiProfessorEnabled && (
          <TextSelectionAskPopup
            containerRef={mainRef}
            onAsk={(text) => setPendingSelectionQuestion({ text, nonce: Date.now() })}
          />
        )}

        {notesOpen && currentLessonId && (
          <NotesPanel
            apiBasePath={apiBasePath}
            enrollmentId={enrollmentId}
            lessonId={currentLessonId}
            token={token}
            onClose={() => setNotesOpen(false)}
          />
        )}
      </div>

      {currentLessonId && aiProfessorEnabled && (
        <AiProfessorWidget
          enrollmentId={enrollmentId}
          lessonId={currentLessonId}
          lessonTitle={currentLesson?.title ?? ""}
          courseTitle={currentLesson?.groupLabel ?? title ?? ""}
          apiBasePath={apiBasePath}
          pendingSelectionQuestion={pendingSelectionQuestion}
        />
      )}
    </div>
  );
}
