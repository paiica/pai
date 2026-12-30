import type { PrismaClient } from "@prisma/client";

// One definition of "this student has finished this certification's required
// course", shared by the student tracker, the exam-booking gate and the
// certification's progress percentage so they can never disagree.
//
// A course counts as done when EITHER
//   - every lesson in its outline is completed by this student, in whichever
//     player recorded it (the certification's player for a bundled course, or
//     the course's own player), or
//   - the student has a separate enrollment in the same course that is marked
//     completed.
//
// "Every lesson in its outline" means what the player lists: published
// lessons, in published modules, that are visible in the course structure
// (Sublessons are excluded — they're never listed, so they can't block).

type Db = Pick<PrismaClient, "lesson" | "lessonProgress" | "courseEnrollment">;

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

export async function courseLessonStats(db: Db, userId: string, courseId: string) {
  const where = outlineLessonWhere(courseId);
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

export function isCourseDone(stats: { total: number; done: number }, standaloneCompleted: boolean) {
  return standaloneCompleted || (stats.total > 0 && stats.done >= stats.total);
}

export async function requiredCourseStatus(db: Db, userId: string, courseId: string, isFree: boolean) {
  const [standalone, stats] = await Promise.all([
    db.courseEnrollment.findFirst({
      where: { user_id: userId, course_id: courseId },
      select: { id: true, completed_at: true },
    }),
    courseLessonStats(db, userId, courseId),
  ]);
  const standaloneCompleted = !!standalone?.completed_at;
  return {
    // A bundled (free) course is part of the certification — always "owned".
    purchased: isFree || !!standalone,
    // A paid course is only usable through its own purchase, so its lesson
    // progress only exists if they bought it; counting it either way is safe.
    completed: isCourseDone(stats, standaloneCompleted),
  };
}
