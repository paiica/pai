import { Injectable, NotFoundException, BadRequestException, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SiteSettingsService } from "../site-settings/site-settings.service";

const TOLERANCE = 0.01; // floating-point slack when checking a split sums to 100

type Split = { professor_percentage: number; paii_percentage: number };

@Injectable()
export class RevenueService {
  private readonly logger = new Logger(RevenueService.name);

  constructor(
    private prisma: PrismaService,
    private settings: SiteSettingsService,
  ) {}

  private assertSumsTo100(split: Split) {
    const total = split.professor_percentage + split.paii_percentage;
    if (Math.abs(total - 100) > TOLERANCE) {
      throw new BadRequestException(`Professor + PAII percentages must add up to 100 (got ${total}).`);
    }
  }

  // Resolution order: course-specific override > professor-specific override
  // (admin-set default for everything that professor sells) > global default
  // (SiteSettings, same pattern as Stripe keys) > 100% to PAII if nothing is
  // configured at all — the safest default, since it never silently starts
  // paying out money nobody set up a rule for.
  async resolveSplit(courseId: string, professorUserId: string | null): Promise<Split> {
    const courseRule = await this.prisma.revenueShareRule.findUnique({ where: { course_id: courseId } });
    if (courseRule) return this.toSplit(courseRule);

    if (professorUserId) {
      const professorRule = await this.prisma.revenueShareRule.findUnique({ where: { professor_user_id: professorUserId } });
      if (professorRule) return this.toSplit(professorRule);
    }

    const all = await this.settings.getAll();
    const professor_percentage = Number(all["revenue_share_default_professor_pct"] ?? 0);
    const paii_percentage = Number(all["revenue_share_default_paii_pct"] ?? 100);
    return { professor_percentage, paii_percentage };
  }

  private toSplit(rule: { professor_percentage: any; paii_percentage: any }): Split {
    return {
      professor_percentage: Number(rule.professor_percentage),
      paii_percentage: Number(rule.paii_percentage),
    };
  }

