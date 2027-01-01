import type { PrismaClient } from "@prisma/client";

// One definition of "this student has finished this certification's required
// course", shared by the student tracker, the exam-booking gate and the
// certification's progress percentage so they can never disagree.
//
// A course counts as done when ANY of these holds
//   - the student has a CourseCompletion for it: once finished, a course stays
//     finished even if lessons or modules are added later (the new lessons
//     are shown to the student as an update to go through, see
//     courseUpdateInfo), or
//   - every lesson in its outline is completed by this student, in whichever
//     player recorded it (the certification's player for a bundled course, or
//     the course's own player), or
//   - the student has a separate enrollment in the same course that is marked
//     completed.
//
// "Every lesson in its outline" means what the player lists: published
// lessons, in published modules, that are visible in the course structure
// (Sublessons are excluded — they're never listed, so they can't block).

type Db = Pick<PrismaClient, "lesson" | "lessonProgress" | "courseEnrollment" | "courseCompletion">;

// Course statuses a student who already has a course keeps seeing it in.
// Archiving takes a course out of the catalogue and stops new purchases, but
// never removes it from students who have it — whether through their own
// enrollment or as a free required course of their certification. Drafts
// were never released, so they stay hidden. Use this list everywhere a
// student's bundled courses are listed so the player, "My courses" and the
// admin profile always agree.
export const STUDENT_VISIBLE_COURSE_STATUSES = ["active", "archived"] as ("active" | "archived")[];
export const STUDENT_VISIBLE_COURSE_STATUSES_SQL = "('active', 'archived')";

export function outlineLessonWhere(courseId: string) {
  return {
    is_published: true,
    visible_in_structure: true,
    module: { course_id: courseId, is_published: true },
  };
}

// ─── New-lessons rule ────────────────────────────────────────────────────
// A student who had already started a course isn't held to lessons added
// after they started: those show as "New, recommended" and don't count
// toward completion, progress or exam eligibility. A student who hasn't
// started yet gets the whole current course. "Added" is Lesson.added_at /
// Module.added_at, stamped by a database trigger the first time content
// becomes visible; content published before the rule existed has none and
// always counts.

// When the student first opened any lesson of the course's outline, if ever.
export async function courseStartedAt(db: Pick<Db, "lessonProgress">, userId: string, courseId: string): Promise<Date | null> {
  const first = await db.lessonProgress.findFirst({
    where: { user_id: userId, lesson: outlineLessonWhere(courseId) },
    orderBy: { started_at: "asc" },
    select: { started_at: true },
  });
  return first?.started_at ?? null;
}

// Whether a lesson (or its module) was added after the student started.
export function addedAfterStart(startedAt: Date | null, lessonAddedAt?: Date | string | null, moduleAddedAt?: Date | string | null): boolean {
  if (!startedAt) return false;
  const t = startedAt.getTime();
  return [lessonAddedAt, moduleAddedAt].some((a) => a != null && new Date(a).getTime() > t);
}

// The outline lessons that count for this student under the rule.
export function countedLessonWhere(courseId: string, startedAt: Date | null) {
  const base = outlineLessonWhere(courseId);
  if (!startedAt) return base;
  return {
    ...base,
    AND: [
      { OR: [{ added_at: null }, { added_at: { lte: startedAt } }] },
      { module: { OR: [{ added_at: null }, { added_at: { lte: startedAt } }] } },
    ],
  };
}

export async function countedLessonWhereFor(db: Pick<Db, "lessonProgress">, userId: string, courseId: string) {
  return countedLessonWhere(courseId, await courseStartedAt(db, userId, courseId));
}

// Lesson totals for a student. By default under the new-lessons rule (what
// completion and the exam gate use); { all: true } counts the whole current
// outline (what "updated, N new lessons" uses).
export async function courseLessonStats(db: Db, userId: string, courseId: string, opts: { all?: boolean } = {}) {
  const where = opts.all ? outlineLessonWhere(courseId) : await countedLessonWhereFor(db, userId, courseId);
  const [total, done] = await Promise.all([
    db.lesson.count({ where }),
    db.lessonProgress.findMany({
      where: { user_id: userId, completed: true, lesson: where },
      select: { lesson_id: true },
      distinct: ["lesson_id"],
    }),
  ]);
  return { total, done: done.length };
}

export function isCourseDone(stats: { total: number; done: number }, standaloneCompleted: boolean, everCompleted = false) {
  return everCompleted || standaloneCompleted || (stats.total > 0 && stats.done >= stats.total);
}

