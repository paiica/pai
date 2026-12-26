import { PrepCoursesService } from "./prep-courses.service";

// Course progress is the share of a course's published lessons the student
// has completed. LessonProgress is one row per student and lesson, so a
// lesson completed in the certification player (a course bundled into a
// certification) keeps that enrollment's id on its row; it must still count
// toward the course enrollment. Nothing here touches a database.
describe("PrepCoursesService — course progress", () => {
  function build(opts: { completed: number; lessonIds?: string[]; completedAt?: Date | null }) {
    const lessonIds = opts.lessonIds ?? ["l1", "l2", "l3", "l4"];
    const prisma: any = {
      courseEnrollment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "ce-1",
          user_id: "user-1",
          course_id: "course-1",
          completed_at: opts.completedAt ?? null,
          course: { modules: [{ lessons: lessonIds.slice(0, 2).map((id) => ({ id })) }, { lessons: lessonIds.slice(2).map((id) => ({ id })) }] },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      lessonProgress: {
        count: jest.fn().mockResolvedValue(opts.completed),
        findUnique: jest.fn(),
        upsert: jest.fn().mockResolvedValue({ id: "lp-1", completed: true }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      lesson: {
        findUnique: jest.fn().mockResolvedValue({ module: { course_id: "course-1" } }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $queryRawUnsafe: jest.fn(),
    };
    prisma.courseEnrollment.findFirst = jest.fn().mockResolvedValue({ id: "ce-1", user_id: "user-1", course_id: "course-1" });
    const programs: any = { onCourseCompleted: jest.fn().mockResolvedValue(undefined) };
    const service = new PrepCoursesService(
      prisma, {} as any, {} as any, {} as any, {} as any, {} as any, programs, {} as any, {} as any, {} as any, {} as any,
    );
    return { service, prisma, programs };
  }

  it("counts completed lessons by student and lesson, not by course enrollment id", async () => {
    const { service, prisma } = build({ completed: 1 });
    await service.completeCourseLesson("ce-1", "l1", "user-1", {} as any);

    expect(prisma.lessonProgress.count).toHaveBeenCalledWith({
      where: { user_id: "user-1", lesson_id: { in: ["l1", "l2", "l3", "l4"] }, completed: true },
    });
    expect(prisma.courseEnrollment.update).toHaveBeenCalledWith({
      where: { id: "ce-1" },
      data: { progress_percentage: 25 },
    });
  });

  it("marks the course complete and tells Programs when the last lesson is done", async () => {
    const { service, prisma, programs } = build({ completed: 4 });
    await service.completeCourseLesson("ce-1", "l4", "user-1", {} as any);

    const data = prisma.courseEnrollment.update.mock.calls[0][0].data;
    expect(data.progress_percentage).toBe(100);
    expect(data.completed_at).toBeInstanceOf(Date);
    expect(programs.onCourseCompleted).toHaveBeenCalledWith("user-1", "course-1");
  });

  it("stays at 0% for a course with no published lessons", async () => {
    const { service, prisma } = build({ completed: 0, lessonIds: [] });
    await service.completeCourseLesson("ce-1", "l1", "user-1", {} as any);

    expect(prisma.lessonProgress.count).not.toHaveBeenCalled();
    expect(prisma.courseEnrollment.update).toHaveBeenCalledWith({ where: { id: "ce-1" }, data: { progress_percentage: 0 } });
  });
});
