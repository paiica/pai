import { ConflictException } from "@nestjs/common";
import { PrepCoursesService } from "./prep-courses.service";

// Deleting a course cascades to every student's progress and submissions in
// it — including students who have it free through a certification and so
// have no CourseEnrollment. The delete is refused, with what would be lost,
// unless the admin explicitly forces it.
describe("Deleting a course that is in use", () => {
  function build({ enrollments = 0, progressUsers = [] as string[], requiredBy = [] as string[] } = {}) {
    const prisma: any = {
      courseEnrollment: { count: jest.fn().mockResolvedValue(enrollments) },
      lessonProgress: { findMany: jest.fn().mockResolvedValue(progressUsers.map((user_id) => ({ user_id }))) },
      courseCertRecommendation: {
        findMany: jest.fn().mockResolvedValue(requiredBy.map((acronym) => ({ certification: { acronym } }))),
      },
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
    };
    const uploads: any = { cleanupLessonStorage: jest.fn() };
    const service = new PrepCoursesService(
      prisma, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
    );
    (service as any).uploads = uploads;
    return { service, prisma };
  }

  const deletes = (prisma: any) =>
    prisma.$executeRawUnsafe.mock.calls.filter(([sql]: [string]) => sql.startsWith("DELETE"));

  it("deletes a course nobody has", async () => {
    const { service, prisma } = build();
    await expect(service.adminDelete("course-1")).resolves.toEqual({ message: "Course deleted" });
    expect(deletes(prisma)).toHaveLength(2);
  });

  it("refuses when students are enrolled, have progress, or a certification requires it", async () => {
    const { service, prisma } = build({ enrollments: 2, progressUsers: ["u1", "u2", "u3"], requiredBy: ["CAIP"] });
    const err = await service.adminDelete("course-1").catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toContain("2 enrolled students");
    expect(err.message).toContain("3 students have progress in it");
    expect(err.message).toContain("required by CAIP");
    expect(err.getResponse().errors.delete_impact).toEqual({ enrollments: 2, students_with_progress: 3, required_by: ["CAIP"] });
    expect(deletes(prisma)).toHaveLength(0);
  });

  it("counts students who only have the course through a certification", async () => {
    const { service } = build({ progressUsers: ["bundled-student"] });
    await expect(service.adminDelete("course-1")).rejects.toThrow("1 student has progress in it");
  });

  it("deletes anyway when forced", async () => {
    const { service, prisma } = build({ enrollments: 1, progressUsers: ["u1"] });
    await expect(service.adminDelete("course-1", { force: true })).resolves.toEqual({ message: "Course deleted" });
    expect(deletes(prisma)).toHaveLength(2);
  });
});
