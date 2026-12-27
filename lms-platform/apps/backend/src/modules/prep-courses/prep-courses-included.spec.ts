import { BadRequestException } from "@nestjs/common";
import { PrepCoursesService } from "./prep-courses.service";
import { CartService } from "../cart/cart.service";

// A free required course of a certification is part of that certification
// enrollment (its lessons play in the certification player), so a student
// enrolled in the certification can't buy or free-enroll in it again.
describe("Courses a certification already includes", () => {
  function buildPrep(rows: any[]) {
    const prisma: any = { $queryRawUnsafe: jest.fn().mockResolvedValue(rows) };
    const service = new PrepCoursesService(
      prisma, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
    );
    return { service, prisma };
  }

  it("finds the active certification enrollment that includes the course", async () => {
    const { service, prisma } = buildPrep([{ id: "cert-caip", acronym: "CAIP", title: "Certified AI Professional", enrollment_id: "enr-1" }]);

    await expect(service.getIncludingCertification("user-1", "course-1"))
      .resolves.toEqual({ id: "cert-caip", acronym: "CAIP", title: "Certified AI Professional", enrollment_id: "enr-1" });
    const [sql, ...params] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain("ccr.is_required = true AND ccr.is_free = true");
    expect(sql).toContain("e.status = 'active'");
    expect(params).toEqual(["user-1", "course-1"]);
  });

  it("refuses with the certification's acronym when one includes the course", async () => {
    const { service } = buildPrep([{ id: "cert-caip", acronym: "CAIP", title: "Certified AI Professional", enrollment_id: "enr-1" }]);

    await expect(service.assertNotIncludedInCertification("user-1", "course-1"))
      .rejects.toThrow(new BadRequestException("This course is already included with your CAIP enrollment, so there's nothing to buy."));
  });

  it("lets the purchase through when no certification includes the course", async () => {
    const { service } = buildPrep([]);

    await expect(service.assertNotIncludedInCertification("user-1", "course-1")).resolves.toBeUndefined();
  });

  it("won't add an included course to the cart", async () => {
    const prisma: any = {
      course: { findUnique: jest.fn().mockResolvedValue({ id: "course-1" }) },
      cartItem: { upsert: jest.fn() },
      $queryRawUnsafe: jest.fn().mockResolvedValue([]), // not enrolled in the course directly
    };
    // The cart checks through cart/purchase-eligibility.ts, which reads getIncludingCertification.
    const prep: any = {
      getIncludingCertification: jest.fn().mockResolvedValue({ id: "cert-caip", acronym: "CAIP", title: "Certified AI Professional", enrollment_id: "enr-1" }),
    };
    const cart = new CartService(prisma, prep);

    await expect(cart.addItem("user-1", { type: "course", course_id: "course-1" }))
      .rejects.toThrow(new BadRequestException("This course is already included with your CAIP enrollment, so there's nothing to buy."));
    expect(prisma.cartItem.upsert).not.toHaveBeenCalled();
  });
});
