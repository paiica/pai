import {
  isCourseDone, outlineLessonWhere, requiredCourseStatus, recordCourseCompletionIfDone, courseCompletionInfo,
  addedAfterStart, countedLessonWhere,
} from "./required-course-progress";

// The one rule for "required course finished", shared by the student's
// tracker, the exam-booking gate and the certification progress bar.
// Nothing here touches a database.
describe("required course progress", () => {
  function db(opts: { total: number; done: string[]; standalone?: { completed_at: Date | null } | null; finishedAt?: Date | null; startedAt?: Date; countedTotal?: number }) {
    return {
      // Under the new-lessons rule the where carries an AND (only once the
      // student has started); countedTotal is the outline minus new lessons.
      lesson: { count: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(where.AND ? (opts.countedTotal ?? opts.total) : opts.total)) },
      lessonProgress: {
        findMany: jest.fn().mockResolvedValue(opts.done.map((lesson_id) => ({ lesson_id }))),
        findFirst: jest.fn().mockResolvedValue(opts.startedAt ? { started_at: opts.startedAt } : null),
      },
      courseEnrollment: { findFirst: jest.fn().mockResolvedValue(opts.standalone ? { id: "ce-1", ...opts.standalone } : null) },
      courseCompletion: {
        findUnique: jest.fn().mockResolvedValue(opts.finishedAt ? { completed_at: opts.finishedAt } : null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    } as any;
  }

  it("is done when every outline lesson is completed, in either player", async () => {
    const d = db({ total: 3, done: ["l1", "l2", "l3"] });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: true, new_lessons: 0 });
    // Progress is read by student and lesson, not by one enrollment's id.
    expect(d.lessonProgress.findMany).toHaveBeenCalledWith({
      where: { user_id: "u1", completed: true, lesson: outlineLessonWhere("c1") },
      select: { lesson_id: true },
      distinct: ["lesson_id"],
    });
  });

  it("does not hold a student who had started to lessons added after", async () => {
    // 3 lessons when they started, 2 added later: they did the original 3.
    const d = db({ total: 5, countedTotal: 3, done: ["l1", "l2", "l3"], startedAt: new Date("2026-11-01T00:00:00Z") });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: true, new_lessons: 2 });
  });

  it("gives a student who has not started the whole current course", async () => {
    const d = db({ total: 5, countedTotal: 3, done: ["l1", "l2", "l3"] });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: false, new_lessons: 0 });
  });

  it("flags only content added after the start", () => {
    const start = new Date("2026-11-01T00:00:00Z");
    expect(addedAfterStart(start, "2026-12-01T00:00:00Z", null)).toBe(true);
    expect(addedAfterStart(start, null, new Date("2026-12-01T00:00:00Z"))).toBe(true);
    expect(addedAfterStart(start, "2026-10-01T00:00:00Z", null)).toBe(false);
    expect(addedAfterStart(start, null, null)).toBe(false);
    expect(addedAfterStart(null, "2026-12-01T00:00:00Z", null)).toBe(false);
    expect(countedLessonWhere("c1", null)).toEqual(outlineLessonWhere("c1"));
  });

  it("is not done while outline lessons remain", async () => {
    const d = db({ total: 3, done: ["l1"] });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: false, new_lessons: 0 });
  });

  it("counts a completed separate enrollment in the same course", async () => {
    const d = db({ total: 3, done: [], standalone: { completed_at: new Date() } });
    // Completed stands; lessons not done since are reported as new.
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: true, new_lessons: 3 });
  });

  it("a paid course is only purchased with its own enrollment", async () => {
    await expect(requiredCourseStatus(db({ total: 2, done: [] }), "u1", "c1", false))
      .resolves.toEqual({ purchased: false, completed: false, new_lessons: 0 });
    await expect(requiredCourseStatus(db({ total: 2, done: [], standalone: { completed_at: null } }), "u1", "c1", false))
      .resolves.toEqual({ purchased: true, completed: false, new_lessons: 0 });
  });

  it("stays finished after lessons are added, and counts the new ones", async () => {
    // Finished on Dec 20 with 3 lessons; the course now has 5.
    const d = db({ total: 5, done: ["l1", "l2", "l3"], finishedAt: new Date("2026-12-20") });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: true, new_lessons: 2 });
  });

  it("the update notice clears once the new lessons are done", async () => {
    const d = db({ total: 5, done: ["l1", "l2", "l3", "l4", "l5"], finishedAt: new Date("2026-12-20") });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: true, new_lessons: 0 });
  });

  it("records a completion only when every outline lesson is done", async () => {
    const notYet = db({ total: 3, done: ["l1", "l2"] });
    await expect(recordCourseCompletionIfDone(notYet, "u1", "c1")).resolves.toBe(false);
    expect(notYet.courseCompletion.upsert).not.toHaveBeenCalled();

    const done = db({ total: 3, done: ["l1", "l2", "l3"] });
    await expect(recordCourseCompletionIfDone(done, "u1", "c1")).resolves.toBe(true);
    // Never moves an existing completion date.
    expect(done.courseCompletion.upsert).toHaveBeenCalledWith({
      where: { user_id_course_id: { user_id: "u1", course_id: "c1" } },
      create: { user_id: "u1", course_id: "c1" },
      update: {},
    });
  });

  it("course lists keep the first completion date and count new lessons", () => {
    const finished = new Date("2026-12-20");
    expect(courseCompletionInfo({ outline_total: 9, outline_done: 7, course_completed_at: finished }, null))
      .toEqual({ completed_at: finished, new_lessons_since_completion: 2 });
    expect(courseCompletionInfo({ outline_total: 9, outline_done: 7, course_completed_at: null }, null))
      .toEqual({ completed_at: null, new_lessons_since_completion: 0 });
  });

  it("only counts lessons the player lists", () => {
    expect(outlineLessonWhere("c1")).toEqual({
      is_published: true, visible_in_structure: true, module: { course_id: "c1", is_published: true },
    });
  });

  it("a course with no lessons is never done by lessons alone", () => {
    expect(isCourseDone({ total: 0, done: 0 }, false)).toBe(false);
    expect(isCourseDone({ total: 0, done: 0 }, true)).toBe(true);
  });
});