// Records, once and for good, that the student finished the course if every
// lesson in its outline is now completed. Called after every lesson
// completion (both players' progress recalculation). Never throws on a
// duplicate and never moves an existing completion date.
export async function recordCourseCompletionIfDone(db: Db, userId: string, courseId: string): Promise<boolean> {
  const stats = await courseLessonStats(db, userId, courseId);
  if (!(stats.total > 0 && stats.done >= stats.total)) return false;
  await db.courseCompletion.upsert({
    where: { user_id_course_id: { user_id: userId, course_id: courseId } },
    create: { user_id: userId, course_id: courseId },
    update: {},
  });
  return true;
}

// For a course the student has finished: how many lessons in it they haven't
// done yet (lessons added after they finished). The course stays completed;
// these are shown as "This course has been updated" until the student goes
// through them, at which point the count is 0 and the notice disappears.
export function newLessonsSinceCompletion(stats: { total: number; done: number }, completed: boolean): number {
  return completed ? Math.max(0, stats.total - stats.done) : 0;
}

export async function requiredCourseStatus(db: Db, userId: string, courseId: string, isFree: boolean) {
  const [standalone, stats, allStats, completion] = await Promise.all([
    db.courseEnrollment.findFirst({
      where: { user_id: userId, course_id: courseId },
      select: { id: true, completed_at: true },
    }),
    courseLessonStats(db, userId, courseId),
    courseLessonStats(db, userId, courseId, { all: true }),
    db.courseCompletion.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      select: { completed_at: true },
    }),
  ]);
  const standaloneCompleted = !!standalone?.completed_at;
  const completed = isCourseDone(stats, standaloneCompleted, !!completion);
  return {
    // A bundled (free) course is part of the certification — always "owned".
    purchased: isFree || !!standalone,
    // A paid course is only usable through its own purchase, so its lesson
    // progress only exists if they bought it; counting it either way is safe.
    completed,
    new_lessons: newLessonsSinceCompletion(allStats, completed),
  };
}

// SQL columns for course lists built with raw queries: the course's outline
// size, how much of it the student has done, and when they finished the
// course (if ever). userCol/courseCol are trusted column references from our
// own queries (e.g. "ce.user_id", "c.id"), never user input.
export function courseCompletionSql(userCol: string, courseCol: string): string {
  const outline = `FROM lms.lessons l JOIN lms.modules m ON m.id = l.module_id
          WHERE m.course_id = ${courseCol} AND l.is_published = true AND l.visible_in_structure = true AND m.is_published = true`;
  return `
        (SELECT COUNT(*) ${outline})::int AS outline_total,
        (SELECT COUNT(*) ${outline}
            AND EXISTS (SELECT 1 FROM lms.lesson_progress lp WHERE lp.lesson_id = l.id AND lp.user_id = ${userCol} AND lp.completed = true)
        )::int AS outline_done,
        (SELECT cc.completed_at FROM lms.course_completions cc WHERE cc.user_id = ${userCol} AND cc.course_id = ${courseCol}) AS course_completed_at`;
}

// From a row with courseCompletionSql's columns (plus any completed_at the
// list already had): the permanent completion date, and the number of lessons
// added since — shown to the student as "This course has been updated".
export function courseCompletionInfo(row: { outline_total?: number; outline_done?: number; course_completed_at?: Date | null }, completedAt: Date | null) {
  const completed_at = row.course_completed_at ?? completedAt ?? null;
  const stats = { total: row.outline_total ?? 0, done: row.outline_done ?? 0 };
  return { completed_at, new_lessons_since_completion: newLessonsSinceCompletion(stats, !!completed_at) };
}

// For the student's "My courses" page: when they last worked on the course,
// the next lesson to do (first not-completed lesson of the outline, in
// curriculum order) and roughly how many minutes of lessons are left. Same
// outline definition as courseCompletionSql. Read-only.
export function courseActivitySql(userCol: string, courseCol: string): string {
  const outline = `FROM lms.lessons l JOIN lms.modules m ON m.id = l.module_id
          WHERE m.course_id = ${courseCol} AND l.is_published = true AND l.visible_in_structure = true AND m.is_published = true`;
  const notDone = `NOT EXISTS (SELECT 1 FROM lms.lesson_progress lp WHERE lp.lesson_id = l.id AND lp.user_id = ${userCol} AND lp.completed = true)`;
  const upNext = `${outline} AND ${notDone} ORDER BY m.sort_order ASC, l.sort_order ASC LIMIT 1`;
  return `
        (SELECT MAX(lp.updated_at) ${outline.replace("FROM lms.lessons l", "FROM lms.lesson_progress lp JOIN lms.lessons l ON l.id = lp.lesson_id")} AND lp.user_id = ${userCol}) AS last_activity_at,
        (SELECT l.id ${upNext}) AS up_next_lesson_id,
        (SELECT l.title ${upNext}) AS up_next_lesson_title,
        (SELECT COALESCE(SUM(l.duration_minutes), 0) ${outline} AND ${notDone})::int AS minutes_left`;
}
