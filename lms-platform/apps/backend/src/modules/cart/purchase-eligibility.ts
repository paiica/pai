import { PrismaService } from "../prisma/prisma.service";
import { PrepCoursesService } from "../prep-courses/prep-courses.service";
import { reRegistrationBlockReason } from "../exams/attempt-cycle";

// ─── Can this student buy this item? ──────────────────────────────────────
//
// One set of "already has it" rules, used everywhere an item can be bought:
//   • adding it to the cart            (CartService.addItem — refused)
//   • showing the cart                 (CartService.getCart — flagged, so an
//                                       item that became unavailable after it
//                                       was added is shown with its reason)
//   • pricing it at checkout           (PaymentsService.quoteCourse /
//                                       quoteCertification — the final guard)
// Each returns null when the item can be bought, or the reason it can't,
// worded for the student.
//
// Access checks that only matter at the moment of payment (private-course
// access, course prerequisites) stay in checkout: a student may add a course
// to their cart and finish its prerequisite before paying.

type Prisma = Pick<PrismaService, "$queryRawUnsafe" | "enrollment" | "application" | "examAttempt">;
type PrepCourses = Pick<PrepCoursesService, "getIncludingCertification">;

export async function courseBlockReason(
  prisma: Prisma,
  prepCourses: PrepCourses,
  userId: string,
  courseId: string,
): Promise<string | null> {
  const enrolled = await prisma.$queryRawUnsafe<any[]>(
    `SELECT id FROM lms.course_enrollments WHERE user_id = $1 AND course_id = $2`, userId, courseId,
  );
  if (enrolled.length) return "You are already enrolled in this course";

  const including = await prepCourses.getIncludingCertification(userId, courseId);
  if (including) return `This course is already included with your ${including.acronym} enrollment, so there's nothing to buy.`;

  return null;
}

export async function certificationBlockReason(
  prisma: Prisma,
  userId: string,
  certificationId: string,
): Promise<string | null> {
  // Re-registration rule (attempt-cycle.ts): blocked after passing or while
  // attempts remain; allowed once every attempt failed or the window lapsed.
  const enrollment = await prisma.enrollment.findFirst({ where: { user_id: userId, certification_id: certificationId } });
  if (enrollment) {
    const reason = await reRegistrationBlockReason(prisma as any, enrollment);
    if (reason) return reason;
  }

  // A payment already submitted and awaiting review — buying again would
  // charge the student twice for one application.
  const pendingApp = await prisma.application.findFirst({
    where: { user_id: userId, certification_id: certificationId, status: { in: ["payment_submitted", "pending_review"] } },
  });
  if (pendingApp) return "You already have a payment submitted for this certification — it's awaiting admin review.";

  return null;
}
