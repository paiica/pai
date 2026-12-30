import { Injectable, Logger, NotFoundException, BadRequestException, ForbiddenException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ConfigService } from "@nestjs/config";
import { createHash } from "crypto";
import Stripe from "stripe";
import { PaymentType, PaymentStatus, Payment, Role } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { PromoCodesService } from "../promo-codes/promo-codes.service";
import { MailService } from "../mail/mail.service";
import { SiteSettingsService } from "../site-settings/site-settings.service";
import { CertificatesService } from "../certificates/certificates.service";
import { PrepCoursesService } from "../prep-courses/prep-courses.service";
import { RevenueService } from "../revenue/revenue.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { InstitutionsService } from "../institutions/institutions.service";
import { NotificationsService } from "../notifications/notifications.service";
import { EventCheckoutDto } from "./dto/checkout.dto";
import { CurrencyService } from "../currency/currency.service";
import { countCycleAttempts } from "../exams/attempt-cycle";
import { certificationBlockReason, courseBlockReason } from "../cart/purchase-eligibility";
import { MembershipsService } from "../membership/memberships.service";

// Clears the previous review outcome when an existing application row is
// re-used for a new registration, so it reads as a fresh submission.
const APPLICATION_REVIEW_RESET = {
  reviewed_by: null,
  reviewed_at: null,
  rejection_reason: null,
  documents_requested: false,
  documents_request_message: null,
  documents_requested_at: null,
  cv_requested_at: null,
  cv_request_message: null,
} as const;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly envStripe: Stripe | null;
  private readonly envWebhookSecret: string;
  private readonly envPublishableKey: string;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private promoCodes: PromoCodesService,
    private mail: MailService,
    private settings: SiteSettingsService,
    private certificatesService: CertificatesService,
    private prepCourses: PrepCoursesService,
    private revenue: RevenueService,
    private auditLog: AuditLogService,
    private institutions: InstitutionsService,
    private notifications: NotificationsService,
    private currencyService: CurrencyService,
    private memberships: MembershipsService,
  ) {
    const stripeKey = config.get<string>("stripe.secretKey");
    this.envStripe = stripeKey && stripeKey.length > 10
      ? new Stripe(stripeKey, { apiVersion: "2025-02-24.acacia" })
      : null;
    this.envWebhookSecret = config.get<string>("stripe.webhookSecret") ?? "";
    this.envPublishableKey = config.get<string>("stripe.publishableKey") ?? "";
    if (!this.envStripe) {
      this.logger.warn("STRIPE_SECRET_KEY not set or invalid — falling back to Settings → APIs at request time");
    }
  }

  // Resolve Stripe client, webhook secret, and publishable key — Settings →
  // APIs takes priority (it's the live, admin-editable source of truth and
  // takes effect immediately without a restart), falling back to the env var
  // only if nothing has been configured there yet. Unlike MailService's
  // env-first pattern, env can't win by default here: a placeholder
  // .env value (e.g. "sk_test_xxxxxxxxxxxx") still passes a basic
  // presence check, so it would otherwise permanently shadow a real key
  // saved via the admin UI.
  private async resolveStripe(): Promise<{ stripe: Stripe; webhookSecret: string; publishableKey: string } | null> {
    const all = await this.settings.getAll();
    const settingsKey = all["stripe_secret_key"];
    if (settingsKey) {
      return {
        stripe: new Stripe(settingsKey, { apiVersion: "2025-02-24.acacia" }),
        webhookSecret: all["stripe_webhook_secret"] || this.envWebhookSecret,
        publishableKey: all["stripe_publishable_key"] || this.envPublishableKey,
      };
    }
    if (this.envStripe) return { stripe: this.envStripe, webhookSecret: this.envWebhookSecret, publishableKey: this.envPublishableKey };
    return null;
  }

  private stripeError(err: any): never {
    const msg = err?.raw?.message || err?.message || "Payment processing failed. Please try again.";
    this.logger.error(`Stripe error: ${msg}`);
    throw new BadRequestException(msg);
  }

  // Every checkout session in this file uses inline `price_data` with no
  // persistent Stripe Product to attach a tax_code to — Stripe's newer
  // "Managed Payments" (enabled by default on new accounts) requires one on
  // every line item's product, so opt out account-wide here rather than
  // creating/tagging a real Product for each dynamically-priced item. The
  // installed stripe SDK's types predate this param, hence the cast — once
  // it ships real types, this whole wrapper can go away and callers can go
  // back to calling `stripe.checkout.sessions.create` directly.
  //
  // automatic_tax / tax_behavior are admin-editable (Settings → APIs →
  // Payments) rather than hard-coded, resolved fresh on every call so a
  // change takes effect immediately with no restart — same live-settings
  // convention as resolveStripe() above. tax_behavior is forced onto every
  // line item centrally here (overriding whatever a caller's price_data
  // set) so callers never need to know about it individually; Stripe
  // requires it to be "exclusive" or "inclusive" — never left
  // unspecified — on a dynamically-priced, non-Price-object line item once
  // automatic_tax is on, or checkout session creation throws outright.
  private async startCheckout(stripe: Stripe, params: Stripe.Checkout.SessionCreateParams) {
    const all = await this.settings.getAll();
    const automaticTaxEnabled = all["tax_automatic_enabled"] !== "false";
    const taxBehavior = (all["tax_behavior"] === "inclusive" ? "inclusive" : "exclusive") as "exclusive" | "inclusive";

    const lineItems = params.line_items?.map((item: any) =>
      item?.price_data ? { ...item, price_data: { ...item.price_data, tax_behavior: taxBehavior } } : item,
    );

    return stripe.checkout.sessions.create({
      ...params,
      ...(lineItems ? { line_items: lineItems } : {}),
      managed_payments: { enabled: false },
      automatic_tax: { enabled: automaticTaxEnabled },
    } as unknown as Stripe.Checkout.SessionCreateParams);
  }

  // Promo/member discounts are computed as a ratio of the USD base price —
  // currency-agnostic by construction — so converting currency happens
  // last: resolve what the UNDISCOUNTED price would be in the requested
  // currency, then apply that same discount ratio to it. This is what keeps
  // "10% off" actually meaning 10% off whatever the student was shown, in
  // whichever currency they're paying in. Guards basePrice === 0 (a free
  // item) so the ratio can't come out NaN/Infinity.
  private discountRatio(price: number, basePrice: number): number {
    return basePrice > 0 ? price / basePrice : 1;
  }

  // ─── Existing certification checkout (via application) ──────────────────────

  async createCheckoutSession(userId: string, certificationSlug: string, applicationId?: string, currency?: string) {
    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    const { stripe } = stripeClient;
    const cert = await this.prisma.certification.findUnique({ where: { slug: certificationSlug } });
    if (!cert) throw new NotFoundException("Certification not found");

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    const successUrl = `${this.config.get("frontendUrl")}/apply/success?session_id={CHECKOUT_SESSION_ID}`;
    // Was pointing at /certifications/:slug, a page that doesn't exist
    // anywhere in the frontend app (404) — /apply/:slug is the actual
    // application form this checkout was started from.
    const cancelUrl = `${this.config.get("frontendUrl")}/apply/${certificationSlug}?checkout=cancelled`;

    // Resolved in whatever currency the student picked on the storefront —
    // falls back to the platform default (USD) if none was requested, and
    // throws (rather than silently charging the wrong amount) if an
    // inactive/unknown currency code somehow reaches this far.
    const resolved = await this.currencyService.resolveForCheckout(Number(cert.price), cert.regional_prices, currency);

    try {
      const session = await this.startCheckout(stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: { user_id: userId, certification_id: cert.id, application_id: applicationId || "" },
        line_items: [{
          price_data: {
            currency: resolved.currency_code.toLowerCase(),
            unit_amount: Math.round(resolved.amount * 100),
            // Omit entirely rather than pass "" — Stripe rejects an
            // explicit empty string for product_data.description.
            product_data: { name: `${cert.title} (${cert.acronym}) — PAII Certification`, ...(cert.description ? { description: cert.description } : {}) },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // ─── Course checkout (direct enrollment) ────────────────────────────────────

  // Everything createCourseCheckoutSession decides before it talks to
  // Stripe — access/eligibility checks and the final price after the best
  // single discount — split out so the cart checkout prices each course
  // with exactly the same rules. With lenientPromo, a promo code that isn't
  // valid for THIS course is simply not applied (the cart applies one code
  // to every item it fits) instead of rejecting the whole request.
  private async quoteCourse(userId: string, courseId: string, promoCode?: string, role?: Role, opts: { lenientPromo?: boolean } = {}) {
    const courses = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM lms.courses WHERE id = $1 AND status = 'active'`, courseId
    );
    const course = courses[0];
    if (!course) throw new NotFoundException("Course not found");

    // canViewPrivateCourse gates the course DETAIL page (findBySlug) but,
    // until now, nothing gated actually enrolling — a student with no
    // relationship to a private/unlisted course (no institution membership,
    // no invitation, doesn't teach it) could still call this endpoint
    // directly with its id and enroll for free or pay for it. Mirror
    // findBySlug's exact same is_listed gate here so viewing and enrolling
    // require the same access.
    if (!course.is_listed) {
      const canEnroll = await this.prepCourses.canViewPrivateCourse(courseId, userId, role, course.institution_id, course.visibility);
      if (!canEnroll) throw new ForbiddenException("You don't have access to this course");
    }

    // Already enrolled, or included with a certification enrollment — the
    // same rules the cart applies when adding/showing items (see
    // cart/purchase-eligibility.ts). Also covers free enrollment and the
    // cart checkout, which price through here.
    const courseBlock = await courseBlockReason(this.prisma, this.prepCourses, userId, courseId);
    if (courseBlock) throw new BadRequestException(courseBlock);

    await this.prepCourses.assertPrerequisitesMet(userId, courseId);

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    const basePrice = Number(course.price);
    let price = basePrice;
    let promoId: string | undefined;
    let promoDiscount = 0;
    let memberDiscountInfo: { percentage: number; certification: unknown } = { percentage: 0, certification: null };
    let grantedViaMembershipId: string | null = null;
    let promoValid = false;
    let promoRejection: string | undefined;

    // Membership free-course grant — checked ahead of Access Pass since it's
    // a more specific, admin-configured entitlement. Same revenue-share
    // exclusion reasoning as Access Pass: only PAII's own courses, never an
    // independent professor's, since there's no payment to split on a $0
    // enrollment bypassing Stripe entirely.
    const membershipFreeCourse = !course.created_by && basePrice > 0
      ? await this.memberships.getFreeCourseEligibility(userId, courseId, course.category ?? null)
      : { eligible: false };

    // Access Pass: a seat-redeeming student gets PAII's own catalog
    // (created_by IS NULL) for free. Deliberately excluded for
    // independent-professor courses — those have a revenue-share
    // obligation that can't be paid out on a $0 enrollment, since it
    // bypasses Stripe entirely and recordSaleIfApplicable only ever fires
    // from the checkout-completed webhook.
    const hasAccessPass = !membershipFreeCourse.eligible && !course.created_by && basePrice > 0 && await this.institutions.hasActiveAccessPassSeat(userId);

    if (membershipFreeCourse.eligible) {
      price = 0;
      grantedViaMembershipId = membershipFreeCourse.membershipId ?? null;
    } else if (hasAccessPass) {
      price = 0;
    } else {
      if (promoCode && price > 0) {
        const result = await this.promoCodes.validate(promoCode, price, { courseId, userId });
        if (!result.valid) {
          if (!opts.lenientPromo) throw new BadRequestException(result.message);
          promoRejection = result.message;
        } else {
          promoDiscount = result.discount_amount;
          promoId = result.promo_id;
          promoValid = true;
        }
      }

      // Member discount (from holding a certification) vs. the promo code
      // vs. an active membership's course-discount rule — whichever gives
      // the biggest discount wins; they never stack. Whichever loses out is
      // simply not applied (not consumed/counted).
      memberDiscountInfo = basePrice > 0 ? await this.prepCourses.getMemberDiscount(userId) : { percentage: 0, certification: null };
      const memberDiscount = basePrice * memberDiscountInfo.percentage / 100;

      const membershipDiscountRule = basePrice > 0 ? await this.memberships.getDiscountForCourse(userId, courseId, course.category ?? null) : null;
      const membershipDiscount = membershipDiscountRule
        ? membershipDiscountRule.discount_type === "percentage"
          ? basePrice * membershipDiscountRule.discount_value / 100
          : membershipDiscountRule.discount_value
        : 0;

      const bestDiscount = Math.max(promoDiscount, memberDiscount, membershipDiscount);
      if (bestDiscount === 0) {
        price = basePrice;
      } else if (bestDiscount === membershipDiscount && membershipDiscount >= memberDiscount && membershipDiscount >= promoDiscount) {
        price = Math.max(0, basePrice - membershipDiscount);
        promoId = undefined;
        promoDiscount = 0;
      } else if (bestDiscount === memberDiscount) {
        price = Math.max(0, basePrice - memberDiscount);
        promoId = undefined;
        promoDiscount = 0;
      } else {
        price = Math.max(0, basePrice - promoDiscount);
      }
    }

    return { course, user, basePrice, price, promoId, memberDiscountInfo, grantedViaMembershipId, promoValid, promoRejection };
  }

  async createCourseCheckoutSession(userId: string, courseId: string, promoCode?: string, extraMetadata?: Record<string, string>, role?: Role, currency?: string) {
    const { course, user, basePrice, price, promoId, memberDiscountInfo, grantedViaMembershipId } = await this.quoteCourse(userId, courseId, promoCode, role);

    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/cart/success?session_id={CHECKOUT_SESSION_ID}`;
    // Was /tools (the catalog) — a cancelled/declined checkout should land
    // the student back where their cart (and this item, still in it) is
    // actually visible, not the general course listing.
    const cancelUrl = `${frontendUrl}/cart?checkout=cancelled`;

    // If price is 0 after discount, enroll directly without Stripe
    if (price <= 0) {
      // Consume the promo slot BEFORE granting access — incrementUsed()'s
      // atomic cap check means a code that's already hit its max_uses
      // throws here and nothing is granted, closing the window where many
      // concurrent free "purchases" could all ride a single-use code at
      // once. Ordering this after enrollment (as before) only protected
      // the used_count column, not the free access itself.
      if (promoId) await this.promoCodes.incrementUsed(promoId, userId);
      const didEnroll = await this.enrollInCourse(userId, courseId, null, price, this.prisma, grantedViaMembershipId);
      // A near-simultaneous duplicate request (e.g. a rapid double-click)
      // that lost the race to actually insert the enrollment shouldn't also
      // send a second email.
      if (didEnroll) {
        await this.mail.sendFreeEnrollmentConfirmation({
          to: user.email,
          firstName: user.profile?.first_name ?? "there",
          itemName: course.title,
          type: "course",
        });
      }
      await this.prisma.cartItem.deleteMany({ where: { user_id: userId, course_id: courseId } });
      return { checkout_url: null, enrolled: true };
    }

    const courseStripeClient = await this.resolveStripe();
    if (!courseStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    const resolvedBase = await this.currencyService.resolveForCheckout(basePrice, course.regional_prices, currency);
    const finalAmount = Math.round(resolvedBase.amount * this.discountRatio(price, basePrice) * 100) / 100;

    try {
      const session = await this.startCheckout(courseStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "course",
          course_id: courseId,
          promo_id: promoId || "",
          original_price: String(course.price),
          member_discount_percentage: promoId ? "0" : String(memberDiscountInfo.percentage),
          ...extraMetadata,
        },
        line_items: [{
          price_data: {
            currency: resolvedBase.currency_code.toLowerCase(),
            unit_amount: Math.round(finalAmount * 100),
            product_data: {
              name: course.title,
              // Omit entirely rather than pass "" — Stripe rejects an
              // explicit empty string for product_data.description.
              ...((course.subtitle || course.description) ? { description: course.subtitle || course.description } : {}),
            },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // A Program is sold at ONE admin-set price (never the sum of its bundled
  // courses' individual prices), so this mirrors createCourseCheckoutSession's
  // single-line-item shape exactly — fulfillment (granting each course) is
  // deferred to the webhook, same as every other checkout method here.
  async createProgramCheckoutSession(userId: string, programId: string, promoCode?: string, currency?: string) {
    const program = await this.prisma.program.findUnique({
      where: { id: programId },
      include: { courses: { select: { course_id: true } }, _count: { select: { enrollments: true } } },
    });
    if (!program || program.status !== "published") throw new NotFoundException("Program not found");

    const now = new Date();
    if (program.enrollment_start_date && now < program.enrollment_start_date) {
      throw new BadRequestException(`Enrollment for this program opens ${program.enrollment_start_date.toLocaleDateString()}.`);
    }
    if (program.enrollment_end_date && now > program.enrollment_end_date) {
      throw new BadRequestException("Enrollment for this program has closed.");
    }
    if (program.max_learners != null && program._count.enrollments >= program.max_learners) {
      throw new BadRequestException("This program has reached its enrollment capacity.");
    }

    const existing = await this.prisma.programEnrollment.findUnique({
      where: { user_id_program_id: { user_id: userId, program_id: programId } },
    });
    if (existing) throw new BadRequestException("You are already enrolled in this program");

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    const basePrice = Number(program.price);
    let price = basePrice;
    let promoId: string | undefined;

    if (promoCode && price > 0) {
      const result = await this.promoCodes.validate(promoCode, price, { userId });
      if (!result.valid) throw new BadRequestException(result.message);
      price = Math.max(0, price - result.discount_amount);
      promoId = result.promo_id;
    }

    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/cart/success?session_id={CHECKOUT_SESSION_ID}`;
    // Not `/programs/${program.slug}` — the student portal's program routes
    // are keyed by id (`/programs/:id`), not slug, and require an active
    // enrollment (which doesn't exist yet if checkout was cancelled). The
    // "My Programs" list is always valid regardless of enrollment state.
    const cancelUrl = `${frontendUrl}/programs?checkout=cancelled`;

    const accessExpiresAt = program.access_duration_days
      ? new Date(Date.now() + program.access_duration_days * 24 * 60 * 60 * 1000)
      : null;

    // If price is 0 after discount, enroll directly without Stripe
    if (price <= 0) {
      // Consume the promo slot before granting access — see the matching
      // comment in createCourseCheckoutSession for why this must happen
      // first rather than after enrollment.
      if (promoId) await this.promoCodes.incrementUsed(promoId, userId);
      await this.prisma.programEnrollment.create({
        data: { user_id: userId, program_id: programId, status: "active", amount_paid: 0, access_expires_at: accessExpiresAt },
      });
      for (const pc of program.courses) {
        await this.enrollInCourse(userId, pc.course_id, null, 0);
      }
      await this.mail.sendFreeEnrollmentConfirmation({
        to: user.email,
        firstName: user.profile?.first_name ?? "there",
        itemName: program.title,
        type: "course",
      });
      return { checkout_url: null, enrolled: true };
    }

    const programStripeClient = await this.resolveStripe();
    if (!programStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    const resolvedBase = await this.currencyService.resolveForCheckout(basePrice, program.regional_prices, currency);
    const finalAmount = Math.round(resolvedBase.amount * this.discountRatio(price, basePrice) * 100) / 100;

    try {
      const session = await this.startCheckout(programStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "program",
          program_id: programId,
          promo_id: promoId || "",
        },
        line_items: [{
          price_data: {
            currency: resolvedBase.currency_code.toLowerCase(),
            unit_amount: Math.round(finalAmount * 100),
            product_data: {
              name: program.title,
              // Omit entirely rather than pass "" — Stripe rejects an
              // explicit empty string for product_data.description as an
              // attempt to unset a field that can't be unset, which broke
              // checkout outright for any program without a short
              // description set.
              ...(program.short_description ? { description: program.short_description } : {}),
            },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // ─── Certification direct-enrollment checkout ────────────────────────────────

  // Same split as quoteCourse: every check and price decision the
  // certification checkout makes before Stripe, reused by the cart checkout.
  private async quoteCertification(userId: string, certSlug: string, promoCode?: string, opts: { lenientPromo?: boolean } = {}) {
    const cert = await this.prisma.certification.findUnique({ where: { slug: certSlug } });
    if (!cert || cert.status !== "active") throw new NotFoundException("Certification not found");

    // Can they (re-)register? Blocked while enrolled with attempts left or
    // after passing (re-registration allowed once every attempt in the
    // current cycle failed or the registration/retake window lapsed), and
    // while a previous payment is still awaiting admin review — otherwise a
    // stale cart item or a repeat "Buy Now" could charge them twice for one
    // application. Same rules the cart applies (cart/purchase-eligibility.ts).
    const certBlock = await certificationBlockReason(this.prisma, userId, cert.id);
    if (certBlock) throw new BadRequestException(certBlock);

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    const basePrice = Number(cert.price);
    let price = basePrice;
    let promoId: string | undefined;
    let promoDiscount = 0;
    let institutionDealId: string | undefined;
    let promoValid = false;
    let promoRejection: string | undefined;

    // Membership free-certification grant — an admin can explicitly mark a
    // certification as free on a plan (distinct from a discount rule, which
    // only ever reduces the fee). When granted this way it's the best
    // possible price by definition, so it short-circuits the promo/
    // institution-deal/discount comparisons below entirely. The student
    // still has to meet the certification's own academic and assessment
    // requirements — this only waives the fee.
    const membershipFreeCert = basePrice > 0 ? await this.memberships.getFreeCertificationEligibility(userId, cert.id) : { eligible: false };
    // A course they bought whose price already includes this certification's
    // fee (the course's "Certification Fee Included" setting) — same
    // treatment as a membership grant: the fee is $0, nothing else changes.
    const includedByCourse = basePrice > 0 && !membershipFreeCert.eligible
      ? await this.prepCourses.getCourseIncludingCertificationFee(userId, cert.id)
      : null;

    if (membershipFreeCert.eligible || includedByCourse) {
      price = 0;
    } else {
      if (promoCode && price > 0) {
        const result = await this.promoCodes.validate(promoCode, price, { certificationId: cert.id, userId });
        if (!result.valid) {
          if (!opts.lenientPromo) throw new BadRequestException(result.message);
          promoRejection = result.message;
        } else {
          promoDiscount = result.discount_amount;
          promoId = result.promo_id;
          promoValid = true;
          price = Math.max(0, price - promoDiscount);
        }
      }

      // University partnership discount — never stacks with a promo code;
      // whichever gives the student the better price wins, same "best
      // discount, never stacked" rule Certification.member_discount_percentage
      // already uses for cert-to-cert discounts.
      if (price > 0) {
        const deal = await this.institutions.findApplicableCertificationDeal(userId, cert.id);
        if (deal) {
          const dealDiscount = deal.discount_type === "percentage"
            ? basePrice * (Number(deal.discount_value) / 100)
            : Number(deal.discount_value);
          const priceWithDeal = Math.max(0, basePrice - dealDiscount);
          if (priceWithDeal < price) {
            price = priceWithDeal;
            institutionDealId = deal.id;
            promoId = undefined;
          }
        }
      }

      // Membership certification discount — same "whichever gives a better
      // price wins, never stacked" treatment as the promo code and
      // institution deal above.
      if (price > 0) {
        const membershipDiscount = await this.memberships.getDiscountForCertification(userId, cert.id, "purchase");
        if (membershipDiscount) {
          const discountAmount = membershipDiscount.discount_type === "percentage"
            ? basePrice * (membershipDiscount.discount_value / 100)
            : membershipDiscount.discount_value;
          const priceWithMembership = Math.max(0, basePrice - discountAmount);
          if (priceWithMembership < price) {
            price = priceWithMembership;
            institutionDealId = undefined;
            promoId = undefined;
          }
        }
      }
    }

    return { cert, user, basePrice, price, promoId, institutionDealId, promoValid, promoRejection };
  }

  async createCertificationCheckoutSession(userId: string, certSlug: string, promoCode?: string, currency?: string) {
    const { cert, user, basePrice, price, promoId, institutionDealId } = await this.quoteCertification(userId, certSlug, promoCode);

    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/cart/success?session_id={CHECKOUT_SESSION_ID}&type=certification`;
    // Was pointing at /certificates (the catalog) — same reasoning as the
    // course checkout's cancel_url: land back where the cart (and this
    // item, still in it) is actually visible, not a catalog listing.
    const cancelUrl = `${frontendUrl}/cart?checkout=cancelled`;

    // Free after promo — treat as payment_submitted so admin still reviews
    if (price <= 0) {
      const existingApp = await this.prisma.application.findFirst({
        where: {
          user_id: userId,
          certification_id: cert.id,
          status: { in: ["pending_payment", "payment_submitted", "pending_review"] },
        },
      });

      let alreadyProcessed = false;
      if (existingApp) {
        if (existingApp.status === "pending_payment") {
          // Consume the promo slot before granting — see the matching
          // comment in createCourseCheckoutSession for why this must
          // happen before the grant, not after. Not done for the
          // "alreadyProcessed" branch below since that's an idempotent
          // no-op retry that grants nothing new.
          if (promoId) await this.promoCodes.incrementUsed(promoId, userId);
          await this.prisma.application.update({
            where: { id: existingApp.id },
            data: {
              status: "payment_submitted",
              amount_paid: 0,
              payment_status: "succeeded",
              paid_at: new Date(),
              promo_code: promoId ? promoCode : null,
              institution_deal_id: institutionDealId,
            },
          });
        } else {
          // Already at payment_submitted or pending_review — idempotent, skip email
          alreadyProcessed = true;
        }
      } else {
        // No application — cart purchase without /apply form. Consume the
        // promo slot before granting, same reasoning as the branch above.
        if (promoId) await this.promoCodes.incrementUsed(promoId, userId);
        const fullName = user.profile
          ? `${user.profile.first_name ?? ""} ${user.profile.last_name ?? ""}`.trim()
          : user.email;
        // upsert, not create — Application is unique per student per
        // certification, so a returning student re-registering (after
        // failing every attempt or an expired registration) re-uses their
        // previous, already-approved application row.
        const freeAppData = {
          status: "payment_submitted" as const,
          full_name: fullName || user.email,
          email: user.email,
          amount_paid: 0,
          payment_status: "succeeded" as const,
          paid_at: new Date(),
          promo_code: promoId ? (promoCode || null) : null,
          institution_deal_id: institutionDealId,
        };
        await this.prisma.application.upsert({
          where: { user_id_certification_id: { user_id: userId, certification_id: cert.id } },
          create: { user_id: userId, certification_id: cert.id, ...freeAppData },
          update: { ...freeAppData, ...APPLICATION_REVIEW_RESET },
        });
      }

      if (!alreadyProcessed) {
        await this.mail.sendFreeEnrollmentConfirmation({
          to: user.email,
          firstName: user.profile?.first_name ?? "there",
          itemName: `${cert.title} (${cert.acronym})`,
          type: "certification",
        });
      }

      await this.prisma.cartItem.deleteMany({ where: { user_id: userId, certification_id: cert.id } });
      return { checkout_url: null, enrolled: false };
    }

    const certStripeClient = await this.resolveStripe();
    if (!certStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    const resolvedCertBase = await this.currencyService.resolveForCheckout(basePrice, cert.regional_prices, currency);
    const certFinalAmount = Math.round(resolvedCertBase.amount * this.discountRatio(price, basePrice) * 100) / 100;

    try {
      const session = await this.startCheckout(certStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "certification",
          certification_id: cert.id,
          promo_id: promoId || "",
          promo_code: promoId ? (promoCode || "") : "",
          institution_deal_id: institutionDealId || "",
          original_price: String(cert.price),
        },
        line_items: [{
          price_data: {
            currency: resolvedCertBase.currency_code.toLowerCase(),
            unit_amount: Math.round(certFinalAmount * 100),
            product_data: {
              name: `${cert.title} (${cert.acronym}) — PAII Certification`,
              // Omit entirely rather than pass "" — Stripe rejects an
              // explicit empty string for product_data.description.
              ...(cert.description ? { description: cert.description } : {}),
            },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // ─── Cart checkout (every paid cart item in ONE Stripe payment) ─────────────

  // Stripe metadata allows 50 keys of up to 500 characters each; every cart
  // line takes one key (see cartItemMetadata), so this stays well inside it.
  private static readonly CART_MAX_ITEMS = 20;

  // Prices every item with the same rules as its own single-item checkout
  // (quoteCourse / quoteCertification), then:
  //   • items that come out free are granted right away through their usual
  //     single-item path (free course → enrolled, free certification →
  //     application submitted for review), exactly as before;
  //   • a single paid item goes through its usual single-item checkout,
  //     unchanged;
  //   • two or more paid items become ONE Stripe Checkout session with one
  //     line item each, fulfilled together by the webhook (checkout_type
  //     "cart", see handleCartCheckoutCompleted).
  // A promo code is applied to every item it's valid for (an item-scoped code
  // only discounts its own items), never to more items than the code has
  // redemptions left, and the request is refused only when the code fits
  // none of the items — the same message a single-item checkout would give.
  // A certification and one of its free required courses in the same cart:
  // the certification enrollment will already include that course, so
  // charging for it too would make the student pay twice. (A course included
  // in a certification the student is already enrolled in is caught per
  // item by quoteCourse.)
  private async assertNoCourseIncludedInCartCertification(certSlugs: string[], courseIds: string[]) {
    if (!certSlugs.length || !courseIds.length) return;
    const overlap = await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT c.title AS course_title, cert.acronym
      FROM lms.course_cert_recommendations ccr
      JOIN lms.certifications cert ON cert.id = ccr.certification_id
      JOIN lms.courses c ON c.id = ccr.course_id
      WHERE ccr.is_required = true AND ccr.is_free = true
        AND cert.slug = ANY($1::text[]) AND ccr.course_id = ANY($2::text[])
      LIMIT 1
    `, certSlugs, courseIds);
    if (overlap.length) {
      throw new BadRequestException(`"${overlap[0].course_title}" is included with ${overlap[0].acronym}. Please remove it from your cart and check out again.`);
    }
  }

  async createCartCheckoutSession(
    userId: string,
    items: { course_ids?: string[]; certification_slugs?: string[] },
    promoCode?: string,
    role?: Role,
    currency?: string,
  ) {
    const requested = [
      ...[...new Set(items.certification_slugs ?? [])].map((key) => ({ type: "certification" as const, key })),
      ...[...new Set(items.course_ids ?? [])].map((key) => ({ type: "course" as const, key })),
    ];
    if (requested.length === 0) throw new BadRequestException("Your cart has no items to check out.");
    if (requested.length > PaymentsService.CART_MAX_ITEMS) {
      throw new BadRequestException(`One checkout can hold up to ${PaymentsService.CART_MAX_ITEMS} items. Please remove some and check them out separately.`);
    }
    await this.assertNoCourseIncludedInCartCertification(items.certification_slugs ?? [], items.course_ids ?? []);

    const code = promoCode?.trim() || undefined;
    let promoUsesLeft = code ? await this.promoCodes.remainingUses(code, userId) : 0;
    let promoApplied = 0;
    let promoAccepted = false;
    let promoRejection: string | undefined;

    type QuotedItem = {
      type: "course" | "certification";
      id: string;
      slug?: string;
      title: string;
      lineName: string;
      lineDescription?: string;
      basePrice: number;
      price: number;
      regionalPrices: unknown;
      promoId?: string;
      institutionDealId?: string;
    };
    const quoted: QuotedItem[] = [];

    for (const item of requested) {
      // Each discounted item is one redemption — once the code has none
      // left, stop offering it (when it had none to begin with, validate()
      // itself refuses it with the right message).
      const offer = code && (promoUsesLeft > 0 || promoApplied === 0) ? code : undefined;
      if (item.type === "course") {
        const q = await this.quoteCourse(userId, item.key, offer, role, { lenientPromo: true });
        if (q.promoValid) promoAccepted = true;
        if (q.promoRejection && !promoRejection) promoRejection = q.promoRejection;
        if (q.promoId) { promoUsesLeft -= 1; promoApplied += 1; }
        const description = q.course.subtitle || q.course.description;
        quoted.push({
          type: "course", id: q.course.id, title: q.course.title,
          lineName: q.course.title, ...(description ? { lineDescription: description } : {}),
          basePrice: q.basePrice, price: q.price, regionalPrices: q.course.regional_prices, promoId: q.promoId,
        });
      } else {
        const q = await this.quoteCertification(userId, item.key, offer, { lenientPromo: true });
        if (q.promoValid) promoAccepted = true;
        if (q.promoRejection && !promoRejection) promoRejection = q.promoRejection;
        if (q.promoId) { promoUsesLeft -= 1; promoApplied += 1; }
        quoted.push({
          type: "certification", id: q.cert.id, slug: q.cert.slug, title: `${q.cert.title} (${q.cert.acronym})`,
          lineName: `${q.cert.title} (${q.cert.acronym}) — PAII Certification`,
          ...(q.cert.description ? { lineDescription: q.cert.description } : {}),
          basePrice: q.basePrice, price: q.price, regionalPrices: q.cert.regional_prices,
          promoId: q.promoId, institutionDealId: q.institutionDealId,
        });
      }
    }

    if (code && !promoAccepted && promoRejection) throw new BadRequestException(promoRejection);

    // Free items: granted now through their usual single-item path.
    const freeItems: { type: "course" | "certification"; id: string; title: string; enrolled: boolean }[] = [];
    for (const q of quoted.filter((i) => i.price <= 0)) {
      const itemPromo = q.promoId ? code : undefined;
      const result: any = q.type === "course"
        ? await this.createCourseCheckoutSession(userId, q.id, itemPromo, undefined, role, currency)
        : await this.createCertificationCheckoutSession(userId, q.slug!, itemPromo, currency);
      freeItems.push({ type: q.type, id: q.id, title: q.title, enrolled: !!result?.enrolled });
    }

    const paid = quoted.filter((i) => i.price > 0);
    if (paid.length === 0) return { checkout_url: null, enrolled: true, free_items: freeItems };

    // One paid item: its own checkout, exactly as before this endpoint existed.
    if (paid.length === 1) {
      const only = paid[0];
      const itemPromo = only.promoId ? code : undefined;
      const result: any = only.type === "course"
        ? await this.createCourseCheckoutSession(userId, only.id, itemPromo, undefined, role, currency)
        : await this.createCertificationCheckoutSession(userId, only.slug!, itemPromo, currency);
      return { ...result, free_items: freeItems };
    }

    const cartStripeClient = await this.resolveStripe();
    if (!cartStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    // Same currency conversion as the single-item paths: resolve the
    // UNDISCOUNTED price in the requested currency (admin regional price
    // override first), then apply the item's own discount ratio to it.
    const lines: { item: QuotedItem; currencyCode: string; amount: number }[] = [];
    for (const item of paid) {
      const resolved = await this.currencyService.resolveForCheckout(item.basePrice, item.regionalPrices, currency);
      const amount = Math.round(resolved.amount * this.discountRatio(item.price, item.basePrice) * 100) / 100;
      lines.push({ item, currencyCode: resolved.currency_code, amount });
    }
    const sessionCurrency = lines[0].currencyCode;
    if (lines.some((l) => l.currencyCode !== sessionCurrency)) {
      throw new BadRequestException("All items in one checkout must be charged in the same currency.");
    }

    const hasCert = paid.some((i) => i.type === "certification");
    const hasCourse = paid.some((i) => i.type === "course");
    const successType = hasCert && hasCourse ? "&type=mixed" : hasCert ? "&type=certification" : "";
    const frontendUrl = this.config.get("frontendUrl");

    const metadata: Record<string, string> = {
      user_id: userId,
      checkout_type: "cart",
      item_count: String(lines.length),
      promo_code: promoApplied > 0 ? (code ?? "") : "",
    };
    lines.forEach((l, i) => { metadata[`item_${i}`] = this.cartItemMetadata(l.item, l.amount); });

    try {
      const session = await this.startCheckout(cartStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata,
        line_items: lines.map((l) => ({
          price_data: {
            currency: sessionCurrency.toLowerCase(),
            unit_amount: Math.round(l.amount * 100),
            // Omit description entirely rather than pass "" — Stripe rejects
            // an explicit empty string for product_data.description.
            product_data: { name: l.item.lineName, ...(l.item.lineDescription ? { description: l.item.lineDescription } : {}) },
          },
          quantity: 1,
        })),
        success_url: `${frontendUrl}/cart/success?session_id={CHECKOUT_SESSION_ID}${successType}`,
        cancel_url: `${frontendUrl}/cart?checkout=cancelled`,
      });
      return { checkout_url: session.url, session_id: session.id, free_items: freeItems };
    } catch (err) { this.stripeError(err); }
  }

  // One cart line, packed into a single metadata value (≤500 characters):
  // t = "course" | "cert", id, a = the amount charged for this line before
  // tax (used to split the session total per item), p = promo id applied to
  // this line, d = institution deal id (certifications).
  private cartItemMetadata(item: { type: "course" | "certification"; id: string; promoId?: string; institutionDealId?: string }, amount: number): string {
    return JSON.stringify({
      t: item.type === "course" ? "course" : "cert",
      id: item.id,
      a: amount.toFixed(2),
      ...(item.promoId ? { p: item.promoId } : {}),
      ...(item.institutionDealId ? { d: item.institutionDealId } : {}),
    });
  }

  private parseCartItems(metadata: Record<string, string>): { type: "course" | "certification"; id: string; amount: number; promoId?: string; institutionDealId?: string }[] {
    const count = Number(metadata.item_count ?? 0);
    const out: { type: "course" | "certification"; id: string; amount: number; promoId?: string; institutionDealId?: string }[] = [];
    for (let i = 0; i < count; i++) {
      try {
        const raw = JSON.parse(metadata[`item_${i}`] ?? "");
        if (!raw?.id || (raw.t !== "course" && raw.t !== "cert")) throw new Error("bad item");
        out.push({
          type: raw.t === "course" ? "course" : "certification",
          id: String(raw.id),
          amount: Number(raw.a) || 0,
          ...(raw.p ? { promoId: String(raw.p) } : {}),
          ...(raw.d ? { institutionDealId: String(raw.d) } : {}),
        });
      } catch {
        this.logger.error(`Cart checkout metadata item_${i} is missing or malformed — that item was not fulfilled, review manually`);
      }
    }
    return out;
  }

  // ─── Certificate renewal checkout ────────────────────────────────────────

  async createRenewalCheckoutSession(userId: string, certificateId: string, currency?: string) {
    const progress = await this.certificatesService.getRenewalProgress(certificateId, userId);
    if (!progress.eligible) {
      throw new BadRequestException(
        progress.pdu_earned < progress.pdu_required
          ? `You need ${progress.pdu_required - progress.pdu_earned} more PDU(s) to renew this certificate.`
          : "This certificate is not currently eligible for renewal.",
      );
    }

    const cert = await this.prisma.certificate.findUnique({ where: { id: certificateId } });
    if (!cert) throw new NotFoundException("Certificate not found");

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const basePrice = Number(progress.fee);
    let price = basePrice;
    // A membership's certification discount applies here too, same as a new
    // certification purchase — membership never waives the renewal outright,
    // only discounts its fee, so an admin configuring a 100% rule is the only
    // way this reaches 0 (same ceiling the initial-purchase checkout has).
    // Scoped to "renewal" so an admin can configure a different discount (or
    // none at all) for renewal vs. the initial purchase, via each rule's
    // "Applies To" setting.
    const membershipDiscount = await this.memberships.getDiscountForCertification(userId, cert.certification_id, "renewal");
    if (membershipDiscount) {
      const discountAmount = membershipDiscount.discount_type === "percentage"
        ? basePrice * (membershipDiscount.discount_value / 100)
        : membershipDiscount.discount_value;
      price = Math.max(0, basePrice - discountAmount);
    }

    const frontendUrl = this.config.get("frontendUrl");
    // The detail page's [certId] route param is actually the certification_id
    // (it looks up the issued certificate within that program), not the
    // Certificate row's own id — route accordingly.
    const successUrl = `${frontendUrl}/certificates/${cert.certification_id}?renewed=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${frontendUrl}/certificates/${cert.certification_id}?checkout=cancelled`;

    const renewalStripeClient = await this.resolveStripe();
    if (!renewalStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    // Renewal fee has no per-currency override field of its own (unlike
    // Course/Certification/Program base price) — same scope limit as the
    // retake fee above it, just a straight FX conversion from the USD fee.
    const resolvedRenewal = await this.currencyService.resolveForCheckout(price, {}, currency);

    try {
      const session = await this.startCheckout(renewalStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "renewal",
          certificate_id: cert.id,
          original_price: String(price),
        },
        line_items: [{
          price_data: {
            currency: resolvedRenewal.currency_code.toLowerCase(),
            unit_amount: Math.round(resolvedRenewal.amount * 100),
            product_data: {
              name: `${cert.certification_acronym} — Certificate Renewal`,
              description: `Renews ${cert.certification_title} (${cert.certificate_number})`,
            },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // ─── Organization billing (seat purchases + renewal) ────────────────────

  async createOrgSeatsCheckoutSession(userId: string, organizationId: string, seatCount: number) {
    if (!Number.isInteger(seatCount) || seatCount < 1) {
      throw new BadRequestException("Seat count must be a positive whole number");
    }

    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException("Organization not found");
    if (org.price_per_seat === null) {
      throw new BadRequestException("Contact your PAII account manager to enable self-service billing");
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const price = Number(org.price_per_seat) * seatCount;
    const orgPortalUrl = this.config.get<string>("ORG_PORTAL_URL", "http://localhost:3007");
    const successUrl = `${orgPortalUrl}/billing?success=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${orgPortalUrl}/billing`;

    const orgStripeClient = await this.resolveStripe();
    if (!orgStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      const session = await this.startCheckout(orgStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "org_seats",
          organization_id: organizationId,
          seat_count: String(seatCount),
        },
        line_items: [{
          price_data: {
            currency: "usd",
            unit_amount: Math.round(Number(org.price_per_seat) * 100),
            product_data: {
              name: `${org.name} — Additional Seats`,
              description: `${seatCount} seat(s) at $${Number(org.price_per_seat).toFixed(2)}/seat`,
            },
          },
          quantity: seatCount,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // Access Pass seat purchase — same one-time "payment" mode and
  // redirect-style checkout as createOrgSeatsCheckoutSession above (not
  // the embedded-subscription flow Partnership billing uses), since this
  // is a single upfront charge for a block of seats, not a recurring plan.
  // Price is resolved from SeatPriceTier by volume rather than a stored
  // per-institution number.
  async createInstitutionSeatsCheckoutSession(userId: string, institutionId: string, seatCount: number) {
    if (!Number.isInteger(seatCount) || seatCount < 1) {
      throw new BadRequestException("Seat count must be a positive whole number");
    }
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundException("Institution not found");
    if (!institution.has_access_pass) throw new BadRequestException("Access Pass isn't enabled for this institution");

    // Priced against the cumulative total (existing + this purchase), not
    // just seatCount alone — see resolveSeatPrice for why.
    const existingLicense = await this.prisma.institutionSeatLicense.findUnique({ where: { institution_id: institutionId }, select: { seats_purchased: true } });
    const pricePerSeat = await this.institutions.resolveSeatPrice(seatCount, existingLicense?.seats_purchased ?? 0);

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const academiaUrl = this.config.get<string>("ACADEMIA_URL", "https://academia.paii.ca");
    const successUrl = `${academiaUrl}/access-pass?success=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${academiaUrl}/access-pass`;

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      const session = await this.startCheckout(stripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "institution_seats",
          institution_id: institutionId,
          seat_count: String(seatCount),
        },
        line_items: [{
          price_data: {
            currency: "usd",
            unit_amount: Math.round(pricePerSeat * 100),
            product_data: {
              name: `${institution.name} — Access Pass Seats`,
              description: `${seatCount} seat(s) at $${pricePerSeat.toFixed(2)}/seat`,
            },
          },
          quantity: seatCount,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  async createOrgRenewalCheckoutSession(userId: string, organizationId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException("Organization not found");
    if (org.price_per_seat === null) {
      throw new BadRequestException("Contact your PAII account manager to enable self-service billing");
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const price = Number(org.price_per_seat) * org.seats_purchased;
    const orgPortalUrl = this.config.get<string>("ORG_PORTAL_URL", "http://localhost:3007");
    const successUrl = `${orgPortalUrl}/billing?success=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${orgPortalUrl}/billing`;

    const orgStripeClient = await this.resolveStripe();
    if (!orgStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      const session = await this.startCheckout(orgStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "org_renewal",
          organization_id: organizationId,
        },
        line_items: [{
          price_data: {
            currency: "usd",
            unit_amount: Math.round(price * 100),
            product_data: {
              name: `${org.name} — Subscription Renewal`,
              description: `Renews ${org.seats_purchased} seat(s) for ${org.renewal_period_months} months`,
            },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  async createRetakeCheckoutSession(userId: string, enrollmentId: string, currency?: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, user_id: userId },
      include: { certification: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const attemptCount = await countCycleAttempts(this.prisma, enrollmentId);
    const maxAttempts = enrollment.certification.max_retakes_included + 1;
    if (attemptCount >= maxAttempts) {
      throw new BadRequestException("This certification's retakes are exhausted — you'll need to register again to continue.");
    }
    if (enrollment.paid_retakes >= attemptCount) {
      throw new BadRequestException("You already have a paid retake available — no need to purchase another.");
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const price = Number(enrollment.certification.retake_fee);
    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/certificates/${enrollment.certification_id}?retake_purchased=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${frontendUrl}/certificates/${enrollment.certification_id}?checkout=cancelled`;

    const retakeStripeClient = await this.resolveStripe();
    if (!retakeStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    // Retake fee has no per-currency override field of its own (unlike
    // Course/Certification/Program base price) — it's always a straight FX
    // conversion from the USD fee, which is a reasonable scope limit for a
    // fee this small rather than building out regional overrides for it too.
    const resolvedRetake = await this.currencyService.resolveForCheckout(price, {}, currency);

    try {
      const session = await this.startCheckout(retakeStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "retake",
          enrollment_id: enrollment.id,
          original_price: String(price),
        },
        line_items: [{
          price_data: {
            currency: resolvedRetake.currency_code.toLowerCase(),
            unit_amount: Math.round(resolvedRetake.amount * 100),
            product_data: {
              name: `${enrollment.certification.acronym} — Exam Retake`,
              description: `Retake fee for ${enrollment.certification.title}`,
            },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // ─── Reactivation checkout (self-pay after an org removal suspends access) ──

  async createReactivationCheckoutSession(userId: string, enrollmentId: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, user_id: userId },
      include: { certification: true },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");
    if (enrollment.status !== "suspended") {
      throw new BadRequestException("This enrollment isn't paused — there's nothing to reactivate.");
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const price = Number(enrollment.certification.price);
    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/certificates/${enrollment.certification_id}?reactivated=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${frontendUrl}/certificates/${enrollment.certification_id}?checkout=cancelled`;

    const reactivationStripeClient = await this.resolveStripe();
    if (!reactivationStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      const session = await this.startCheckout(reactivationStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: {
          user_id: userId,
          checkout_type: "reactivation",
          enrollment_id: enrollment.id,
        },
        line_items: [{
          price_data: {
            currency: "usd",
            unit_amount: Math.round(price * 100),
            product_data: {
              name: `${enrollment.certification.acronym} — Reactivate Access`,
              description: `Resume ${enrollment.certification.title} on your own, independent of any organization`,
            },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  // ─── Lab Playground cloud sandbox subscription (Playground only — course ──────
  // lesson labs that require E2B stay unrestricted, since those are already
  // paid for via course enrollment) ──────────────────────────────────────────
  // A real, auto-renewing Stripe Subscription — not a one-time charge. The
  // student pays once at checkout, then Stripe auto-charges the same card
  // every 30 days until they cancel. Access is granted/extended by
  // invoice.payment_succeeded (fires for both the first invoice and every
  // renewal), not by checkout.session.completed — see handleWebhook.

  private static readonly LAB_SANDBOX_MONTHLY_PRICE_USD = 200;

  private async getOrCreateStripeCustomer(stripe: Stripe, email: string): Promise<string> {
    const customers = await stripe.customers.list({ email, limit: 1 });
    if (customers.data.length > 0) return customers.data[0].id;
    const customer = await stripe.customers.create({ email });
    return customer.id;
  }

  async createLabSandboxCheckoutSession(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const existing = await this.prisma.labSandboxAccess.findUnique({ where: { user_id: userId } });
    if (existing?.status === "active" && existing.stripe_subscription_id) {
      throw new BadRequestException("You already have an active Cloud Sandbox subscription.");
    }

    const frontendUrl = this.config.get("frontendUrl");
    const returnUrl = `${frontendUrl}/labs/playground?sandbox_unlocked=1&session_id={CHECKOUT_SESSION_ID}`;

    const labStripeClient = await this.resolveStripe();
    if (!labStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      const customerId = await this.getOrCreateStripeCustomer(labStripeClient.stripe, user.email);
      const session = await this.startCheckout(labStripeClient.stripe, {
        mode: "subscription",
        ui_mode: "embedded",
        customer: customerId,
        // See the matching comment in createMembershipCheckoutSession — a
        // reused/newly-created Customer has no address on file, which
        // automatic_tax requires once a persistent `customer` is attached.
        customer_update: { address: "auto" },
        metadata: {
          user_id: userId,
          checkout_type: "lab_sandbox",
        },
        subscription_data: {
          metadata: { user_id: userId, checkout_type: "lab_sandbox" },
        },
        line_items: [{
          price_data: {
            currency: "usd",
            unit_amount: PaymentsService.LAB_SANDBOX_MONTHLY_PRICE_USD * 100,
            recurring: { interval: "month" },
            product_data: {
              name: "Cloud Sandbox — Playground",
              description: "Run heavier frameworks (PyTorch, TensorFlow, OpenCV) and long-running code in a full cloud sandbox. Billed monthly, cancel anytime.",
            },
          },
          quantity: 1,
        }],
        return_url: returnUrl,
      });
      return {
        client_secret: session.client_secret,
        publishable_key: labStripeClient.publishableKey,
        session_id: session.id,
      };
    } catch (err) { this.stripeError(err); }
  }

  // ─── PAII Membership checkout ─────────────────────────────────────────────
  // monthly/annual plans use the same real, auto-renewing Stripe Subscription
  // pattern as Lab Sandbox — price_data built fresh from the plan's current
  // DB price at request time (never a pre-created Stripe Price ID), so an
  // admin price edit applies immediately with no Stripe product/price sync.
  // lifetime/one_time plans use a plain one-time payment-mode session
  // instead, fulfilled from checkout.session.completed like a course/cert
  // purchase rather than from invoice.payment_succeeded.

  async createMembershipCheckoutSession(userId: string, planId: string, promoCode?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: planId } });
    if (!plan || plan.status !== "active") throw new NotFoundException("Membership plan not found");

    const existing = await this.prisma.userMembership.findFirst({ where: { user_id: userId, status: "active" } });
    if (existing) throw new BadRequestException("You already have an active membership.");

    const basePrice = Number(plan.promotional_price ?? plan.price);
    let price = basePrice;
    let promoId: string | undefined;
    if (promoCode && price > 0) {
      const result = await this.promoCodes.validate(promoCode, price, { userId, membershipPlanId: planId });
      if (!result.valid) throw new BadRequestException(result.message);
      price = Math.max(0, price - result.discount_amount);
      promoId = result.promo_id;
    }

    const membershipStripeClient = await this.resolveStripe();
    if (!membershipStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/membership?purchased=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${frontendUrl}/membership?checkout=cancelled`;

    try {
      const isRecurring = plan.billing_frequency === "monthly" || plan.billing_frequency === "annual";

      if (isRecurring) {
        const customerId = await this.getOrCreateStripeCustomer(membershipStripeClient.stripe, user.email);
        const session = await this.startCheckout(membershipStripeClient.stripe, {
          mode: "subscription",
          ui_mode: "embedded",
          customer: customerId,
          // getOrCreateStripeCustomer only ever sets an email — the Customer
          // has no address on file, which automatic_tax (on by default, see
          // startCheckout) requires once a persistent `customer` is
          // attached. "auto" lets Checkout save the billing address the
          // student enters right there instead of erroring outright.
          customer_update: { address: "auto" },
          metadata: { user_id: userId, checkout_type: "membership", plan_id: planId, promo_id: promoId || "" },
          subscription_data: { metadata: { user_id: userId, checkout_type: "membership", plan_id: planId } },
          line_items: [{
            price_data: {
              currency: plan.currency.toLowerCase(),
              unit_amount: Math.round(price * 100),
              recurring: { interval: plan.billing_frequency === "monthly" ? "month" : "year" },
              product_data: { name: `PAII Membership — ${plan.name}`, ...(plan.description ? { description: plan.description } : {}) },
            },
            quantity: 1,
          }],
          return_url: successUrl,
        });
        return { client_secret: session.client_secret, publishable_key: membershipStripeClient.publishableKey, session_id: session.id };
      }

      // lifetime / one_time / custom — a single charge, no subscription.
      const session = await this.startCheckout(membershipStripeClient.stripe, {
        mode: "payment",
        customer_email: user.email,
        metadata: { user_id: userId, checkout_type: "membership", plan_id: planId, promo_id: promoId || "" },
        line_items: [{
          price_data: {
            currency: plan.currency.toLowerCase(),
            unit_amount: Math.round(price * 100),
            product_data: { name: `PAII Membership — ${plan.name}`, ...(plan.description ? { description: plan.description } : {}) },
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return { checkout_url: session.url, session_id: session.id };
    } catch (err) { this.stripeError(err); }
  }

  async cancelMembershipSubscription(userId: string) {
    const membership = await this.prisma.userMembership.findFirst({ where: { user_id: userId, status: "active" } });
    if (!membership?.stripe_subscription_id) throw new BadRequestException("No recurring membership subscription found.");
    const membershipStripeClient = await this.resolveStripe();
    if (!membershipStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      await membershipStripeClient.stripe.subscriptions.update(membership.stripe_subscription_id, { cancel_at_period_end: true });
    } catch (err) { this.stripeError(err); }
    const updated = await this.prisma.userMembership.update({ where: { id: membership.id }, data: { cancel_at_period_end: true } });
    return { cancelAtPeriodEnd: true, expiresAt: updated.expires_at };
  }

  private async handleMembershipCheckoutCompleted(session: Stripe.Checkout.Session) {
    const { user_id, checkout_type, plan_id, promo_id } = session.metadata || {};
    if (checkout_type !== "membership" || session.mode === "subscription") return; // subscription fulfillment happens via invoice.payment_succeeded
    if (!user_id || !plan_id) return;

    const existingPayment = await this.prisma.payment.findFirst({ where: { stripe_checkout_session_id: session.id } });
    if (existingPayment) { this.logger.log(`Webhook idempotency: membership session ${session.id} already processed, skipping`); return; }

    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: plan_id } });
    if (!plan) return;
    const user = await this.prisma.user.findUnique({ where: { id: user_id }, include: { profile: true } });
    if (!user) return;

    const amount = session.amount_total ? session.amount_total / 100 : 0;
    const paymentIntentId = session.payment_intent as string | undefined;
    const startedAt = new Date();
    const expiresAt = plan.billing_frequency === "custom" && plan.duration_days
      ? new Date(startedAt.getTime() + plan.duration_days * 86400000)
      : null; // lifetime / one_time

    const membership = await this.prisma.userMembership.create({
      data: {
        membership_number: `PAII-MEM-${startedAt.getFullYear()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
        user_id, plan_id, status: "active", payment_status: "paid", assignment_source: "self_purchase",
        started_at: startedAt, expires_at: expiresAt, amount_paid: amount, currency: session.currency?.toUpperCase() ?? plan.currency,
      },
    });

    if (promo_id) await this.trackPromoUseAfterPayment(promo_id, user_id);

    if (paymentIntentId) {
      await this.prisma.payment.create({
        data: {
          user_id, type: PaymentType.membership, status: PaymentStatus.succeeded, amount, currency: session.currency?.toUpperCase() ?? plan.currency,
          stripe_payment_intent_id: paymentIntentId, stripe_checkout_session_id: session.id,
          membership_id: membership.id, description: `PAII Membership — ${plan.name}`, succeeded_at: new Date(),
        },
      });
    }

    await this.mail.sendMembershipWelcome({ to: user.email, firstName: user.profile?.first_name ?? "", planName: plan.name, membershipNumber: membership.membership_number }).catch(() => {});
    await this.mail.sendMembershipPaymentConfirmation({ to: user.email, firstName: user.profile?.first_name ?? "", planName: plan.name, amount, currency: session.currency?.toUpperCase() ?? plan.currency }).catch(() => {});
  }

  private async handleMembershipInvoicePaid(invoice: Stripe.Invoice) {
    const subscriptionId = invoice.subscription as string | null;
    if (!subscriptionId) return;

    const membershipStripeClient = await this.resolveStripe();
    if (!membershipStripeClient) return;

    const subscription = await membershipStripeClient.stripe.subscriptions.retrieve(subscriptionId);
    if (subscription.metadata?.checkout_type !== "membership") return;
    const userId = subscription.metadata.user_id;
    const planId = subscription.metadata.plan_id;
    if (!userId || !planId) return;

    const paymentIntentId = invoice.payment_intent as string | null;
    if (paymentIntentId) {
      const existingPayment = await this.prisma.payment.findFirst({ where: { stripe_payment_intent_id: paymentIntentId } });
      if (existingPayment) { this.logger.log(`Webhook idempotency: membership invoice payment ${paymentIntentId} already processed, skipping`); return; }
    }

    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: planId } });
    if (!plan) return;
    const periodEnd = new Date(subscription.current_period_end * 1000);
    const amount = invoice.amount_paid ? invoice.amount_paid / 100 : 0;

    const existingMembership = await this.prisma.userMembership.findFirst({ where: { stripe_subscription_id: subscription.id } });
    const membership = existingMembership
      ? await this.prisma.userMembership.update({
          where: { id: existingMembership.id },
          data: { status: "active", expires_at: periodEnd, cancel_at_period_end: subscription.cancel_at_period_end, payment_status: "paid" },
        })
      : await this.prisma.userMembership.create({
          data: {
            membership_number: `PAII-MEM-${new Date().getFullYear()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
            user_id: userId, plan_id: planId, status: "active", payment_status: "paid", assignment_source: "self_purchase",
            started_at: new Date(), expires_at: periodEnd, amount_paid: amount, currency: invoice.currency?.toUpperCase() ?? plan.currency,
            stripe_customer_id: subscription.customer as string, stripe_subscription_id: subscription.id,
          },
        });

    if (amount > 0 && paymentIntentId) {
      const isFirst = invoice.billing_reason === "subscription_create";
      await this.prisma.payment.upsert({
        where: { stripe_payment_intent_id: paymentIntentId },
        create: {
          user_id: userId, type: PaymentType.membership, status: PaymentStatus.succeeded, amount, currency: invoice.currency?.toUpperCase() ?? plan.currency,
          stripe_payment_intent_id: paymentIntentId, membership_id: membership.id, stripe_receipt_url: invoice.hosted_invoice_url ?? null,
          description: isFirst ? `PAII Membership — ${plan.name} (first payment)` : `PAII Membership — ${plan.name} (renewal)`, succeeded_at: new Date(),
        },
        update: { status: PaymentStatus.succeeded, stripe_receipt_url: invoice.hosted_invoice_url ?? null, succeeded_at: new Date() },
      });

      const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
      if (user) {
        if (isFirst) {
          await this.mail.sendMembershipWelcome({ to: user.email, firstName: user.profile?.first_name ?? "", planName: plan.name, membershipNumber: membership.membership_number }).catch(() => {});
        } else {
          await this.mail.sendMembershipRenewalConfirmation({ to: user.email, firstName: user.profile?.first_name ?? "", planName: plan.name, newExpiresAt: periodEnd.toISOString().split("T")[0] }).catch(() => {});
        }
      }
    }
  }

  private async handleMembershipSubscriptionUpdated(subscription: Stripe.Subscription) {
    if (subscription.metadata?.checkout_type !== "membership") return;
    await this.prisma.userMembership.updateMany({
      where: { stripe_subscription_id: subscription.id },
      data: {
        cancel_at_period_end: subscription.cancel_at_period_end,
        status: subscription.status === "active" || subscription.status === "trialing" ? "active" : subscription.status === "canceled" ? "cancelled" : "suspended",
        expires_at: new Date(subscription.current_period_end * 1000),
      },
    });
  }

  private async handleMembershipSubscriptionDeleted(subscription: Stripe.Subscription) {
    if (subscription.metadata?.checkout_type !== "membership") return;
    const membership = await this.prisma.userMembership.findFirst({ where: { stripe_subscription_id: subscription.id } });
    if (!membership) return;
    await this.prisma.userMembership.update({ where: { id: membership.id }, data: { status: "cancelled", cancel_at_period_end: false, expires_at: new Date() } });
    const user = await this.prisma.user.findUnique({ where: { id: membership.user_id }, include: { profile: true } });
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: membership.plan_id } });
    if (user && plan) await this.mail.sendMembershipCancellation({ to: user.email, firstName: user.profile?.first_name ?? "", planName: plan.name }).catch(() => {});
  }

  @Cron(CronExpression.EVERY_DAY_AT_9AM)
  async notifyMembershipExpiringSoon() {
    await this.memberships.expireLapsedMemberships();
    await this.memberships.notifyExpiringSoon();
  }

  async cancelLabSandboxSubscription(userId: string) {
    const access = await this.prisma.labSandboxAccess.findUnique({ where: { user_id: userId } });
    if (!access?.stripe_subscription_id) throw new BadRequestException("No Cloud Sandbox subscription found.");

    const labStripeClient = await this.resolveStripe();
    if (!labStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      await labStripeClient.stripe.subscriptions.update(access.stripe_subscription_id, { cancel_at_period_end: true });
    } catch (err) { this.stripeError(err); }

    const updated = await this.prisma.labSandboxAccess.update({
      where: { user_id: userId },
      data: { cancel_at_period_end: true },
    });
    return { cancelAtPeriodEnd: true, expiresAt: updated.expires_at };
  }

  async resumeLabSandboxSubscription(userId: string) {
    const access = await this.prisma.labSandboxAccess.findUnique({ where: { user_id: userId } });
    if (!access?.stripe_subscription_id) throw new BadRequestException("No Cloud Sandbox subscription found.");

    const labStripeClient = await this.resolveStripe();
    if (!labStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      await labStripeClient.stripe.subscriptions.update(access.stripe_subscription_id, { cancel_at_period_end: false });
    } catch (err) { this.stripeError(err); }

    const updated = await this.prisma.labSandboxAccess.update({
      where: { user_id: userId },
      data: { cancel_at_period_end: false },
    });
    return { cancelAtPeriodEnd: false, expiresAt: updated.expires_at };
  }

  private async handleLabSandboxInvoicePaid(invoice: Stripe.Invoice) {
    const subscriptionId = invoice.subscription as string | null;
    if (!subscriptionId) return;

    const labStripeClient = await this.resolveStripe();
    if (!labStripeClient) return;

    const subscription = await labStripeClient.stripe.subscriptions.retrieve(subscriptionId);
    if (subscription.metadata?.checkout_type !== "lab_sandbox") return;
    const userId = subscription.metadata.user_id;
    if (!userId) return;

    const paymentIntentId = invoice.payment_intent as string | null;
    if (paymentIntentId) {
      const existingPayment = await this.prisma.payment.findFirst({ where: { stripe_payment_intent_id: paymentIntentId } });
      if (existingPayment) {
        this.logger.log(`Webhook idempotency: invoice payment ${paymentIntentId} already processed, skipping`);
        return;
      }
    }

    const periodEnd = new Date(subscription.current_period_end * 1000);
    await this.prisma.labSandboxAccess.upsert({
      where: { user_id: userId },
      create: {
        user_id: userId,
        expires_at: periodEnd,
        status: "active",
        stripe_customer_id: subscription.customer as string,
        stripe_subscription_id: subscription.id,
        cancel_at_period_end: subscription.cancel_at_period_end,
      },
      update: {
        expires_at: periodEnd,
        status: "active",
        stripe_customer_id: subscription.customer as string,
        stripe_subscription_id: subscription.id,
        cancel_at_period_end: subscription.cancel_at_period_end,
      },
    });
    this.logger.log(`Lab sandbox subscription active for user ${userId}, period ends ${periodEnd.toISOString()}`);

    const amount = invoice.amount_paid ? invoice.amount_paid / 100 : 0;
    if (amount > 0 && paymentIntentId) {
      const description = invoice.billing_reason === "subscription_create"
        ? "Cloud Sandbox — Playground (first month)"
        : "Cloud Sandbox — Playground (monthly renewal)";
      await this.prisma.payment.upsert({
        where: { stripe_payment_intent_id: paymentIntentId },
        create: {
          user_id: userId,
          type: PaymentType.lab_sandbox,
          status: PaymentStatus.succeeded,
          amount,
          currency: invoice.currency ?? "usd",
          stripe_payment_intent_id: paymentIntentId,
          stripe_receipt_url: invoice.hosted_invoice_url ?? null,
          description,
          succeeded_at: new Date(),
        },
        update: {
          status: PaymentStatus.succeeded,
          stripe_receipt_url: invoice.hosted_invoice_url ?? null,
          description,
          succeeded_at: new Date(),
        },
      });

      const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
      if (user) {
        await this.mail.sendPurchaseConfirmation({
          to: user.email,
          firstName: user.profile?.first_name ?? "there",
          itemName: description,
          amount,
          currency: invoice.currency ?? "usd",
          receiptUrl: invoice.hosted_invoice_url ?? null,
        }).catch(() => {});

        // Only the first-ever payment is a genuine "activation" — a monthly
        // renewal already gets its own purchase confirmation above and
        // shouldn't also claim access was just switched on.
        if (invoice.billing_reason === "subscription_create") {
          this.mail.sendLabSandboxActivated({ to: user.email, firstName: user.profile?.first_name ?? "there", expiresAt: periodEnd }).catch(() => {});
        }
      }
    }
  }

  private async handleLabSandboxSubscriptionUpdated(subscription: Stripe.Subscription) {
    if (subscription.metadata?.checkout_type !== "lab_sandbox") return;
    const userId = subscription.metadata.user_id;
    if (!userId) return;

    const before = await this.prisma.labSandboxAccess.findUnique({ where: { user_id: userId }, select: { status: true } });

    await this.prisma.labSandboxAccess.updateMany({
      where: { user_id: userId, stripe_subscription_id: subscription.id },
      data: {
        cancel_at_period_end: subscription.cancel_at_period_end,
        status: subscription.status === "active" || subscription.status === "trialing" ? "active" : subscription.status,
        expires_at: new Date(subscription.current_period_end * 1000),
      },
    });

    // A fresh transition into past_due (not every webhook re-delivery of the
    // same state) is the moment a student should be warned their payment
    // method needs attention before access actually lapses.
    if (subscription.status === "past_due" && before?.status !== "past_due") {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, profile: { select: { first_name: true } } } });
      if (user) {
        this.mail.sendLabSandboxExpiringSoon({
          to: user.email, firstName: user.profile?.first_name ?? "there", expiresAt: new Date(subscription.current_period_end * 1000),
        }).catch(() => {});
      }
    }
  }

  private async handleLabSandboxSubscriptionDeleted(subscription: Stripe.Subscription) {
    if (subscription.metadata?.checkout_type !== "lab_sandbox") return;
    const userId = subscription.metadata.user_id;
    if (!userId) return;

    // Revoke immediately — Stripe only fires this once the subscription is
    // truly over (either an immediate cancellation, or the period-end
    // cancellation the student scheduled via cancelLabSandboxSubscription
    // has now actually arrived), so there's no remaining paid time to honor.
    await this.prisma.labSandboxAccess.updateMany({
      where: { user_id: userId, stripe_subscription_id: subscription.id },
      data: { status: "canceled", expires_at: new Date(), cancel_at_period_end: false },
    });
    this.logger.log(`Lab sandbox subscription ended for user ${userId}`);

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, profile: { select: { first_name: true } } } });
    if (user) {
      this.mail.sendLabSandboxCancelled({ to: user.email, firstName: user.profile?.first_name ?? "there" }).catch(() => {});
    }
  }

  // Scheduled reminder for a subscription genuinely approaching its next
  // renewal/expiry — distinct from the past_due warning above, which only
  // fires once Stripe has already flagged a failed payment.
  @Cron(CronExpression.EVERY_DAY_AT_9AM)
  async notifyLabSandboxExpiringSoon() {
    const windowStart = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000);
    const windowEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const rows = await this.prisma.labSandboxAccess.findMany({
      where: { status: "active", cancel_at_period_end: true, expires_at: { gte: windowStart, lte: windowEnd } },
      include: { user: { select: { email: true, profile: { select: { first_name: true } } } } },
    });
    for (const access of rows) {
      this.mail.sendLabSandboxExpiringSoon({
        to: access.user.email, firstName: access.user.profile?.first_name ?? "there", expiresAt: access.expires_at,
      }).catch(() => {});
    }
    if (rows.length > 0) this.logger.log(`Lab sandbox expiry reminders sent to ${rows.length} student(s)`);
  }

  // ─── Event checkout (guest — no account required) ────────────────────────────

  async createEventCheckoutSession(dto: EventCheckoutDto) {
    const event = await this.prisma.event.findUnique({ where: { id: dto.event_id } });
    if (!event || event.status !== "published") throw new NotFoundException("Event not found");
    if (event.end_at < new Date()) throw new BadRequestException("This event has already ended");

    const basePrice = Number(event.price);
    if (basePrice <= 0) throw new BadRequestException("This event is free — register directly instead of checking out");
    let price = basePrice;

    const existing = await this.prisma.eventRegistration.findUnique({
      where: { event_id_email: { event_id: event.id, email: dto.email } },
    });
    if (existing && existing.status === "registered") {
      throw new BadRequestException("This email is already registered for this event");
    }

    let promoId: string | undefined;
    if (dto.promo_code) {
      // Promo codes aren't scoped to events (no event_id column on promo_codes)
      // — a general/unscoped code applies fine, one scoped to a course or
      // certification correctly fails validation here.
      const result = await this.promoCodes.validate(dto.promo_code, price);
      if (!result.valid) throw new BadRequestException(result.message);
      price = Math.max(0, price - result.discount_amount);
      promoId = result.promo_id;
    }

    // Events have no regional_prices override column, so this is always a
    // live FX conversion when a non-default currency is requested, never a
    // manual override.
    const resolvedBase = await this.currencyService.resolveForCheckout(basePrice, undefined, dto.currency);
    const finalAmount = Math.round(resolvedBase.amount * this.discountRatio(price, basePrice) * 100) / 100;

    const marketingUrl = process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca";
    const returnUrl = `${marketingUrl}/events/${event.slug}?registered=1&session_id={CHECKOUT_SESSION_ID}`;

    const eventStripeClient = await this.resolveStripe();
    if (!eventStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      // Embedded Checkout — renders inline on the event page via an iframe
      // instead of redirecting to a Stripe-hosted page. Fulfillment is
      // unchanged: this is still a Checkout Session under the hood, so the
      // existing checkout.session.completed webhook handling applies as-is.
      const session = await this.startCheckout(eventStripeClient.stripe, {
        mode: "payment",
        ui_mode: "embedded",
        customer_email: dto.email,
        metadata: {
          checkout_type: "event",
          event_id: event.id,
          guest_name: dto.name,
          guest_email: dto.email,
          guest_phone: dto.phone || "",
          guest_address_line1: dto.address_line1,
          guest_city: dto.city,
          guest_state_province: dto.state_province,
          guest_postal_code: dto.postal_code,
          guest_country: dto.country,
          guest_profession: dto.profession,
          guest_job_title: dto.job_title,
          guest_education: dto.education,
          guest_years_experience: String(dto.years_experience),
          promo_id: promoId || "",
          promo_code: dto.promo_code || "",
          original_price: String(event.price),
        },
        line_items: [{
          price_data: {
            currency: resolvedBase.currency_code.toLowerCase(),
            unit_amount: Math.round(finalAmount * 100),
            // Omit entirely rather than pass "" — Stripe rejects an
            // explicit empty string for product_data.description.
            product_data: { name: event.title, ...((event.summary || event.subtitle) ? { description: (event.summary || event.subtitle) as string } : {}) },
          },
          quantity: 1,
        }],
        return_url: returnUrl,
      });
      return {
        client_secret: session.client_secret,
        publishable_key: eventStripeClient.publishableKey,
        session_id: session.id,
      };
    } catch (err) { this.stripeError(err); }
  }

  // ─── Enrollment helpers ──────────────────────────────────────────────────────

  // Returns true only if this call actually created the enrollment row — the
  // ON CONFLICT DO NOTHING makes concurrent duplicate calls (e.g. a rapid
  // double-click on "Enroll Free") safe at the DB level, but callers still
  // need to know whether THEY were the one who inserted it, so they don't
  // double-count a promo code's use or send a duplicate confirmation email
  // for a request that didn't actually change anything.
  private async enrollInCourse(userId: string, courseId: string, paymentIntentId: string | null, amountPaid: number, client: any = this.prisma, grantedViaMembershipId: string | null = null): Promise<boolean> {
    const rowsAffected = await client.$executeRawUnsafe(
      `INSERT INTO lms.course_enrollments (id, user_id, course_id, progress_percentage, enrolled_at, stripe_payment_intent_id, amount_paid, granted_via_membership_id)
       VALUES (gen_random_uuid(), $1, $2, 0, now(), $3, $4::numeric, $5)
       ON CONFLICT (user_id, course_id) DO NOTHING`,
      userId, courseId, paymentIntentId, amountPaid, grantedViaMembershipId
    );
    this.logger.log(`Course enrollment created: user=${userId} course=${courseId}`);
    return rowsAffected > 0;
  }

  // Called after Stripe has already confirmed payment — the student paid
  // for whatever discount was shown at checkout, so a promo code hitting
  // its cap at this point (e.g. lost a redemption race to another buyer)
  // must never block the access they already paid for. Just log it for
  // follow-up instead of letting it fail the webhook.
  private async trackPromoUseAfterPayment(promoId: string, userId?: string) {
    try {
      await this.promoCodes.incrementUsed(promoId, userId);
    } catch (e: any) {
      this.logger.warn(`Promo code ${promoId} usage cap exceeded after payment already succeeded (user=${userId}): ${e.message}`);
    }
  }

  private async enrollInCertification(userId: string, certificationId: string) {
    const certification = await this.prisma.certification.findUniqueOrThrow({
      where: { id: certificationId },
      select: { registration_validity_days: true },
    });
    const now = new Date();
    const expiresAt = new Date(now.getTime() + certification.registration_validity_days * 24 * 60 * 60 * 1000);

    // upsert (not create) — a student whose prior enrollment lapsed into
    // registration_expired or retake_expired pays and registers again on the
    // SAME row (the [user_id, certification_id] unique constraint means
    // there's only ever one enrollment per student per certification).
    const enrollment = await this.prisma.enrollment.upsert({
      where: { user_id_certification_id: { user_id: userId, certification_id: certificationId } },
      create: {
        user_id: userId,
        certification_id: certificationId,
        status: "active",
        enrolled_at: now,
        expires_at: expiresAt,
      },
      update: {
        status: "active",
        enrolled_at: now,
        expires_at: expiresAt,
        completed_at: null,
        paid_retakes: 0, // fresh attempt cycle — see exams/attempt-cycle.ts
      },
    });
    this.logger.log(`Certification enrollment created: user=${userId} cert=${certificationId} enrollment=${enrollment.id}`);
    return enrollment;
  }

  // ─── Webhook ─────────────────────────────────────────────────────────────────

  async handleWebhook(rawBody: Buffer, signature: string) {
    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    let event: Stripe.Event;

    try {
      event = stripeClient.stripe.webhooks.constructEvent(rawBody, signature, stripeClient.webhookSecret);
    } catch {
      throw new BadRequestException("Webhook signature verification failed");
    }

    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        await this.handleCheckoutCompleted(session);
        break;
      }
      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        await this.handleChargeRefunded(charge);
        break;
      }
      case "refund.updated": {
        // Fires when a refund's status changes after creation — most
        // importantly when a pending refund (e.g. a bank-debit refund that
        // takes days to settle) is canceled or fails, which silently leaves
        // our DB saying "refunded" when the customer was never actually
        // paid back and still holds the charge.
        const refund = event.data.object as Stripe.Refund;
        if (refund.status === "canceled" || refund.status === "failed") {
          await this.handleRefundReversed(refund);
        }
        break;
      }
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        // Both mean the customer never completed payment — same "you weren't charged,
        // here's what to do" notification applies to a timed-out session and a
        // delayed payment method (e.g. bank debit) that came back declined.
        const session = event.data.object as Stripe.Checkout.Session;
        await this.handleCheckoutExpired(session);
        break;
      }
      case "invoice.payment_succeeded": {
        // Fires for every successful subscription charge — the first one
        // (right after checkout.session.completed) and every 30-day
        // renewal. This, not checkout.session.completed, is what grants/
        // extends subscription access — see handle*InvoicePaid (each is a
        // no-op if the invoice's checkout_type metadata doesn't match it).
        const invoice = event.data.object as Stripe.Invoice;
        await this.handleLabSandboxInvoicePaid(invoice);
        await this.handleMembershipInvoicePaid(invoice);
        break;
      }
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        await this.handleLabSandboxSubscriptionUpdated(subscription);
        await this.handleMembershipSubscriptionUpdated(subscription);
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        await this.handleLabSandboxSubscriptionDeleted(subscription);
        await this.handleMembershipSubscriptionDeleted(subscription);
        break;
      }
      case "charge.failed":
      case "payment_intent.payment_failed": {
        const obj = event.data.object as Stripe.Charge | Stripe.PaymentIntent;
        this.logger.warn(`${event.type}: ${obj.id} — ${(obj as any).last_payment_error?.message ?? "no reason given"}`);
        break;
      }
      default:
        this.logger.debug(`Unhandled Stripe event type: ${event.type}`);
    }

    return { received: true };
  }

  private async handleCheckoutExpired(session: Stripe.Checkout.Session) {
    const { user_id } = session.metadata || {};
    if (!user_id) return;
    const user = await this.prisma.user.findUnique({
      where: { id: user_id },
      select: { email: true, profile: { select: { first_name: true } } },
    });
    if (!user) return;
    const itemName = session.line_items?.data?.[0]?.description ?? "your purchase";
    this.mail.sendPaymentFailed({
      to: user.email,
      firstName: user.profile?.first_name ?? "there",
      itemName,
    }).catch(() => {});
  }

  private async handleEventCheckoutCompleted(session: Stripe.Checkout.Session) {
    const {
      event_id, guest_name, guest_email, guest_phone, promo_id,
      guest_address_line1, guest_city, guest_state_province, guest_postal_code, guest_country,
      guest_profession, guest_job_title, guest_education, guest_years_experience,
    } = session.metadata || {};
    if (!event_id || !guest_email) return;

    const existing = await this.prisma.eventRegistration.findUnique({
      where: { event_id_email: { event_id, email: guest_email } },
    });
    if (existing?.stripe_checkout_session_id === session.id) {
      this.logger.log(`Webhook idempotency: event session ${session.id} already processed, skipping`);
      return;
    }

    const amount = session.amount_total ? session.amount_total / 100 : 0;
    const paymentIntentId = session.payment_intent as string | undefined;

    // Retrieve Stripe's own hosted receipt URL from the charge, same as the
    // account-based checkout flows, so guests get a real receipt too.
    let receiptUrl: string | null = null;
    const eventWebhookStripeClient = await this.resolveStripe();
    if (paymentIntentId && eventWebhookStripeClient) {
      try {
        const pi = await eventWebhookStripeClient.stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
        const charge = pi.latest_charge as Stripe.Charge | null;
        receiptUrl = charge?.receipt_url ?? null;
      } catch {
        this.logger.warn("Could not retrieve Stripe charge for event registration receipt URL");
      }
    }

    const event = await this.prisma.event.findUnique({ where: { id: event_id } });
    if (!event) return;

    const yearsExperience = guest_years_experience ? parseInt(guest_years_experience, 10) : null;

    await this.prisma.eventRegistration.upsert({
      where: { event_id_email: { event_id, email: guest_email } },
      create: {
        event_id,
        name: guest_name || guest_email,
        email: guest_email,
        phone: guest_phone || null,
        address_line1: guest_address_line1 || null,
        city: guest_city || null,
        state_province: guest_state_province || null,
        postal_code: guest_postal_code || null,
        country: guest_country || null,
        profession: guest_profession || null,
        job_title: guest_job_title || null,
        education: guest_education || null,
        years_experience: yearsExperience,
        status: "registered",
        amount_paid: amount,
        stripe_payment_intent_id: paymentIntentId,
        stripe_checkout_session_id: session.id,
        stripe_receipt_url: receiptUrl,
      },
      update: {
        name: guest_name || guest_email,
        phone: guest_phone || null,
        address_line1: guest_address_line1 || null,
        city: guest_city || null,
        state_province: guest_state_province || null,
        postal_code: guest_postal_code || null,
        country: guest_country || null,
        profession: guest_profession || null,
        job_title: guest_job_title || null,
        education: guest_education || null,
        years_experience: yearsExperience,
        status: "registered",
        amount_paid: amount,
        stripe_payment_intent_id: paymentIntentId,
        stripe_checkout_session_id: session.id,
        stripe_receipt_url: receiptUrl,
      },
    });

    if (promo_id) await this.trackPromoUseAfterPayment(promo_id);

    const opts: Intl.DateTimeFormatOptions = { dateStyle: "long", timeStyle: "short" };
    const eventDate = `${event.start_at.toLocaleString("en-CA", opts)} – ${event.end_at.toLocaleString("en-CA", { timeStyle: "short" })} (${event.timezone})`;

    await this.mail.sendEventRegistrationConfirmed({
      to: guest_email,
      name: guest_name || guest_email,
      eventTitle: event.title,
      eventDate,
      location: event.event_type === "in_person" ? (event.location_address ?? "In person") : "Online",
      meetingLink: event.event_type !== "in_person" ? event.meeting_link ?? undefined : undefined,
      amountPaid: amount,
      currency: event.currency,
      receiptUrl,
    });

    this.logger.log(`Event registration paid & confirmed for ${guest_email} — event ${event_id}`);
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session) {
    const { user_id, checkout_type, certification_id, course_id, program_id, certificate_id, application_id, enrollment_id, promo_id, promo_code, institution_deal_id, organization_id, institution_id, invitation_id } = session.metadata || {};

    // Guest event registration — no user_id, handled entirely separately from
    // the account-based flows below (no Payment record, no affiliate
    // commission; the EventRegistration row itself carries the Stripe IDs).
    if (checkout_type === "event") {
      await this.handleEventCheckoutCompleted(session);
      return;
    }

    // Lab Sandbox is subscription-mode checkout — granting/extending access
    // and recording the Payment happens entirely via invoice.payment_succeeded
    // (which fires for this same first invoice too), not here. Nothing to do.
    if (checkout_type === "lab_sandbox") return;

    // Membership: recurring (monthly/annual) plans are also subscription-mode
    // and fulfilled via invoice.payment_succeeded instead — see
    // handleMembershipCheckoutCompleted's own guard. lifetime/one_time plans
    // ARE fulfilled here, since they're a plain one-time payment-mode session.
    if (checkout_type === "membership") {
      await this.handleMembershipCheckoutCompleted(session);
      return;
    }

    if (!user_id) return;

    // Idempotency guard — skip if this Stripe session was already processed
    const existing = await this.prisma.payment.findFirst({ where: { stripe_checkout_session_id: session.id } });
    if (existing) {
      this.logger.log(`Webhook idempotency: session ${session.id} already processed, skipping`);
      return;
    }

    const amount = session.amount_total ? session.amount_total / 100 : 0;
    const paymentIntentId = session.payment_intent as string | undefined;

    // Retrieve Stripe receipt URL from the charge
    let receiptUrl: string | null = null;
    let chargeId: string | null = null;
    const webhookStripeClient = await this.resolveStripe();
    if (paymentIntentId && webhookStripeClient) {
      try {
        const pi = await webhookStripeClient.stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
        const charge = pi.latest_charge as Stripe.Charge | null;
        receiptUrl = charge?.receipt_url ?? null;
        chargeId = charge?.id ?? null;
      } catch (e) {
        this.logger.warn("Could not retrieve Stripe charge for receipt URL");
      }
    }

    if (checkout_type === "cart") {
      await this.handleCartCheckoutCompleted(session, { userId: user_id, amount, paymentIntentId, receiptUrl, chargeId });
      return;
    }

    let description = "PAII Enrollment";

    if (checkout_type === "course" && course_id) {
      await this.enrollInCourse(user_id, course_id, paymentIntentId!, amount);
      if (promo_id) await this.trackPromoUseAfterPayment(promo_id, user_id);
      const rows = await this.prisma.$queryRawUnsafe<any[]>(`SELECT title FROM lms.courses WHERE id = $1`, course_id);
      description = rows[0] ? `Course: ${rows[0].title}` : "Course Enrollment";
      await this.prisma.cartItem.deleteMany({ where: { user_id, course_id } });

      // No-op for the vast majority of courses (independent-professor or
      // PAII-authored, no institution_id) — only computes/records a split
      // when the course is institution-attributed.
      await this.revenue.recordSaleIfApplicable(course_id, amount, paymentIntentId, session.currency ?? undefined).catch((e) => {
        this.logger.error(`Failed to record revenue share for course ${course_id}: ${e.message}`);
      });

      // Paid acceptance of a professor's course invitation — the invite
      // endpoint couldn't enroll synchronously (unlike the free path), so
      // it deferred to this webhook. Non-critical if the invitation was
      // since deleted or already resolved another way.
      if (invitation_id) {
        const courseEnrollment = await this.prisma.courseEnrollment.findUnique({
          where: { user_id_course_id: { user_id, course_id } },
        });
        await this.prisma.courseInvitation.update({
          where: { id: invitation_id },
          data: { status: "accepted", payment_status: "paid", enrollment_id: courseEnrollment?.id, responded_at: new Date() },
        }).catch(() => {});
      }

    } else if (checkout_type === "certification" && certification_id) {
      await this.recordCertificationPurchase({
        userId: user_id,
        certificationId: certification_id,
        sessionId: session.id,
        paymentIntentId,
        amount,
        promoCode: promo_code,
        institutionDealId: institution_deal_id,
      });

      if (promo_id) await this.trackPromoUseAfterPayment(promo_id, user_id);
      const cert = await this.prisma.certification.findUnique({ where: { id: certification_id } });
      description = cert ? `${cert.acronym} — ${cert.title}` : "Certification Enrollment";
      await this.prisma.cartItem.deleteMany({ where: { user_id, certification_id } });

    } else if (checkout_type === "program" && program_id) {
      const program = await this.prisma.program.findUniqueOrThrow({
        where: { id: program_id },
        include: { courses: { select: { course_id: true } } },
      });
      const accessExpiresAt = program.access_duration_days
        ? new Date(Date.now() + program.access_duration_days * 24 * 60 * 60 * 1000)
        : null;

      // Enrollment in the Program itself and in every one of its courses
      // must land as a unit — a crash partway through this loop used to
      // leave a student with a paid Program enrollment but only some of
      // its courses actually granted, with no retry (Stripe's own webhook
      // idempotency guard above would just skip a redelivery, since the
      // Payment row isn't written until after this whole block succeeds).
      await this.prisma.$transaction(async (tx) => {
        await tx.programEnrollment.upsert({
          where: { user_id_program_id: { user_id, program_id } },
          create: { user_id, program_id, status: "active", stripe_payment_intent_id: paymentIntentId, amount_paid: amount, access_expires_at: accessExpiresAt },
          update: { status: "active", stripe_payment_intent_id: paymentIntentId, amount_paid: amount, access_expires_at: accessExpiresAt },
        });

        // Reuses the same ON CONFLICT DO NOTHING helper every other course
        // purchase goes through — a student who already owns one of these
        // courses (bought separately, or via another program) just keeps
        // their existing enrollment/progress untouched, no duplicate created.
        for (const pc of program.courses) {
          await this.enrollInCourse(user_id, pc.course_id, paymentIntentId ?? null, 0, tx);
        }
      });

      if (promo_id) await this.trackPromoUseAfterPayment(promo_id, user_id);
      description = `Program: ${program.title}`;
      this.logger.log(`Program enrollment created: user=${user_id} program=${program_id}, ${program.courses.length} course(s) granted`);

    } else if (checkout_type === "renewal" && certificate_id) {
      const renewed = await this.certificatesService.renew(certificate_id, user_id, paymentIntentId!, amount);
      description = `Certificate Renewal: ${renewed.certification_acronym} — ${renewed.certification_title}`;

    } else if (checkout_type === "retake" && enrollment_id) {
      const enrollment = await this.prisma.enrollment.update({
        where: { id: enrollment_id },
        data: { paid_retakes: { increment: 1 } },
        include: { certification: { select: { title: true, acronym: true } } },
      });
      description = `Exam Retake: ${enrollment.certification.acronym} — ${enrollment.certification.title}`;
      this.logger.log(`Retake paid for enrollment ${enrollment_id}, paid_retakes now ${enrollment.paid_retakes}`);

    } else if (checkout_type === "reactivation" && enrollment_id) {
      const reactivated = await this.prisma.enrollment.update({
        where: { id: enrollment_id },
        data: { status: "active" },
        include: { certification: { select: { title: true, acronym: true } } },
      });
      description = `Certification Reactivation: ${reactivated.certification.acronym} — ${reactivated.certification.title}`;
      this.logger.log(`Enrollment ${enrollment_id} reactivated via self-pay`);

    } else if (checkout_type === "org_seats" && organization_id) {
      const seats = Number(session.metadata?.seat_count ?? 0);
      await this.prisma.organization.update({
        where: { id: organization_id },
        data: { seats_purchased: { increment: seats } },
      });
      description = `Seat Top-Up: +${seats} seat(s)`;

    } else if (checkout_type === "institution_seats" && institution_id) {
      const seats = Number(session.metadata?.seat_count ?? 0);
      const license = await this.prisma.institutionSeatLicense.upsert({
        where: { institution_id },
        create: { institution_id, seats_purchased: seats },
        update: { seats_purchased: { increment: seats } },
      });
      // Extends from whichever is later — "now" for a fresh/lapsed license,
      // or the existing expiry for a top-up before it's run out — same
      // "never shorten, only extend" rule as the org renewal branch below.
      const base = license.expires_at && license.expires_at > new Date() ? license.expires_at : new Date();
      const next = new Date(base);
      next.setMonth(next.getMonth() + license.renewal_period_months);
      await this.prisma.institutionSeatLicense.update({ where: { institution_id }, data: { expires_at: next } });
      description = `Access Pass: +${seats} seat(s)`;

    } else if (checkout_type === "org_renewal" && organization_id) {
      const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organization_id } });
      const base = org.subscription_expires_at && org.subscription_expires_at > new Date()
        ? org.subscription_expires_at : new Date();
      const next = new Date(base);
      next.setMonth(next.getMonth() + org.renewal_period_months);
      await this.prisma.organization.update({ where: { id: organization_id }, data: { subscription_expires_at: next } });
      description = `Subscription Renewal (${org.renewal_period_months} months)`;

    } else if (application_id) {
      await this.prisma.application.update({
        where: { id: application_id },
        data: {
          status: "payment_submitted",
          stripe_checkout_session_id: session.id,
          stripe_payment_intent_id: paymentIntentId,
          amount_paid: amount || null,
          payment_status: "succeeded",
          paid_at: new Date(),
        },
      });
      const app = await this.prisma.application.findUnique({
        where: { id: application_id },
        include: { certification: { select: { title: true, acronym: true } } },
      });
      description = app?.certification
        ? `${app.certification.acronym} — ${app.certification.title} Exam`
        : "Certification Exam";
      this.logger.log(`Application ${application_id} payment confirmed, now pending_review`);
    }

    // Record payment for history + receipts
    if (amount > 0 && paymentIntentId) {
      await this.prisma.payment.upsert({
        where: { stripe_payment_intent_id: paymentIntentId },
        create: {
          user_id,
          type: checkout_type === "renewal" ? PaymentType.renewal_fee
            : checkout_type === "retake" ? PaymentType.retake_fee
            : checkout_type === "program" ? PaymentType.program
            : checkout_type?.startsWith("org_") ? PaymentType.corporate_bundle
            : checkout_type === "institution_seats" ? PaymentType.institution_seats
            : PaymentType.enrollment,
          status: PaymentStatus.succeeded,
          amount,
          currency: session.currency ?? "usd",
          organization_id: organization_id || undefined,
          institution_id: institution_id || undefined,
          stripe_payment_intent_id: paymentIntentId,
          stripe_checkout_session_id: session.id,
          stripe_charge_id: chargeId,
          stripe_receipt_url: receiptUrl,
          description,
          succeeded_at: new Date(),
        },
        update: {
          status: PaymentStatus.succeeded,
          stripe_charge_id: chargeId,
          stripe_receipt_url: receiptUrl,
          description,
          succeeded_at: new Date(),
        },
      });
      this.logger.log(`Payment record saved for user ${user_id}: ${description}`);

      // Send purchase confirmation email
      const user = await this.prisma.user.findUnique({ where: { id: user_id }, include: { profile: true } });
      if (user) {
        await this.mail.sendPurchaseConfirmation({
          to: user.email,
          firstName: user.profile?.first_name ?? "there",
          itemName: description,
          amount,
          currency: session.currency ?? "usd",
          receiptUrl,
        });

        // Org/institution bulk billing isn't a referral-driven purchase — skip commission wiring.
        if (!checkout_type?.startsWith("org_") && checkout_type !== "institution_seats") {
          await this._handleAffiliateCommission({
            userId: user_id,
            userEmail: user.email,
            certificationId: certification_id || undefined,
            courseId: course_id || undefined,
            promoId: promo_id || undefined,
            promoCode: promo_code || undefined,
            saleAmount: amount,
            paymentIntentId: paymentIntentId || undefined,
            currencyCode: session.currency ?? undefined,
          });
        }
      }
    }
  }

  // checkout.session.completed for a cart session (createCartCheckoutSession):
  // one Stripe payment covering several items. Every item is fulfilled the
  // way its own single-item checkout would be — a course is granted at once,
  // a certification goes to staff review — and each step is safe to run
  // again: if Stripe redelivers the event after a crash partway through
  // (before the Payment row below was written, which is what the
  // session-level guard in handleCheckoutCompleted checks), items already
  // done are skipped rather than granted, counted or credited twice.
  //
  // One Payment row records the whole order (Payment.stripe_payment_intent_id
  // is unique and a cart is one payment intent). Each item's share of the
  // session total — tax included, as the single-item flows record it — is
  // its line amount's proportion of the total, and that share is what the
  // item's affiliate commission and professor revenue split are based on.
  private async handleCartCheckoutCompleted(
    session: Stripe.Checkout.Session,
    ctx: { userId: string; amount: number; paymentIntentId?: string; receiptUrl: string | null; chargeId: string | null },
  ) {
    const { userId, amount, paymentIntentId, receiptUrl, chargeId } = ctx;
    const metadata = (session.metadata || {}) as Record<string, string>;
    const items = this.parseCartItems(metadata);
    const cartPromoCode = metadata.promo_code || undefined;
    const currency = session.currency ?? "usd";

    // Split the charged total across items by their pre-tax line amounts;
    // the last item takes the rounding remainder so shares add up exactly.
    const lineSum = items.reduce((s, i) => s + i.amount, 0);
    let allocated = 0;
    const shares = items.map((item, idx) => {
      if (idx === items.length - 1) return Math.round((amount - allocated) * 100) / 100;
      const share = lineSum > 0 ? Math.round(amount * (item.amount / lineSum) * 100) / 100 : 0;
      allocated += share;
      return share;
    });

    const descriptions: string[] = [];
    const fulfilled: { type: "course" | "certification"; id: string; description: string; amount: number; promoId?: string }[] = [];

    for (const [idx, item] of items.entries()) {
      const share = shares[idx];
      if (item.type === "course") {
        const didEnroll = await this.enrollInCourse(userId, item.id, paymentIntentId ?? null, share);
        if (didEnroll && item.promoId) await this.trackPromoUseAfterPayment(item.promoId, userId);
        const rows = await this.prisma.$queryRawUnsafe<any[]>(`SELECT title FROM lms.courses WHERE id = $1`, item.id);
        const description = rows[0] ? `Course: ${rows[0].title}` : "Course Enrollment";
        await this.prisma.cartItem.deleteMany({ where: { user_id: userId, course_id: item.id } });

        // Recorded once per (payment, course) — a redelivered event finds
        // the split it already wrote. No-op for courses with no professor.
        const alreadySplit = paymentIntentId
          ? await this.prisma.revenueTransaction.findFirst({ where: { stripe_payment_intent_id: paymentIntentId, course_id: item.id } })
          : null;
        if (!alreadySplit) {
          await this.revenue.recordSaleIfApplicable(item.id, share, paymentIntentId, session.currency ?? undefined).catch((e) => {
            this.logger.error(`Failed to record revenue share for course ${item.id}: ${e.message}`);
          });
        }
        descriptions.push(description);
        fulfilled.push({ type: "course", id: item.id, description, amount: share, promoId: item.promoId });
      } else {
        const recordedNow = await this.recordCertificationPurchase({
          userId,
          certificationId: item.id,
          sessionId: session.id,
          paymentIntentId,
          amount: share,
          promoCode: item.promoId ? cartPromoCode : undefined,
          institutionDealId: item.institutionDealId,
          skipIfAlreadyLinked: true,
        });
        if (recordedNow && item.promoId) await this.trackPromoUseAfterPayment(item.promoId, userId);
        const cert = await this.prisma.certification.findUnique({ where: { id: item.id } });
        const description = cert ? `${cert.acronym} — ${cert.title}` : "Certification Enrollment";
        await this.prisma.cartItem.deleteMany({ where: { user_id: userId, certification_id: item.id } });
        descriptions.push(description);
        fulfilled.push({ type: "certification", id: item.id, description, amount: share, promoId: item.promoId });
      }
    }

    if (!(amount > 0 && paymentIntentId)) return;

    const description = descriptions.length === 1 ? descriptions[0] : `Order (${descriptions.length} items): ${descriptions.join("; ")}`;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });

    // Commissions before the Payment row: each is keyed per item (see
    // _handleAffiliateCommission's commissionKey), so a redelivery after a
    // crash here completes the missing ones without duplicating the rest.
    if (user && paymentIntentId) {
      for (const f of fulfilled) {
        await this._handleAffiliateCommission({
          userId,
          userEmail: user.email,
          certificationId: f.type === "certification" ? f.id : undefined,
          courseId: f.type === "course" ? f.id : undefined,
          promoId: f.promoId,
          promoCode: f.promoId ? cartPromoCode : undefined,
          saleAmount: f.amount,
          paymentIntentId,
          currencyCode: session.currency ?? undefined,
          commissionKey: `${paymentIntentId}:${f.type}:${f.id}`,
        });
      }
    }

    await this.prisma.payment.upsert({
      where: { stripe_payment_intent_id: paymentIntentId },
      create: {
        user_id: userId,
        type: PaymentType.enrollment,
        status: PaymentStatus.succeeded,
        amount,
        currency,
        stripe_payment_intent_id: paymentIntentId,
        stripe_checkout_session_id: session.id,
        stripe_charge_id: chargeId,
        stripe_receipt_url: receiptUrl,
        description,
        metadata: { checkout_type: "cart", items: fulfilled.map(({ type, id, description: d, amount: a }) => ({ type, id, description: d, amount: a })) },
        succeeded_at: new Date(),
      },
      update: {
        status: PaymentStatus.succeeded,
        stripe_charge_id: chargeId,
        stripe_receipt_url: receiptUrl,
        description,
        succeeded_at: new Date(),
      },
    });
    this.logger.log(`Cart payment saved for user ${userId}: ${fulfilled.length} item(s), ${amount} ${currency}`);

    if (user) {
      await this.mail.sendPurchaseConfirmation({
        to: user.email,
        firstName: user.profile?.first_name ?? "there",
        itemName: description,
        amount,
        currency,
        receiptUrl,
      });
    }
  }

  private isCartPayment(payment: Payment): boolean {
    return (payment.metadata as any)?.checkout_type === "cart";
  }

  // A paid certification never auto-enrolls: it moves the student's
  // in-flight application to payment_submitted (or opens one) for staff
  // review. Shared by the single certification checkout and the cart.
  // Returns false only when skipIfAlreadyLinked found this session already
  // recorded on the application (nothing was changed).
  private async recordCertificationPurchase(opts: {
    userId: string;
    certificationId: string;
    sessionId: string;
    paymentIntentId?: string;
    amount: number;
    promoCode?: string;
    institutionDealId?: string;
    skipIfAlreadyLinked?: boolean;
  }): Promise<boolean> {
    // Look for any in-flight application — if one exists, NEVER auto-enroll;
    // admin must verify payment and approve separately.
    const existingApp = await this.prisma.application.findFirst({
      where: {
        user_id: opts.userId,
        certification_id: opts.certificationId,
        status: { in: ["pending_payment", "payment_submitted", "pending_review"] },
      },
    });

    // A redelivered cart webhook (after a crash partway through the order)
    // must not touch an application this same session already paid for.
    if (opts.skipIfAlreadyLinked && existingApp?.stripe_checkout_session_id === opts.sessionId) return false;

    if (existingApp) {
      if (existingApp.status === "pending_payment") {
        // Move to payment_submitted with Stripe details
        await this.prisma.application.update({
          where: { id: existingApp.id },
          data: {
            status: "payment_submitted",
            stripe_checkout_session_id: opts.sessionId,
            stripe_payment_intent_id: opts.paymentIntentId,
            amount_paid: opts.amount || null,
            payment_status: "succeeded",
            paid_at: new Date(),
            promo_code: opts.promoCode || null,
            institution_deal_id: opts.institutionDealId || null,
          },
        });
        this.logger.log(`Application ${existingApp.id} payment received, awaiting admin verification`);
      } else {
        // Already at payment_submitted or pending_review — just update Stripe details, don't change status
        await this.prisma.application.update({
          where: { id: existingApp.id },
          data: {
            stripe_checkout_session_id: opts.sessionId,
            stripe_payment_intent_id: opts.paymentIntentId,
            amount_paid: opts.amount || null,
            payment_status: "succeeded",
            paid_at: new Date(),
          },
        });
        this.logger.log(`Application ${existingApp.id} already at ${existingApp.status}, Stripe info updated`);
      }
    } else {
      // No application on file — cart purchase without the /apply form.
      // Create a minimal application at payment_submitted so admin must review
      // before the student is enrolled, matching the standard application flow.
      const cartUser = await this.prisma.user.findUnique({
        where: { id: opts.userId },
        include: { profile: true },
      });
      const fullName = cartUser?.profile
        ? `${cartUser.profile.first_name ?? ""} ${cartUser.profile.last_name ?? ""}`.trim()
        : (cartUser?.email ?? "");
      // upsert, not create — see the matching note in
      // createCertificationCheckoutSession. A create here would hit the
      // [user_id, certification_id] unique constraint for a returning
      // student and fail the webhook after Stripe already charged them.
      const paidAppData = {
        status: "payment_submitted" as const,
        full_name: fullName || cartUser?.email || "",
        email: cartUser?.email ?? "",
        stripe_checkout_session_id: opts.sessionId,
        stripe_payment_intent_id: opts.paymentIntentId ?? null,
        amount_paid: opts.amount || null,
        payment_status: "succeeded" as const,
        paid_at: new Date(),
        promo_code: opts.promoCode || null,
        institution_deal_id: opts.institutionDealId || null,
      };
      await this.prisma.application.upsert({
        where: { user_id_certification_id: { user_id: opts.userId, certification_id: opts.certificationId } },
        create: { user_id: opts.userId, certification_id: opts.certificationId, ...paidAppData },
        update: { ...paidAppData, ...APPLICATION_REVIEW_RESET },
      });
      this.logger.log(`Cart certification purchase by ${opts.userId} for cert ${opts.certificationId} — application created, awaiting admin review`);
    }
    return true;
  }

  // Normalizes an email for same-person detection (lowercase, strip a
  // plus-addressed suffix from the local part) — used only to block a rep
  // from earning commission on their own purchases via an alt address, not
  // as a general identity match.
  private normalizeEmailForSelfCheck(email: string): string {
    const [local, domain] = email.toLowerCase().trim().split("@");
    if (!domain) return email.toLowerCase().trim();
    return `${local.split("+")[0]}@${domain}`;
  }

  private async _handleAffiliateCommission(opts: {
    userId: string;
    userEmail: string;
    certificationId?: string;
    courseId?: string;
    promoId?: string;
    promoCode?: string;
    saleAmount: number;
    paymentIntentId?: string;
    currencyCode?: string;
    // What's stored in AffiliateCommission.stripe_payment_intent_id (a unique
    // column). Defaults to the payment intent itself — one commission per
    // payment. A cart payment covers several items, so each item's
    // commission is stored under "<payment intent>:<type>:<item id>"
    // instead; processRefund finds them all by that prefix, and a key that
    // already exists means this item was credited already (webhook retry).
    commissionKey?: string;
  }) {
    if (opts.saleAmount <= 0) return;

    if (opts.commissionKey) {
      const already = await this.prisma.affiliateCommission.findUnique({ where: { stripe_payment_intent_id: opts.commissionKey } });
      if (already) return;
    }

    // AffiliateCommission has no currency column — like RevenueTransaction,
    // every amount in it (and the admin Commissions page's hardcoded CAD
    // formatter) assumes USD. Convert before computing the commission so a
    // non-USD sale doesn't silently record the wrong sale/commission amount.
    let saleAmountUsd = opts.saleAmount;
    if (opts.currencyCode && opts.currencyCode.toUpperCase() !== "USD") {
      const currency = await this.prisma.currency.findUnique({ where: { code: opts.currencyCode.toUpperCase() } });
      const rate = currency ? Number(currency.fx_rate) : 1;
      if (rate > 0) saleAmountUsd = opts.saleAmount / rate;
    }

    let affiliateProfileId: string | null = null;
    let leadId: string | null = null;

    // Promo code takes priority — it directly influenced the purchase decision
    if (opts.promoId) {
      const promo = await this.prisma.affiliatePromoCode.findUnique({
        where: { id: opts.promoId },
        select: { affiliate_id: true },
      });
      if (promo?.affiliate_id) affiliateProfileId = promo.affiliate_id;
    }

    // Also check for a referral lead — use it regardless of promo (same or
    // different affiliate). Matched by user_id first (the permanent link set
    // at email verification) falling back to email, with NO status filter —
    // a lead that already converted once must still match on every future
    // purchase, otherwise the referring rep only ever gets paid on the
    // customer's first sale.
    const lead = await this.prisma.affiliateLead.findFirst({
      where: { OR: [{ user_id: opts.userId }, { email: opts.userEmail }] },
      orderBy: { created_at: "desc" },
    });
    if (lead) {
      leadId = lead.id;
      // Only use lead's affiliate if no promo code affiliate was found
      if (!affiliateProfileId) affiliateProfileId = lead.affiliate_id;
    }

    if (!affiliateProfileId) return;

    // Get base commission rate + status + owner email from affiliate profile
    const affiliateProfile = await this.prisma.affiliateProfile.findUnique({
      where: { id: affiliateProfileId },
      select: { commission_rate: true, status: true, user: { select: { email: true } } },
    });
    if (!affiliateProfile) return;

    // A suspended/pending rep's old links or promo codes shouldn't keep
    // generating payable commissions.
    if (affiliateProfile.status !== "approved") {
      this.logger.warn(`Skipped commission for affiliate=${affiliateProfileId}: profile status is ${affiliateProfile.status}, not approved`);
      return;
    }

    // Self-referral guard — a rep buying under their own (possibly
    // plus-addressed) alt account shouldn't earn commission on themselves.
    if (this.normalizeEmailForSelfCheck(affiliateProfile.user.email) === this.normalizeEmailForSelfCheck(opts.userEmail)) {
      this.logger.warn(`Skipped commission for affiliate=${affiliateProfileId}: purchaser email matches the affiliate's own account (self-referral)`);
      return;
    }

    let commissionRate = Number(affiliateProfile.commission_rate);

    // Check for per-product commission override
    const assignment = await this.prisma.affiliateProductAssignment.findFirst({
      where: {
        affiliate_id: affiliateProfileId,
        ...(opts.certificationId ? { certification_id: opts.certificationId } : {}),
        ...(opts.courseId ? { course_id: opts.courseId } : {}),
      },
      select: { commission_override: true },
    });
    if (assignment?.commission_override != null) {
      commissionRate = Number(assignment.commission_override);
    }

    const commissionAmount = Math.round(saleAmountUsd * commissionRate) / 100;

    await this.prisma.affiliateCommission.create({
      data: {
        affiliate_id: affiliateProfileId,
        user_id: opts.userId,
        lead_id: leadId,
        certification_id: opts.certificationId ?? null,
        course_id: opts.courseId ?? null,
        sale_amount: saleAmountUsd,
        amount: commissionAmount,
        commission_rate: commissionRate,
        promo_code: opts.promoCode ?? null,
        stripe_payment_intent_id: opts.commissionKey ?? opts.paymentIntentId ?? null,
        status: "pending" as any,
      },
    });

    // Advance lead status to purchased (informational — no longer gates
    // future commission lookups, see the query above)
    if (leadId) {
      await this.prisma.affiliateLead.update({
        where: { id: leadId },
        data: { status: "purchased" as any },
      });
    }

    // Advance the matching invite to converted
    if (lead) {
      await this.prisma.affiliateInvite.updateMany({
        where: { affiliate_id: affiliateProfileId, email: opts.userEmail, status: { in: ["pending" as any, "registered" as any] } },
        data: { status: "converted" as any },
      });
    }

    this.logger.log(
      `Affiliate commission: affiliate=${affiliateProfileId} sale=${saleAmountUsd} rate=${commissionRate}% commission=${commissionAmount}`,
    );

    const affiliateUser = await this.prisma.user.findUnique({
      where: { id: (await this.prisma.affiliateProfile.findUnique({ where: { id: affiliateProfileId }, select: { user_id: true } }))?.user_id },
      select: { email: true, profile: { select: { first_name: true } } },
    });
    const product = opts.certificationId
      ? await this.prisma.certification.findUnique({ where: { id: opts.certificationId }, select: { title: true } })
      : opts.courseId
        ? await this.prisma.course.findUnique({ where: { id: opts.courseId }, select: { title: true } })
        : null;
    if (affiliateUser) {
      this.mail.sendAffiliateCommissionEarned({
        to: affiliateUser.email, firstName: affiliateUser.profile?.first_name ?? "there",
        amount: commissionAmount, itemName: product?.title ?? "a PAII product",
      }).catch(() => {});
    }
  }

  async issueRefund(paymentIntentId: string) {
    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    return stripeClient.stripe.refunds.create({ payment_intent: paymentIntentId, reason: "requested_by_customer" });
  }

  async getMyPayments(userId: string) {
    return this.prisma.payment.findMany({ where: { user_id: userId }, orderBy: { created_at: "desc" } });
  }

  async getMyOrders(userId: string) {
    const [payments, freeCourses, freeCerts] = await Promise.all([
      this.prisma.payment.findMany({
        where: { user_id: userId },
        orderBy: { created_at: "desc" },
      }),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT ce.id, ce.enrolled_at AS date, c.title AS description, 'course' AS item_type
        FROM lms.course_enrollments ce
        JOIN lms.courses c ON c.id = ce.course_id
        WHERE ce.user_id = $1
          AND ce.stripe_payment_intent_id IS NULL
      `, userId),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT e.id, e.enrolled_at AS date,
               c.title || ' (' || c.acronym || ')' AS description,
               'certification' AS item_type
        FROM lms.enrollments e
        JOIN lms.certifications c ON c.id = e.certification_id
        WHERE e.user_id = $1
          AND NOT EXISTS (
            SELECT 1 FROM lms.payments p
            WHERE p.user_id = e.user_id
              AND p.created_at BETWEEN e.enrolled_at - INTERVAL '5 minutes'
                                   AND e.enrolled_at + INTERVAL '5 minutes'
          )
      `, userId),
    ]);

    const orders: any[] = [
      ...payments.map(p => ({
        id: p.id,
        description: p.description ?? "Payment",
        amount: Number(p.amount),
        currency: p.currency,
        status: p.status,
        date: p.succeeded_at ?? p.created_at,
        stripe_receipt_url: p.stripe_receipt_url,
        invoice_number: p.invoice_number,
        receipt_number: p.receipt_number,
        source: "payment",
      })),
      ...freeCourses.map((e: any) => ({
        id: e.id,
        description: String(e.description),
        amount: 0,
        currency: "usd",
        status: "succeeded",
        date: e.date,
        stripe_receipt_url: null,
        source: "free",
      })),
      ...freeCerts.map((e: any) => ({
        id: e.id,
        description: String(e.description),
        amount: 0,
        currency: "usd",
        status: "succeeded",
        date: e.date,
        stripe_receipt_url: null,
        source: "free",
      })),
    ];

    return orders.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  // Deterministic so the same payment always gets the same document numbers
  // even though they're generated lazily on first view rather than at
  // webhook time (needed to backfill historical payments that predate this
  // feature, without a sequential-counter table).
  private deriveDocumentNumbers(paymentId: string, createdAt: Date) {
    const hash = createHash("sha256").update(paymentId).digest("hex");
    let digits = "";
    for (const c of hash) {
      if (digits.length >= 12) break;
      if (c >= "0" && c <= "9") digits += c;
    }
    while (digits.length < 12) digits += "0";
    const receipt_number = `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8, 12)}`;
    const ymd = createdAt.toISOString().slice(0, 10).replace(/-/g, "");
    const invoice_number = `PAII-${ymd}-${hash.slice(0, 6).toUpperCase()}`;
    return { invoice_number, receipt_number };
  }

  async getOrderDetail(userId: string, paymentId: string) {
    const payment = await this.prisma.payment.findFirst({ where: { id: paymentId, user_id: userId } });
    if (!payment) throw new NotFoundException("Order not found");
    return this.buildOrderDocument(payment);
  }

  // Admin counterpart — same document, but any payment regardless of who
  // it belongs to (used by the admin Payments table's Invoice/Receipt links).
  async adminGetOrderDetail(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException("Payment not found");
    return this.buildOrderDocument(payment);
  }

  private async buildOrderDocument(payment: Payment) {
    let { invoice_number, receipt_number } = payment;
    if (!invoice_number || !receipt_number) {
      const derived = this.deriveDocumentNumbers(payment.id, payment.created_at);
      invoice_number = invoice_number ?? derived.invoice_number;
      receipt_number = receipt_number ?? derived.receipt_number;
      await this.prisma.payment.update({ where: { id: payment.id }, data: { invoice_number, receipt_number } });
    }

    const [user, billing] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: payment.user_id }, include: { profile: true } }),
      this.settings.getAll(),
    ]);

    const addresses = Array.isArray(user?.profile?.addresses) ? (user!.profile!.addresses as any[]) : [];
    const primaryAddress = addresses[0] ?? null;

    const amount = Number(payment.amount);
    const taxAmount = payment.tax_amount != null ? Number(payment.tax_amount) : 0;
    const subtotal = amount - taxAmount;

    return {
      id: payment.id,
      invoice_number,
      receipt_number,
      description: payment.description ?? "Payment",
      currency: payment.currency,
      status: payment.status,
      date: payment.succeeded_at ?? payment.created_at,
      subtotal,
      tax_label: payment.tax_label,
      tax_amount: taxAmount,
      amount,
      card_brand: payment.card_brand,
      card_last4: payment.card_last4,
      stripe_receipt_url: payment.stripe_receipt_url,
      bill_to: {
        name: user?.profile ? `${user.profile.first_name} ${user.profile.last_name}`.trim() : (user?.email ?? ""),
        email: user?.email ?? "",
        address: primaryAddress
          ? {
              line1: primaryAddress.line1 ?? "",
              line2: primaryAddress.line2 ?? "",
              city: primaryAddress.city ?? "",
              state: primaryAddress.state ?? "",
              zip: primaryAddress.zip ?? "",
              country: primaryAddress.country ?? "",
            }
          : null,
      },
      company: {
        name: billing.billing_company_name || "Professional Artificial Intelligence Institute (PAII)",
        support_email: billing.billing_support_email || "info@paii.ca",
        address: billing.billing_company_address || "",
        tax_id: billing.billing_tax_id || "",
        // The actual uploaded logo (Settings → General) takes priority — it's
        // what the student sees everywhere else in the product. The
        // certificate-specific override only wins if no general logo was
        // ever uploaded.
        logo_url: billing.site_logo_url || billing.certificate_logo_url || "",
      },
    };
  }

  async createBillingPortalSession(userId: string) {
    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    const { stripe } = stripeClient;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");

    const frontendUrl = this.config.get("frontendUrl");

    // Find or create Stripe customer by email
    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    let customerId: string;
    if (customers.data.length > 0) {
      customerId = customers.data[0].id;
    } else {
      const customer = await stripe.customers.create({ email: user.email });
      customerId = customer.id;
    }

    try {
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: `${frontendUrl}/profile?tab=payment`,
      });
      return { portal_url: session.url };
    } catch (err) { this.stripeError(err); }
  }

  // ── Admin ────────────────────────────────────────────────────────────────────

  async adminList(query: { page?: string; limit?: string; status?: string; type?: string; search?: string }) {
    const page  = Math.max(1, Number(query.page)  || 1);
    const limit = Math.min(100, Number(query.limit) || 20);
    const skip  = (page - 1) * limit;

    const where: any = {};
    if (query.status) where.status = query.status;
    if (query.type)   where.type   = query.type;
    if (query.search) {
      where.OR = [
        { description: { contains: query.search, mode: "insensitive" } },
        { stripe_payment_intent_id: { contains: query.search } },
        { user: { email: { contains: query.search, mode: "insensitive" } } },
      ];
    }

    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        include: {
          user: { select: { id: true, email: true, profile: { select: { first_name: true, last_name: true } } } },
        },
        orderBy: { created_at: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.payment.count({ where }),
    ]);

    return { data: payments, total, page, limit, pages: Math.ceil(total / limit) };
  }

  // Payment.amount is stored in whatever currency the checkout actually
  // happened in (Payment.currency, lowercase Stripe code) — summing it
  // across rows without converting mixes currencies into one meaningless
  // number. Every total below is converted to USD using each currency's
  // CURRENT fx_rate (same approximation already used for revenue-share and
  // affiliate-commission conversion — no historical rate is stored per
  // payment, so this is the best available reading, not a new inaccuracy).
  private async usdPerCurrency(): Promise<Map<string, number>> {
    const currencies = await this.prisma.currency.findMany();
    const map = new Map<string, number>();
    for (const c of currencies) map.set(c.code.toUpperCase(), Number(c.fx_rate) || 1);
    return map;
  }

  private toUsd(amount: number, currency: string | null | undefined, rates: Map<string, number>): number {
    const rate = rates.get((currency ?? "USD").toUpperCase()) ?? 1;
    return rate > 0 ? amount / rate : amount;
  }

  async adminStats() {
    const [byStatusCurrency, byTypeCurrency, monthlyByCurrency, rates] = await Promise.all([
      this.prisma.payment.groupBy({
        by: ["status", "currency"],
        _count: { id: true },
        _sum: { amount: true },
      }),
      this.prisma.payment.groupBy({
        by: ["type", "currency"],
        _count: { id: true },
        _sum: { amount: true },
        where: { status: PaymentStatus.succeeded },
      }),
      this.prisma.$queryRawUnsafe<{ month: string; currency: string; count: string; revenue: string }[]>(`
        SELECT
          TO_CHAR(succeeded_at, 'YYYY-MM') AS month,
          currency,
          COUNT(*)::text                   AS count,
          COALESCE(SUM(amount), 0)::text   AS revenue
        FROM lms.payments
        WHERE status = 'succeeded'
          AND succeeded_at >= NOW() - INTERVAL '12 months'
        GROUP BY month, currency
        ORDER BY month
      `),
      this.usdPerCurrency(),
    ]);

    const byStatus = new Map<string, { status: string; _count: { id: number }; _sum: { amount: number } }>();
    for (const r of byStatusCurrency) {
      const entry = byStatus.get(r.status) ?? { status: r.status, _count: { id: 0 }, _sum: { amount: 0 } };
      entry._count.id += r._count.id;
      entry._sum.amount += this.toUsd(Number(r._sum.amount ?? 0), r.currency, rates);
      byStatus.set(r.status, entry);
    }

    const byType = new Map<string, { type: string; _count: { id: number }; _sum: { amount: number } }>();
    for (const r of byTypeCurrency) {
      const entry = byType.get(r.type) ?? { type: r.type, _count: { id: 0 }, _sum: { amount: 0 } };
      entry._count.id += r._count.id;
      entry._sum.amount += this.toUsd(Number(r._sum.amount ?? 0), r.currency, rates);
      byType.set(r.type, entry);
    }

    const monthly = new Map<string, { month: string; count: number; revenue: number }>();
    for (const r of monthlyByCurrency) {
      const entry = monthly.get(r.month) ?? { month: r.month, count: 0, revenue: 0 };
      entry.count += Number(r.count);
      entry.revenue += this.toUsd(Number(r.revenue), r.currency, rates);
      monthly.set(r.month, entry);
    }

    const totalRevenue = [...byStatus.values()].find((s) => s.status === PaymentStatus.succeeded)?._sum.amount ?? 0;

    return {
      total_revenue: totalRevenue,
      by_status: [...byStatus.values()],
      by_type: [...byType.values()],
      monthly: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month)),
    };
  }

  async adminRefund(paymentId: string, reason?: string, actorUserId?: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException("Payment not found");
    if (payment.status !== PaymentStatus.succeeded)
      throw new BadRequestException("Only succeeded payments can be refunded");
    if (!payment.stripe_payment_intent_id)
      throw new BadRequestException("No Stripe payment intent linked to this payment");

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    const refund = await stripeClient.stripe.refunds.create({
      payment_intent: payment.stripe_payment_intent_id,
      reason: (reason as any) ?? "requested_by_customer",
    });

    // entity_id deliberately points at the PAYER's user id (not the Payment
    // row's own id) so the admin "User 360° Profile" Admin History tab can
    // find every student-affecting action with one entity_type:"User" query.
    await this.auditLog.log({
      userId: actorUserId, action: "payment.refunded", entityType: "User", entityId: payment.user_id,
      oldValue: { payment_id: payment.id, amount: payment.amount.toString() }, newValue: { reason },
    });

    return this.processRefund(payment, {
      refundId: refund.id,
      refundedAmount: Number(payment.amount),
      fullyRefunded: true,
      reason,
    });
  }

  // A refund can reach us two ways: an admin clicking "Issue Refund" here
  // (which calls Stripe itself, above), or someone refunding directly from
  // the Stripe dashboard — which never touches our API at all and only
  // shows up as a `charge.refunded` webhook event (see handleChargeRefunded
  // below). Both paths converge here so the DB update, commission void,
  // access revocation, and student email happen exactly once either way.
  private async processRefund(
    payment: Payment,
    opts: { refundId: string; refundedAmount: number; fullyRefunded: boolean; reason?: string },
  ) {
    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: opts.fullyRefunded ? PaymentStatus.refunded : PaymentStatus.partially_refunded,
        stripe_refund_id: opts.refundId,
        refund_amount: opts.refundedAmount,
        refunded_at: new Date(),
      },
    });

    // Void any commission this payment generated — a refunded sale
    // shouldn't leave the referring rep with a payable/paid commission.
    // A cart payment's commissions are stored one per item under
    // "<payment intent>:<type>:<item id>" (see _handleAffiliateCommission).
    const commissions = this.isCartPayment(payment)
      ? await this.prisma.affiliateCommission.findMany({
          where: { stripe_payment_intent_id: { startsWith: `${payment.stripe_payment_intent_id!}:` } },
        })
      : [await this.prisma.affiliateCommission.findUnique({
          where: { stripe_payment_intent_id: payment.stripe_payment_intent_id! },
        })];
    for (const commission of commissions) {
      if (!commission || commission.status === "voided") continue;
      await this.prisma.affiliateCommission.update({
        where: { id: commission.id },
        data: {
          status: "voided",
          voided_at: new Date(),
          void_reason: opts.reason ? `Payment refunded: ${opts.reason}` : "Payment refunded",
        },
      });
      this.logger.log(`Voided commission ${commission.id} — underlying payment ${payment.id} was refunded`);
    }

    // Revoke whatever access this payment granted, then let the student know.
    // Best-effort: a failure here must not undo the Stripe refund that
    // already happened, so errors are logged rather than thrown. Only a
    // *full* refund revokes access — a partial refund (e.g. a goodwill
    // partial credit) shouldn't silently take away something the student
    // still partly paid for.
    let itemName = payment.description ?? "your purchase";
    let accessRevoked = false;
    if (opts.fullyRefunded) {
      try {
        const result = await this.revokeAccessForRefund(payment);
        itemName = result.itemName;
        accessRevoked = result.accessRevoked;
      } catch (e: any) {
        this.logger.error(`Refund ${payment.id}: failed to revoke access — ${e.message}`);
      }
    }

    const user = await this.prisma.user.findUnique({ where: { id: payment.user_id }, include: { profile: true } });
    if (user) {
      this.mail.sendRefundConfirmation({
        to: user.email,
        firstName: user.profile?.first_name ?? "there",
        itemName,
        amount: opts.refundedAmount,
        currency: payment.currency,
        accessRevoked,
      }).catch(() => {});
    }

    return updated;
  }

  // Handles a refund issued directly from the Stripe dashboard (or any
  // non-admin-panel source) — the charge is already refunded on Stripe's
  // side by the time this fires, so unlike adminRefund this never calls
  // stripe.refunds.create(), only mirrors the result into our DB.
  private async handleChargeRefunded(charge: Stripe.Charge) {
    const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
    if (!paymentIntentId) {
      this.logger.warn(`charge.refunded ${charge.id} has no payment_intent, nothing to reconcile`);
      return;
    }

    const payment = await this.prisma.payment.findUnique({ where: { stripe_payment_intent_id: paymentIntentId } });
    if (!payment) {
      this.logger.warn(`charge.refunded ${charge.id}: no Payment row for payment_intent ${paymentIntentId}`);
      return;
    }

    const latestRefund = charge.refunds?.data?.[0];
    const refundId = latestRefund?.id ?? charge.id;

    // Idempotency — Stripe can redeliver the same webhook event.
    if (payment.stripe_refund_id === refundId || payment.status === PaymentStatus.refunded) {
      this.logger.log(`charge.refunded ${charge.id}: payment ${payment.id} already reconciled, skipping`);
      return;
    }

    const refundedAmount = charge.amount_refunded / 100;
    const fullyRefunded = charge.refunded === true;
    this.logger.log(`Charge refunded outside the admin panel: ${charge.id} → payment ${payment.id}, ${fullyRefunded ? "full" : "partial"} refund of ${refundedAmount} ${payment.currency}`);

    await this.processRefund(payment, {
      refundId,
      refundedAmount,
      fullyRefunded,
      reason: latestRefund?.reason ?? undefined,
    });
  }

  // The inverse of handleChargeRefunded — a refund that already succeeded
  // (and was synced into our DB) later gets canceled or fails on Stripe's
  // side, e.g. a bank-debit refund pending for days that the merchant
  // cancels before it settles. Reverts the Payment row and, where it's
  // safely reversible, restores what was revoked.
  private async handleRefundReversed(refund: Stripe.Refund) {
    const payment = await this.prisma.payment.findFirst({ where: { stripe_refund_id: refund.id } });
    if (!payment) {
      this.logger.warn(`refund.updated (${refund.status}) ${refund.id}: no Payment row references this refund, nothing to reconcile`);
      return;
    }
    if (payment.status === PaymentStatus.succeeded) {
      this.logger.log(`refund.updated (${refund.status}) ${refund.id}: payment ${payment.id} already back to succeeded, skipping`);
      return;
    }

    await this.prisma.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.succeeded, refund_amount: null, refunded_at: null, stripe_refund_id: null },
    });
    this.logger.log(`Refund ${refund.status} on Stripe: payment ${payment.id} reverted to succeeded`);

    try {
      await this.restoreAccessAfterReversedRefund(payment);
    } catch (e: any) {
      this.logger.error(`Refund ${refund.status} ${refund.id}: failed to restore access for payment ${payment.id} — ${e.message}`);
    }
  }

  private async restoreApplicationAfterReversedRefund(payment: Payment, application: { id: string; status: string }) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { application_id: application.id },
      include: { certificate: true },
    });
    if (enrollment) {
      if (enrollment.status === "suspended") {
        await this.prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "active" } });
      }
      if (enrollment.certificate?.status === "revoked" && enrollment.certificate.revocation_reason === "Payment refunded") {
        await this.prisma.certificate.update({
          where: { id: enrollment.certificate.id },
          data: { status: "active", revoked_at: null, revocation_reason: null },
        });
      }
      this.logger.log(`Restored access for payment ${payment.id}: enrollment ${enrollment.id}`);
      return;
    }
    if (application.status === "rejected") {
      await this.prisma.application.update({ where: { id: application.id }, data: { status: "pending_review" } });
      this.logger.log(`Restored access for payment ${payment.id}: application ${application.id} back to pending_review`);
    }
  }

  // Cart counterpart of the above: every certification application in the
  // order is restored; removed course enrollments can't be (their lesson
  // progress is gone), so those only log for a manual re-enroll.
  private async restoreCartAccessAfterReversedRefund(payment: Payment) {
    const pi = payment.stripe_payment_intent_id!;
    const applications = await this.prisma.application.findMany({ where: { stripe_payment_intent_id: pi } });
    for (const application of applications) {
      await this.restoreApplicationAfterReversedRefund(payment, application);
    }
    const items: { type?: string; id?: string }[] = Array.isArray((payment.metadata as any)?.items) ? (payment.metadata as any).items : [];
    const courseIds = items.filter((i) => i.type === "course" && i.id).map((i) => i.id!);
    if (courseIds.length) {
      const still = await this.prisma.courseEnrollment.findMany({ where: { stripe_payment_intent_id: pi } });
      const missing = courseIds.length - still.length;
      if (missing > 0) {
        this.logger.warn(`Payment ${payment.id}: ${missing} course enrollment(s) from this cart order were removed by the earlier refund and cannot be restored automatically (lesson progress is gone) — re-enroll the student manually if needed`);
      }
    }
  }

  // Best-effort inverse of revokeAccessForRefund. Un-suspends enrollments
  // and un-revokes certificates that this exact payment's refund had
  // touched — matched by the "Payment refunded" revocation_reason so a
  // certificate revoked for an unrelated reason (e.g. academic integrity)
  // is never accidentally reactivated. A deleted CourseEnrollment cannot be
  // restored (its lesson progress is gone), so that case only logs.
  private async restoreAccessAfterReversedRefund(payment: Payment) {
    const pi = payment.stripe_payment_intent_id;
    if (!pi) return;
    if (this.isCartPayment(payment)) return this.restoreCartAccessAfterReversedRefund(payment);

    const application = await this.prisma.application.findFirst({ where: { stripe_payment_intent_id: pi } });
    if (application) {
      await this.restoreApplicationAfterReversedRefund(payment, application);
      return;
    }

    const courseEnrollment = await this.prisma.courseEnrollment.findFirst({ where: { stripe_payment_intent_id: pi } });
    if (!courseEnrollment) {
      this.logger.warn(`Payment ${payment.id}: its course enrollment was already removed by the earlier refund and cannot be restored automatically (lesson progress is gone) — re-enroll the student manually if needed`);
    }
    // If it's still there, nothing was ever revoked for a course purchase
    // (course access has no status field to suspend), so there's nothing to restore.

    const programEnrollment = await this.prisma.programEnrollment.findFirst({ where: { stripe_payment_intent_id: pi } });
    if (programEnrollment?.status === "suspended") {
      await this.prisma.programEnrollment.update({ where: { id: programEnrollment.id }, data: { status: "active" } });
      this.logger.log(`Restored access for payment ${payment.id}: program enrollment ${programEnrollment.id}`);
    }
  }

  // Certification purchase — Application → Enrollment → Certificate.
  // Returns the item's name for the refund email.
  private async revokeApplicationForRefund(payment: Payment, application: { id: string; status: string; certification_id: string }): Promise<string> {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { application_id: application.id },
      include: { certification: true, certificate: true },
    });
    if (enrollment) {
      // Both writes must land together — a crash between them used to be
      // able to leave a refunded purchase with an active, verifiable
      // certificate (enrollment suspended, revoke never ran).
      await this.prisma.$transaction(async (tx) => {
        if (enrollment.status !== "suspended") {
          await tx.enrollment.update({ where: { id: enrollment.id }, data: { status: "suspended" } });
        }
        if (enrollment.certificate && enrollment.certificate.status === "active") {
          await tx.certificate.update({
            where: { id: enrollment.certificate!.id },
            data: { status: "revoked", revoked_at: new Date(), revocation_reason: "Payment refunded" },
          });
        }
      });
      this.logger.log(`Refund ${payment.id}: suspended enrollment ${enrollment.id}${enrollment.certificate ? " and revoked its certificate" : ""}`);
      return `${enrollment.certification.acronym} — ${enrollment.certification.title}`;
    }
    // No enrollment yet (application never got past review) — just close out the application.
    if (!["rejected", "withdrawn"].includes(application.status)) {
      await this.prisma.application.update({ where: { id: application.id }, data: { status: "rejected" } });
    }
    const cert = await this.prisma.certification.findUnique({ where: { id: application.certification_id } });
    this.logger.log(`Refund ${payment.id}: rejected application ${application.id} (no enrollment existed yet)`);
    return cert ? `${cert.acronym} — ${cert.title}` : "your certification application";
  }

  // A refunded cart payment covers several items: revoke every one this
  // payment granted (all share its payment intent), using the same rules as
  // a single-item refund for each.
  private async revokeCartAccessForRefund(payment: Payment): Promise<{ itemName: string; accessRevoked: boolean }> {
    const pi = payment.stripe_payment_intent_id!;
    const applications = await this.prisma.application.findMany({ where: { stripe_payment_intent_id: pi } });
    for (const application of applications) {
      await this.revokeApplicationForRefund(payment, application);
    }
    const courseEnrollments = await this.prisma.courseEnrollment.findMany({ where: { stripe_payment_intent_id: pi } });
    for (const ce of courseEnrollments) {
      await this.prisma.courseEnrollment.delete({ where: { id: ce.id } });
      this.logger.log(`Refund ${payment.id}: removed course enrollment ${ce.id} (cart order)`);
    }
    return {
      itemName: payment.description ?? "your order",
      accessRevoked: applications.length + courseEnrollments.length > 0,
    };
  }

  // Looks up whatever the payment granted (by stripe_payment_intent_id,
  // the only reliable join key stored across these entities — see
  // handleCheckoutCompleted) and revokes it. Returns a human-readable item
  // name for the refund email even when nothing could be auto-revoked.
  private async revokeAccessForRefund(payment: Payment): Promise<{ itemName: string; accessRevoked: boolean }> {
    if (this.isCartPayment(payment)) return this.revokeCartAccessForRefund(payment);
    const pi = payment.stripe_payment_intent_id!;

    // Certification purchase — Application → Enrollment → Certificate
    const application = await this.prisma.application.findFirst({ where: { stripe_payment_intent_id: pi } });
    if (application) {
      return { itemName: await this.revokeApplicationForRefund(payment, application), accessRevoked: true };
    }

    // Course purchase — CourseEnrollment (no status field on this model, so
    // "revoked" means removing the row; cascades to its lesson_progress and
    // assignment_submissions, mirroring the existing academic-integrity
    // reset flow in CertificatesService.resetToStep).
    const courseEnrollment = await this.prisma.courseEnrollment.findFirst({
      where: { stripe_payment_intent_id: pi },
      include: { course: true },
    });
    if (courseEnrollment) {
      const title = courseEnrollment.course.title;
      await this.prisma.courseEnrollment.delete({ where: { id: courseEnrollment.id } });
      this.logger.log(`Refund ${payment.id}: removed course enrollment ${courseEnrollment.id} (${title})`);
      return { itemName: title, accessRevoked: true };
    }

    // Program purchase — ProgramEnrollment
    const programEnrollment = await this.prisma.programEnrollment.findFirst({
      where: { stripe_payment_intent_id: pi },
      include: { program: true },
    });
    if (programEnrollment) {
      if (programEnrollment.status !== "suspended") {
        await this.prisma.programEnrollment.update({ where: { id: programEnrollment.id }, data: { status: "suspended" } });
      }
      this.logger.log(`Refund ${payment.id}: suspended program enrollment ${programEnrollment.id}`);
      return { itemName: `Program: ${programEnrollment.program.title}`, accessRevoked: true };
    }

    // Certificate renewal — no automatic reversal (rolling back the expiry
    // date correctly needs to know what it was before renewal, which isn't
    // stored); flag for manual review instead of guessing.
    const renewedCert = await this.prisma.certificate.findFirst({ where: { renewal_stripe_payment_intent_id: pi } });
    if (renewedCert) {
      this.logger.warn(`Refund ${payment.id}: certificate ${renewedCert.id} was renewed by this payment — renewal was NOT auto-reverted, review its expiry date manually`);
      return { itemName: `${renewedCert.certification_acronym} certificate renewal`, accessRevoked: false };
    }

    // Retake fee — Enrollment.paid_retakes was incremented directly with no
    // stripe_payment_intent_id stored back on the row, so there's no
    // reliable join key back to which enrollment gained the retake.
    if (payment.type === PaymentType.retake_fee) {
      this.logger.warn(`Refund ${payment.id}: retake fee — no reliable link back to the enrollment, paid_retakes was NOT auto-decremented, review manually`);
      return { itemName: payment.description ?? "exam retake", accessRevoked: false };
    }

    this.logger.warn(`Refund ${payment.id}: could not find any enrollment/application/course/program row to revoke — nothing auto-revoked`);
    return { itemName: payment.description ?? "your purchase", accessRevoked: false };
  }
}
