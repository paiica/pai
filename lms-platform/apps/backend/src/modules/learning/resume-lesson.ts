// Where "Continue" takes a student back into a course or certification:
// the lesson they last opened, unless they already finished it, in which
// case the next unfinished lesson after it (then the first unfinished one
// anywhere). A student who hasn't opened anything yet starts at the first
// unfinished lesson. Returns null when every lesson is complete (the
// player then shows the overview so they can review).
//
// "Last opened" is the LessonProgress row with the latest updated_at:
// opening a lesson touches its row (see recordLessonOpened), and so does
// completing it or any other work on it.

export interface ResumeProgressRow {
  lesson_id: string;
  completed: boolean;
  updated_at: Date;
}

export function pickResumeLesson(orderedLessonIds: string[], rows: ResumeProgressRow[]): string | null {
  if (orderedLessonIds.length === 0) return null;
  const inOutline = new Set(orderedLessonIds);
  const completed = new Set(rows.filter((r) => r.completed).map((r) => r.lesson_id));
  const firstIncomplete = orderedLessonIds.find((id) => !completed.has(id)) ?? null;

  let last: ResumeProgressRow | null = null;
  for (const r of rows) {
    if (!inOutline.has(r.lesson_id)) continue;
    if (!last || r.updated_at > last.updated_at) last = r;
  }
  if (!last) return firstIncomplete;
  if (!completed.has(last.lesson_id)) return last.lesson_id;

  const after = orderedLessonIds.slice(orderedLessonIds.indexOf(last.lesson_id) + 1);
  return after.find((id) => !completed.has(id)) ?? firstIncomplete;
}
