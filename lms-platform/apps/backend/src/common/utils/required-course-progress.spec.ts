import { isCourseDone, outlineLessonWhere, requiredCourseStatus } from "./required-course-progress";

// The one rule for "required course finished", shared by the student's
// tracker, the exam-booking gate and the certification progress bar.
// Nothing here touches a database.
describe("required course progress", () => {
  function db(opts: { total: number; done: string[]; standalone?: { completed_at: Date | null } | null }) {
    return {
      lesson: { count: jest.fn().mockResolvedValue(opts.total) },
      lessonProgress: { findMany: jest.fn().mockResolvedValue(opts.done.map((lesson_id) => ({ lesson_id }))) },
      courseEnrollment: { findFirst: jest.fn().mockResolvedValue(opts.standalone ? { id: "ce-1", ...opts.standalone } : null) },
    } as any;
  }

  it("is done when every outline lesson is completed, in either player", async () => {
    const d = db({ total: 3, done: ["l1", "l2", "l3"] });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: true });
    // Progress is read by student and lesson, not by one enrollment's id.
    expect(d.lessonProgress.findMany).toHaveBeenCalledWith({
      where: { user_id: "u1", completed: true, lesson: outlineLessonWhere("c1") },
      select: { lesson_id: true },
      distinct: ["lesson_id"],
    });
  });

  it("is not done while outline lessons remain", async () => {
    const d = db({ total: 3, done: ["l1"] });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: false });
  });

  it("counts a completed separate enrollment in the same course", async () => {
    const d = db({ total: 3, done: [], standalone: { completed_at: new Date() } });
    await expect(requiredCourseStatus(d, "u1", "c1", true)).resolves.toEqual({ purchased: true, completed: true });
  });

  it("a paid course is only purchased with its own enrollment", async () => {
    await expect(requiredCourseStatus(db({ total: 2, done: [] }), "u1", "c1", false))
      .resolves.toEqual({ purchased: false, completed: false });
    await expect(requiredCourseStatus(db({ total: 2, done: [], standalone: { completed_at: null } }), "u1", "c1", false))
      .resolves.toEqual({ purchased: true, completed: false });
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
