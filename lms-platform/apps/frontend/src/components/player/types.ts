// Shared shapes for the lesson player shell (components/player/*).
//
// Both players — certification lessons (/learn/[enrollmentId]/...) and
// prep-course lessons (/learn/course/[enrollmentId]/...) — render the same
// shell. Each route's layout.tsx is a small adapter: it does its own data
// fetch (its own endpoint, unchanged) and maps the response into these
// shapes. Nothing in components/player fetches the outline itself.

export interface PlayerLesson {
  id: string;
  title: string;
  type: string;
  duration_minutes?: number | null;
  /** Only certification outlines carry this today (see showCompletion). */
  completed?: boolean;
  [key: string]: any;
}

export interface PlayerModule {
  id: string;
  title: string;
  lessons: PlayerLesson[];
  /** Only certification outlines carry these today (see showCompletion). */
  completed_count?: number;
  total_count?: number;
  [key: string]: any;
}

/**
 * A "course" inside the player. A prep course is always one group; a
 * certification is its own native modules plus one group per bundled free
 * course, shown one at a time via the sidebar's course switcher.
 */
export interface PlayerGroup {
  key: string;
  label: string;
  modules: PlayerModule[];
  /** Admin can toggle the AI Professor per certification and per course. */
  aiProfessorEnabled: boolean;
}

export interface PlayerBackLink {
  href: string;
  label: string;
  title?: string;
}

/** A lesson flattened out of the outline, in curriculum order. */
export interface FlatLesson extends PlayerLesson {
  moduleId: string;
  moduleTitle: string;
  groupKey?: string;
  groupLabel?: string;
}
