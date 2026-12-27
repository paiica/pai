import { certificationBlockReason, courseBlockReason } from "./purchase-eligibility";

describe("courseBlockReason", () => {
  function build(opts: { enrolled?: boolean; includedWith?: string }) {
    const prisma = { $queryRawUnsafe: jest.fn().mockResolvedValue(opts.enrolled ? [{ id: "ce-1" }] : []) } as any;
    const prepCourses = {
      getIncludingCertification: jest.fn().mockResolvedValue(
        opts.includedWith ? { id: "cert-1", acronym: opts.includedWith, title: opts.includedWith, enrollment_id: "enr-1" } : null,
      ),
    } as any;
    return { prisma, prepCourses };
  }

  it("allows a course the student doesn't have", async () => {
    const { prisma, prepCourses } = build({});
    await expect(courseBlockReason(prisma, prepCourses, "user-1", "course-1")).resolves.toBeNull();
  });

  it("refuses a course they already bought", async () => {
    const { prisma, prepCourses } = build({ enrolled: true });
    await expect(courseBlockReason(prisma, prepCourses, "user-1", "course-1")).resolves.toMatch(/already enrolled/);
  });

  it("refuses a course included with a certification enrollment, naming it", async () => {
    const { prisma, prepCourses } = build({ includedWith: "CAIM" });
    await expect(courseBlockReason(prisma, prepCourses, "user-1", "course-1")).resolves.toMatch(/included with your CAIM enrollment/);
  });
});

describe("certificationBlockReason", () => {
  function build(opts: { enrollment?: { id: string; status: string } | null; pendingApp?: boolean }) {
    return {
      enrollment: {
        findFirst: jest.fn().mockResolvedValue(opts.enrollment ?? null),
        findUnique: jest.fn().mockResolvedValue(
          opts.enrollment ? { id: opts.enrollment.id, enrolled_at: new Date("2026-06-01"), certification: { max_retakes_included: 1 } } : null,
        ),
      },
      examAttempt: { count: jest.fn().mockResolvedValue(0), findFirst: jest.fn().mockResolvedValue(null) },
      application: { findFirst: jest.fn().mockResolvedValue(opts.pendingApp ? { id: "app-1" } : null) },
    } as any;
  }

  it("allows a certification the student has never registered for", async () => {
    await expect(certificationBlockReason(build({}), "user-1", "cert-1")).resolves.toBeNull();
  });

  it("refuses while enrolled with attempts left", async () => {
    await expect(certificationBlockReason(build({ enrollment: { id: "enr-1", status: "active" } }), "user-1", "cert-1"))
      .resolves.toMatch(/already enrolled/);
  });

  it("refuses after the certificate is earned", async () => {
    await expect(certificationBlockReason(build({ enrollment: { id: "enr-1", status: "completed" } }), "user-1", "cert-1"))
      .resolves.toMatch(/already earned/);
  });

  it("allows registering again after the registration window lapsed", async () => {
    await expect(certificationBlockReason(build({ enrollment: { id: "enr-1", status: "registration_expired" } }), "user-1", "cert-1"))
      .resolves.toBeNull();
  });

  it("refuses while a previous payment is awaiting review", async () => {
    await expect(certificationBlockReason(build({ pendingApp: true }), "user-1", "cert-1")).resolves.toMatch(/awaiting admin review/);
  });
});
