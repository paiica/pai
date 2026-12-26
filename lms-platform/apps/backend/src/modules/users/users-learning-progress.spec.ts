import { UsersService } from "./users.service";

// Admin student profile, "Courses & Learning": module-by-module progress for
// each certification enrollment and each course the student can study.
// Nothing here touches a database.
describe("UsersService — admin learning progress", () => {
  const d = (s: string) => new Date(s);

  function build(opts: {
    enrollments?: any[]; courseEnrollments?: any[]; bundled?: any[]; modules?: any[]; progress?: any[];
  }) {
    const prisma: any = {
      enrollment: { findMany: jest.fn().mockResolvedValue(opts.enrollments ?? []) },
      courseEnrollment: { findMany: jest.fn().mockResolvedValue(opts.courseEnrollments ?? []) },
      courseCertRecommendation: { findMany: jest.fn().mockResolvedValue(opts.bundled ?? []) },
      module: { findMany: jest.fn().mockResolvedValue(opts.modules ?? []) },
      lessonProgress: { findMany: jest.fn().mockResolvedValue(opts.progress ?? []) },
    };
    const service = new UsersService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    return { service, prisma };
  }

  it("returns empty maps and skips the module query for a student with no enrollments", async () => {
    const { service, prisma } = build({});
    await expect(service.adminGetStudentLearningProgress("u1")).resolves.toEqual({ certifications: {}, courses: {} });
    expect(prisma.module.findMany).not.toHaveBeenCalled();
  });

  it("counts lessons per module, marks completed and opened lessons, and keeps the latest activity", async () => {
    const { service, prisma } = build({
      enrollments: [{ id: "e1", certification_id: "cert1", status: "active" }],
      bundled: [{ course_id: "c-free" }],
      courseEnrollments: [{ course_id: "c-paid" }],
      modules: [
        { id: "m1", title: "Intro", certification_id: "cert1", course_id: null, lessons: [
          { id: "l1", title: "One", type: "reading" }, { id: "l2", title: "Two", type: "video" },
        ] },
        { id: "m2", title: "Basics", certification_id: null, course_id: "c-free", lessons: [
          { id: "l3", title: "Three", type: "html" },
        ] },
        { id: "m3", title: "Paid", certification_id: null, course_id: "c-paid", lessons: [] },
      ],
      progress: [
        { lesson_id: "l1", completed: true, completed_at: d("2026-12-20T10:00:00Z"), updated_at: d("2026-12-20T10:00:00Z") },
        { lesson_id: "l2", completed: false, completed_at: null, updated_at: d("2026-12-22T09:00:00Z") },
        { lesson_id: "l3", completed: true, completed_at: d("2026-12-21T08:00:00Z"), updated_at: d("2026-12-21T08:00:00Z") },
      ],
    });

    const result = await service.adminGetStudentLearningProgress("u1");

    // Bundled free required courses are only looked up for active certifications.
    expect(prisma.courseCertRecommendation.findMany.mock.calls[0][0].where.certification_id).toEqual({ in: ["cert1"] });
    // Progress is read by user and lesson, whichever player recorded it.
    expect(prisma.lessonProgress.findMany.mock.calls[0][0].where).toEqual({ user_id: "u1", lesson_id: { in: ["l1", "l2", "l3"] } });

    const cert = result.certifications.e1;
    expect(cert.completed_lessons).toBe(1);
    expect(cert.total_lessons).toBe(2);
    expect(cert.last_activity_at).toEqual(d("2026-12-22T09:00:00Z"));
    expect(cert.modules[0]).toMatchObject({ id: "m1", completed_count: 1, total_count: 2 });
    expect(cert.modules[0].lessons[0]).toMatchObject({ id: "l1", completed: true, opened: true });
    expect(cert.modules[0].lessons[1]).toMatchObject({ id: "l2", completed: false, completed_at: null, opened: true });

    expect(result.courses["c-free"]).toMatchObject({ completed_lessons: 1, total_lessons: 1 });
    expect(result.courses["c-paid"]).toMatchObject({ completed_lessons: 0, total_lessons: 0, last_activity_at: null });
  });

  it("does not look up bundled courses when no certification is active", async () => {
    const { service, prisma } = build({
      enrollments: [{ id: "e1", certification_id: "cert1", status: "expired" }],
      modules: [{ id: "m1", title: "Intro", certification_id: "cert1", course_id: null, lessons: [{ id: "l1", title: "One", type: "reading" }] }],
    });
    const result = await service.adminGetStudentLearningProgress("u1");
    expect(prisma.courseCertRecommendation.findMany).not.toHaveBeenCalled();
    expect(result.certifications.e1).toMatchObject({ completed_lessons: 0, total_lessons: 1, last_activity_at: null });
    expect(result.certifications.e1.modules[0].lessons[0]).toMatchObject({ completed: false, opened: false });
  });
});