  // Called from the course-purchase webhook — a no-op for courses with no
  // creator at all (PAII-authored courses), so this never touches those.
  // RevenueTransaction has no currency column — every amount in it (and
  // every $ shown for it in the admin Revenue page) is assumed USD. Since
  // checkout can now happen in any active currency, saleAmount arriving
  // here must be converted to its USD equivalent FIRST, or a CAD/EUR sale
  // would silently record (and split) the wrong number.
  async recordSaleIfApplicable(courseId: string, saleAmount: number, paymentIntentId?: string, currencyCode?: string) {
    if (saleAmount <= 0) return;
    const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { created_by: true } });
    if (!course?.created_by) return;

    let usdSaleAmount = saleAmount;
    if (currencyCode && currencyCode.toUpperCase() !== "USD") {
      const currency = await this.prisma.currency.findUnique({ where: { code: currencyCode.toUpperCase() } });
      const rate = currency ? Number(currency.fx_rate) : 1;
      if (rate > 0) usdSaleAmount = saleAmount / rate;
    }

    const split = await this.resolveSplit(courseId, course.created_by);
    const professorAmount = Math.round(usdSaleAmount * split.professor_percentage) / 100;
    const paiiAmount = Math.round((usdSaleAmount * 100 - professorAmount * 100)) / 100; // remainder to PAII, avoids rounding leaks

    await this.prisma.revenueTransaction.create({
      data: {
        course_id: courseId,
        professor_user_id: course.created_by,
        stripe_payment_intent_id: paymentIntentId,
        sale_amount: usdSaleAmount,
        professor_amount: professorAmount,
        paii_amount: paiiAmount,
        professor_percentage: split.professor_percentage,
        paii_percentage: split.paii_percentage,
      },
    });
    this.logger.log(`Revenue split recorded for course ${courseId}: professor=${professorAmount} paii=${paiiAmount}`);
  }

  // ── PAII staff (admin app) ─────────────────────────────────────────────────

  async adminGetDefaultSplit(): Promise<Split> {
    const all = await this.settings.getAll();
    return {
      professor_percentage: Number(all["revenue_share_default_professor_pct"] ?? 0),
      paii_percentage: Number(all["revenue_share_default_paii_pct"] ?? 100),
    };
  }

  async adminSetDefaultSplit(split: Split) {
    this.assertSumsTo100(split);
    await this.settings.upsertMany({
      revenue_share_default_professor_pct: split.professor_percentage,
      revenue_share_default_paii_pct: split.paii_percentage,
    });
    return this.adminGetDefaultSplit();
  }

  async adminListRules() {
    return this.prisma.revenueShareRule.findMany({
      include: {
        professor: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
        course: { select: { title: true } },
      },
      orderBy: { created_at: "desc" },
    });
  }

  // One row per professor — their own default split, applied to every
  // course they sell that doesn't have its own course-specific override.
  async adminSetProfessorRule(professorUserId: string, split: Split) {
    this.assertSumsTo100(split);
    await this.prisma.user.findUniqueOrThrow({ where: { id: professorUserId } }).catch(() => { throw new NotFoundException("Professor not found"); });
    return this.prisma.revenueShareRule.upsert({
      where: { professor_user_id: professorUserId },
      create: { professor_user_id: professorUserId, ...split },
      update: split,
    });
  }

  async adminSetCourseRule(courseId: string, split: Split) {
    this.assertSumsTo100(split);
    await this.prisma.course.findUniqueOrThrow({ where: { id: courseId } }).catch(() => { throw new NotFoundException("Course not found"); });
    return this.prisma.revenueShareRule.upsert({
      where: { course_id: courseId },
      create: { course_id: courseId, ...split },
      update: split,
    });
  }

  async adminDeleteRule(id: string) {
    await this.prisma.revenueShareRule.delete({ where: { id } }).catch(() => { throw new NotFoundException("Rule not found"); });
    return { deleted: true };
  }

  async adminListTransactions(query: { professorUserId?: string; status?: string }) {
    return this.prisma.revenueTransaction.findMany({
      where: {
        professor_user_id: query.professorUserId,
        ...(query.status ? { professor_status: query.status as any } : {}),
      },
      include: {
        course: { select: { title: true } },
        professor: { select: { email: true, profile: { select: { first_name: true, last_name: true } } } },
      },
      orderBy: { created_at: "desc" },
      take: 200,
    });
  }

  async adminMarkPaid(transactionId: string) {
    const transaction = await this.prisma.revenueTransaction.findUnique({ where: { id: transactionId } });
    if (!transaction) throw new NotFoundException("Transaction not found");
    return this.prisma.revenueTransaction.update({
      where: { id: transactionId },
      data: { professor_status: "paid" },
    });
  }

  // ── Professor (professors app) ──────────────────────────────────────────────

  async getProfessorEarnings(professorUserId: string) {
    // Totals come from an unbounded aggregate — the transaction list itself
    // is still capped at 100 (a reasonable recent-activity view), but a
    // professor with more sales than that was previously seeing an
    // understated "Total earned" computed from only the page they could see.
    const [transactions, earnedAgg, paidAgg] = await Promise.all([
      this.prisma.revenueTransaction.findMany({
        where: { professor_user_id: professorUserId },
        include: { course: { select: { title: true } } },
        orderBy: { created_at: "desc" },
        take: 100,
      }),
      this.prisma.revenueTransaction.aggregate({
        where: { professor_user_id: professorUserId },
        _sum: { professor_amount: true },
      }),
      this.prisma.revenueTransaction.aggregate({
        where: { professor_user_id: professorUserId, professor_status: "paid" },
        _sum: { professor_amount: true },
      }),
    ]);
    const totalEarned = Number(earnedAgg._sum.professor_amount ?? 0);
    const totalPaid = Number(paidAgg._sum.professor_amount ?? 0);
    return { transactions, totalEarned, totalPending: totalEarned - totalPaid, totalPaid };
  }
}
