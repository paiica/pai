import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class PromoCodesService {
  constructor(private prisma: PrismaService) {}

  async validate(
    code: string,
    subtotal: number,
    context?: { courseId?: string; certificationId?: string; membershipPlanId?: string; userId?: string },
  ): Promise<{ valid: boolean; discount_amount: number; message: string; promo_id?: string }> {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.promo_codes WHERE code = $1`,
      code.toUpperCase()
    );
    const promo = rows[0];
    if (!promo) return this.validateAffiliateCode(code, subtotal);
    if (!promo.is_active) return { valid: false, discount_amount: 0, message: "Promo code is no longer active" };
    if (promo.expires_at && new Date(promo.expires_at) < new Date()) return { valid: false, discount_amount: 0, message: "Promo code has expired" };
    if (promo.max_uses !== null && promo.used_count >= promo.max_uses) return { valid: false, discount_amount: 0, message: "Promo code usage limit reached" };

    // Per-user redemption limit
    if (context?.userId && promo.max_uses_per_user !== null && promo.max_uses_per_user !== undefined) {
      const usedRows = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT COUNT(*)::int AS count FROM lms.promo_redemptions WHERE promo_id = $1 AND user_id = $2`,
        promo.id, context.userId,
      );
      const userUsed = usedRows[0]?.count ?? 0;
      if (userUsed >= promo.max_uses_per_user) {
        return { valid: false, discount_amount: 0, message: "You have already used this promo code" };
      }
    }

    // Enforce item restriction if the code is scoped to specific courses/
    // certs/membership plans. A code can be scoped to any combination of the
    // three, or none (unrestricted). When more than one dimension is set, the
    // order needs to match ANY listed item across ANY of them — not all at
    // once (same OR semantics as the course/cert pair already had).
    const restrictedCourseIds: string[] = promo.course_ids ?? [];
    const restrictedCertIds: string[] = promo.certification_ids ?? [];
    const restrictedPlanIds: string[] = promo.membership_plan_ids ?? [];
    if (restrictedCourseIds.length > 0 || restrictedCertIds.length > 0 || restrictedPlanIds.length > 0) {
      const matchesCourse = restrictedCourseIds.length > 0 && !!context?.courseId && restrictedCourseIds.includes(context.courseId);
      const matchesCert = restrictedCertIds.length > 0 && !!context?.certificationId && restrictedCertIds.includes(context.certificationId);
      const matchesPlan = restrictedPlanIds.length > 0 && !!context?.membershipPlanId && restrictedPlanIds.includes(context.membershipPlanId);
      if (!matchesCourse && !matchesCert && !matchesPlan) {
        return { valid: false, discount_amount: 0, message: "This promo code is not valid for this item" };
      }
    }

    const val = Number(promo.discount_value);
    const discount_amount = promo.discount_type === "percentage"
      ? Math.round(subtotal * (val / 100) * 100) / 100
      : Math.min(val, subtotal);

    return { valid: true, discount_amount, message: `${promo.discount_type === "percentage" ? val + "% off" : "$" + val + " off"} applied`, promo_id: promo.id };
  }

  // Falls back to an affiliate rep's own promo code (lms.affiliate_promo_codes)
  // when no match exists in the general table — these aren't product-scoped,
  // only min-order-value scoped, and only redeemable while the issuing
  // affiliate is still approved (a suspended rep's codes stop working).
  private async validateAffiliateCode(
    code: string,
    subtotal: number,
  ): Promise<{ valid: boolean; discount_amount: number; message: string; promo_id?: string }> {
    const promo = await this.prisma.affiliatePromoCode.findUnique({
      where: { code: code.toUpperCase() },
      include: { affiliate: { select: { status: true } } },
    });
    if (!promo) return { valid: false, discount_amount: 0, message: "Invalid promo code" };
    if (!promo.is_active) return { valid: false, discount_amount: 0, message: "Promo code is no longer active" };
    if (promo.affiliate.status !== "approved") return { valid: false, discount_amount: 0, message: "Promo code is no longer active" };
    if (promo.expires_at && promo.expires_at < new Date()) return { valid: false, discount_amount: 0, message: "Promo code has expired" };
    if (promo.max_uses !== null && promo.uses_count >= promo.max_uses) return { valid: false, discount_amount: 0, message: "Promo code usage limit reached" };
    if (promo.min_order_value != null && subtotal < Number(promo.min_order_value)) {
      return { valid: false, discount_amount: 0, message: `This promo code requires a minimum order of $${Number(promo.min_order_value)}` };
    }

    const val = Number(promo.discount_value);
    const discount_amount = promo.discount_type === "percentage"
      ? Math.round(subtotal * (val / 100) * 100) / 100
      : Math.min(val, subtotal);

    return { valid: true, discount_amount, message: `${promo.discount_type === "percentage" ? val + "% off" : "$" + val + " off"} applied`, promo_id: promo.id };
  }

  // How many more times this code can be redeemed right now, by this user —
  // the smaller of its overall cap and its per-user cap (Infinity when
  // neither is set, 0 when the code doesn't exist). Used by the cart
  // checkout, where one order can discount several items at once: each
  // discounted item counts as one use (exactly as it did when every cart
  // item was its own separate checkout), so a "once per student" code must
  // only ever discount one item of the order, not all of them.
  async remainingUses(code: string, userId?: string): Promise<number> {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.promo_codes WHERE code = $1`,
      code.toUpperCase()
    );
    const promo = rows[0];
    if (!promo) {
      const affiliate = await this.prisma.affiliatePromoCode.findUnique({ where: { code: code.toUpperCase() } });
      if (!affiliate) return 0;
      return affiliate.max_uses !== null ? Math.max(0, affiliate.max_uses - affiliate.uses_count) : Infinity;
    }
    let left = promo.max_uses !== null ? Math.max(0, promo.max_uses - promo.used_count) : Infinity;
    if (userId && promo.max_uses_per_user !== null && promo.max_uses_per_user !== undefined) {
      const usedRows = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT COUNT(*)::int AS count FROM lms.promo_redemptions WHERE promo_id = $1 AND user_id = $2`,
        promo.id, userId,
      );
      left = Math.min(left, Math.max(0, promo.max_uses_per_user - (usedRows[0]?.count ?? 0)));
    }
    return left;
  }

  // The WHERE clause's cap check and the increment happen as a single
  // atomic UPDATE statement — Postgres row-locks the target row for the
  // duration of the statement, so two concurrent redemptions of a
  // max_uses-limited code can never both see "under the cap" and both
  // succeed (the second one's WHERE re-evaluates against the first one's
  // already-committed used_count). Without this, validate() + a separate
  // increment left a TOCTOU window wide enough for a shared single-use
  // code to be redeemed by many concurrent requests at once.
  async incrementUsed(promoId: string, userId?: string) {
    const result = await this.prisma.$executeRawUnsafe(
      `UPDATE lms.promo_codes SET used_count = used_count + 1, updated_at = now()
       WHERE id = $1 AND (max_uses IS NULL OR used_count < max_uses)`,
      promoId
    );
    if (result === 0) {
      const exists = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT id FROM lms.promo_codes WHERE id = $1`, promoId,
      );
      if (exists.length > 0) {
        throw new BadRequestException("Promo code usage limit reached");
      }
      // Not a general promo code — must be an affiliate code instead.
      await this.prisma.affiliatePromoCode.updateMany({
        where: { id: promoId },
        data: { uses_count: { increment: 1 } },
      });
      return;
    }
    if (userId) {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO lms.promo_redemptions (id, promo_id, user_id) VALUES (gen_random_uuid(), $1, $2)`,
        promoId, userId,
      );
    }
  }

  async adminList() {
    // No join for course/cert titles here — course_ids/certification_ids are
    // arrays now, so resolving titles per-row would need an array-aware join.
    // The admin frontend already fetches the full courses/certifications
    // lists for the picker UI, so it resolves titles client-side by ID.
    return this.prisma.$queryRawUnsafe<any[]>(`
      SELECT * FROM lms.promo_codes ORDER BY created_at DESC
    `);
  }

  async adminCreate(dto: {
    code: string; description?: string; discount_type: string; discount_value: number;
    max_uses?: number; expires_at?: string; is_active?: boolean;
    course_ids?: string[]; certification_ids?: string[]; membership_plan_ids?: string[];
  }) {
    const { code, description, discount_type, discount_value, max_uses, expires_at, is_active = true, course_ids, certification_ids, membership_plan_ids } = dto;
    if (!["percentage", "fixed"].includes(discount_type)) throw new BadRequestException("discount_type must be percentage or fixed");
    this.assertValidDiscountValue(discount_type, discount_value);
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `INSERT INTO lms.promo_codes (id, code, description, discount_type, discount_value, max_uses, expires_at, is_active, used_count, course_ids, certification_ids, membership_plan_ids, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4::numeric, $5, $6, $7, 0, $8::text[], $9::text[], $10::text[], now(), now()) RETURNING *`,
      code.toUpperCase(), description ?? null, discount_type, discount_value, max_uses ?? null,
      expires_at ? new Date(expires_at) : null, is_active,
      course_ids ?? [], certification_ids ?? [], membership_plan_ids ?? []
    );
    return rows[0];
  }

  async adminUpdate(id: string, dto: Partial<{
    description: string; discount_type: string; discount_value: number;
    max_uses: number; expires_at: string; is_active: boolean;
    course_ids: string[]; certification_ids: string[]; membership_plan_ids: string[];
  }>) {
    const { description, discount_type, discount_value, max_uses, expires_at, is_active, course_ids, certification_ids, membership_plan_ids } = dto;
    if (discount_type !== undefined || discount_value !== undefined) {
      if (discount_type !== undefined && !["percentage", "fixed"].includes(discount_type)) {
        throw new BadRequestException("discount_type must be percentage or fixed");
      }
      if (discount_value !== undefined) {
        let effectiveType: string = discount_type ?? "";
        if (!effectiveType) {
          const [current] = await this.prisma.$queryRawUnsafe<any[]>(
            `SELECT discount_type FROM lms.promo_codes WHERE id = $1`, id,
          );
          effectiveType = current?.discount_type ?? "fixed";
        }
        this.assertValidDiscountValue(effectiveType, discount_value);
      }
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE lms.promo_codes SET
        description = COALESCE($1, description),
        discount_type = COALESCE($2, discount_type),
        discount_value = COALESCE($3::numeric, discount_value),
        max_uses = COALESCE($4, max_uses),
        expires_at = COALESCE($5, expires_at),
        is_active = COALESCE($6, is_active),
        course_ids = $7::text[],
        certification_ids = $8::text[],
        membership_plan_ids = $9::text[],
        updated_at = now()
       WHERE id = $10`,
      description ?? null, discount_type ?? null, discount_value ?? null, max_uses ?? null,
      expires_at ? new Date(expires_at) : null, is_active ?? null,
      course_ids ?? [], certification_ids ?? [], membership_plan_ids ?? [], id
    );
    const rows = await this.prisma.$queryRawUnsafe<any[]>(`SELECT * FROM lms.promo_codes WHERE id = $1`, id);
    return rows[0];
  }

  async adminDelete(id: string) {
    await this.prisma.$executeRawUnsafe(`DELETE FROM lms.promo_codes WHERE id = $1`, id);
    return { deleted: true };
  }

  private assertValidDiscountValue(discountType: string, discountValue: number) {
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      throw new BadRequestException("discount_value must be a positive number");
    }
    if (discountType === "percentage" && discountValue > 100) {
      throw new BadRequestException("A percentage discount cannot exceed 100");
    }
  }
}
