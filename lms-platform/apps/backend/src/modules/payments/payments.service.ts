import { Injectable, Logger, NotFoundException, BadRequestException, ForbiddenException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "crypto";
import Stripe from "stripe";
import { PaymentType, PaymentStatus, Payment, Package, Role } from "@prisma/client";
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
    this.logger.error("Stripe error:", msg);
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
  private startCheckout(stripe: Stripe, params: Stripe.Checkout.SessionCreateParams) {
    return stripe.checkout.sessions.create({
      ...params,
      managed_payments: { enabled: false },
    } as unknown as Stripe.Checkout.SessionCreateParams);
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

  async createCourseCheckoutSession(userId: string, courseId: string, promoCode?: string, extraMetadata?: Record<string, string>, role?: Role, currency?: string) {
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

    // Check not already enrolled
    const existing = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT id FROM lms.course_enrollments WHERE user_id = $1 AND course_id = $2`, userId, courseId
    );
    if (existing.length) throw new BadRequestException("You are already enrolled in this course");

    await this.prepCourses.assertPrerequisitesMet(userId, courseId);

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    const basePrice = Number(course.price);
    let price = basePrice;
    let promoId: string | undefined;
    let promoDiscount = 0;

    if (promoCode && price > 0) {
      const result = await this.promoCodes.validate(promoCode, price, { courseId, userId });
      if (!result.valid) throw new BadRequestException(result.message);
      promoDiscount = result.discount_amount;
      promoId = result.promo_id;
    }

    // Member discount (from holding a certification) vs. the promo code —
    // whichever gives the bigger discount wins; they never stack. If the
    // promo code loses out, it's simply not applied (not consumed/counted).
    const memberDiscountInfo = basePrice > 0 ? await this.prepCourses.getMemberDiscount(userId) : { percentage: 0, certification: null };
    const memberDiscount = basePrice * memberDiscountInfo.percentage / 100;

    if (memberDiscount > promoDiscount) {
      price = Math.max(0, basePrice - memberDiscount);
      promoId = undefined;
      promoDiscount = 0;
    } else {
      price = Math.max(0, basePrice - promoDiscount);
    }

    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/cart/success?session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${frontendUrl}/tools?checkout=cancelled`;

    // If price is 0 after discount, enroll directly without Stripe
    if (price <= 0) {
      // Consume the promo slot BEFORE granting access — incrementUsed()'s
      // atomic cap check means a code that's already hit its max_uses
      // throws here and nothing is granted, closing the window where many
      // concurrent free "purchases" could all ride a single-use code at
      // once. Ordering this after enrollment (as before) only protected
      // the used_count column, not the free access itself.
      if (promoId) await this.promoCodes.incrementUsed(promoId, userId);
      const didEnroll = await this.enrollInCourse(userId, courseId, null, price);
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

    // Promo/member discounts above are computed as a ratio of the USD base
    // price — currency-agnostic by construction — so converting currency
    // happens last: resolve what the UNDISCOUNTED price would be in the
    // requested currency (an explicit regional override if the admin set
    // one, else a live FX conversion), then apply that same discount ratio
    // to it. This is what keeps "10% off" actually meaning 10% off whatever
    // the student was shown, in whichever currency they're paying in.
    const discountRatio = price / basePrice;
    const resolvedBase = await this.currencyService.resolveForCheckout(basePrice, course.regional_prices, currency);
    const finalAmount = Math.round(resolvedBase.amount * discountRatio * 100) / 100;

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

    const discountRatio = price / basePrice;
    const resolvedBase = await this.currencyService.resolveForCheckout(basePrice, program.regional_prices, currency);
    const finalAmount = Math.round(resolvedBase.amount * discountRatio * 100) / 100;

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

  async createCertificationCheckoutSession(userId: string, certSlug: string, promoCode?: string, currency?: string) {
    const cert = await this.prisma.certification.findUnique({ where: { slug: certSlug } });
    if (!cert || cert.status !== "active") throw new NotFoundException("Certification not found");

    // Check not already enrolled
    const existing = await this.prisma.enrollment.findFirst({
      where: { user_id: userId, certification_id: cert.id, status: { in: ["active", "completed"] } },
    });
    if (existing) throw new BadRequestException("You are already enrolled in this certification");

    // Certification purchases never auto-enroll — they only advance an
    // Application to payment_submitted, pending admin review (see below and
    // the webhook handler). The enrollment check above can't catch a second
    // payment attempt while the first is still awaiting that review, so it's
    // checked explicitly here too — otherwise a stale cart item or a repeat
    // click on "Buy Now" could charge the student twice for one application.
    const existingApp = await this.prisma.application.findFirst({
      where: { user_id: userId, certification_id: cert.id, status: { in: ["payment_submitted", "pending_review"] } },
    });
    if (existingApp) {
      throw new BadRequestException("You already have a payment submitted for this certification — it's awaiting admin review.");
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new NotFoundException("User not found");

    const basePrice = Number(cert.price);
    let price = basePrice;
    let promoId: string | undefined;
    let promoDiscount = 0;

    if (promoCode && price > 0) {
      const result = await this.promoCodes.validate(promoCode, price, { certificationId: cert.id, userId });
      if (!result.valid) throw new BadRequestException(result.message);
      promoDiscount = result.discount_amount;
      promoId = result.promo_id;
      price = Math.max(0, price - promoDiscount);
    }

    // University partnership discount — never stacks with a promo code;
    // whichever gives the student the better price wins, same "best
    // discount, never stacked" rule Certification.member_discount_percentage
    // already uses for cert-to-cert discounts.
    let institutionDealId: string | undefined;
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

    const frontendUrl = this.config.get("frontendUrl");
    const successUrl = `${frontendUrl}/cart/success?session_id={CHECKOUT_SESSION_ID}&type=certification`;
    // Was pointing at /certifications, a page that doesn't exist anywhere in
    // the frontend app (404) — the student-facing section is actually
    // called /certificates.
    const cancelUrl = `${frontendUrl}/certificates?checkout=cancelled`;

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
        await this.prisma.application.create({
          data: {
            user_id: userId,
            certification_id: cert.id,
            status: "payment_submitted",
            full_name: fullName || user.email,
            email: user.email,
            amount_paid: 0,
            payment_status: "succeeded",
            paid_at: new Date(),
            promo_code: promoId ? (promoCode || null) : null,
            institution_deal_id: institutionDealId,
          },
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

    const certDiscountRatio = price / basePrice;
    const resolvedCertBase = await this.currencyService.resolveForCheckout(basePrice, cert.regional_prices, currency);
    const certFinalAmount = Math.round(resolvedCertBase.amount * certDiscountRatio * 100) / 100;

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

  // ─── Certificate renewal checkout ────────────────────────────────────────

  async createRenewalCheckoutSession(userId: string, certificateId: string) {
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

    const price = Number(progress.fee);
    const frontendUrl = this.config.get("frontendUrl");
    // The detail page's [certId] route param is actually the certification_id
    // (it looks up the issued certificate within that program), not the
    // Certificate row's own id — route accordingly.
    const successUrl = `${frontendUrl}/certificates/${cert.certification_id}?renewed=1&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${frontendUrl}/certificates/${cert.certification_id}?checkout=cancelled`;

    const renewalStripeClient = await this.resolveStripe();
    if (!renewalStripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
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
            currency: "usd",
            unit_amount: Math.round(price * 100),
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

    const pricePerSeat = await this.institutions.resolveSeatPrice(seatCount);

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

    const attemptCount = await this.prisma.examAttempt.count({ where: { enrollment_id: enrollmentId } });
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
      }
    }
  }

  private async handleLabSandboxSubscriptionUpdated(subscription: Stripe.Subscription) {
    if (subscription.metadata?.checkout_type !== "lab_sandbox") return;
    const userId = subscription.metadata.user_id;
    if (!userId) return;

    await this.prisma.labSandboxAccess.updateMany({
      where: { user_id: userId, stripe_subscription_id: subscription.id },
      data: {
        cancel_at_period_end: subscription.cancel_at_period_end,
        status: subscription.status === "active" || subscription.status === "trialing" ? "active" : subscription.status,
        expires_at: new Date(subscription.current_period_end * 1000),
      },
    });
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
  }

  // ─── Institution subscription billing (academia.paii.ca packages) ─────────────
  // Real, auto-renewing Stripe Subscription per institution — same shape as
  // the Lab Sandbox subscription above (mode "subscription", access driven
  // by invoice.payment_succeeded, cancel_at_period_end for graceful
  // cancellation). Price comes from the chosen Package, never hard-coded.

  // Shared by both the fresh-checkout and in-place-switch paths — neither
  // should let an institution land on a plan smaller than what it's already
  // using (a downgrade would silently leave them over their new limits with
  // nothing after this point that catches it).
  private async assertUsageFitsPackage(institutionId: string, pkg: Package) {
    const usage = await this.institutions.getUsageCounts(institutionId);
    const overLimit: string[] = [];
    if (pkg.student_limit != null && usage.student_count > pkg.student_limit) {
      overLimit.push(`${usage.student_count} students (limit ${pkg.student_limit})`);
    }
    if (pkg.professor_limit != null && usage.staff_count > pkg.professor_limit) {
      overLimit.push(`${usage.staff_count} professors (limit ${pkg.professor_limit})`);
    }
    if (pkg.course_limit != null && usage.course_count > pkg.course_limit) {
      overLimit.push(`${usage.course_count} courses (limit ${pkg.course_limit})`);
    }
    if (overLimit.length > 0) {
      throw new BadRequestException(`Can't switch to the ${pkg.name} plan — you currently have ${overLimit.join(", ")}. Reduce usage first or choose a larger plan.`);
    }
  }

  async createInstitutionSubscriptionCheckoutSession(institutionId: string, packageId: string, actingUserEmail: string) {
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundException("Institution not found");

    const pkg = await this.prisma.package.findUnique({ where: { id: packageId } });
    if (!pkg || !pkg.is_active) throw new NotFoundException("Package not found");
    if (pkg.monthly_price === null) throw new BadRequestException("This package requires a custom contract — contact your PAII account manager.");
    await this.assertUsageFitsPackage(institutionId, pkg);

    const existing = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (existing?.status === "active" && existing.stripe_subscription_id) {
      throw new BadRequestException("This institution already has an active subscription. Cancel it first to switch packages.");
    }

    const academiaUrl = this.config.get<string>("ACADEMIA_URL", "https://academia.paii.ca");
    const returnUrl = `${academiaUrl}/billing?subscribed=1&session_id={CHECKOUT_SESSION_ID}`;

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      // Whoever is actually at the keyboard subscribing is the billing
      // contact for this Stripe customer — not Institution.contact_email,
      // which is a static field set once at creation and can easily belong
      // to a different (e.g. original/departed) owner by the time someone
      // else subscribes.
      const customerId = await this.getOrCreateStripeCustomer(stripeClient.stripe, actingUserEmail || institution.contact_email || "");
      const session = await this.startCheckout(stripeClient.stripe, {
        mode: "subscription",
        ui_mode: "embedded",
        customer: customerId,
        metadata: {
          institution_id: institutionId,
          package_id: packageId,
          checkout_type: "institution_subscription",
        },
        subscription_data: {
          metadata: { institution_id: institutionId, package_id: packageId, checkout_type: "institution_subscription" },
        },
        line_items: [{
          price_data: {
            currency: "usd",
            unit_amount: Math.round(Number(pkg.monthly_price) * 100),
            recurring: { interval: "month" },
            product_data: {
              name: `${pkg.name} Plan — ${institution.name}`,
              description: "PAII Academic Cloud subscription. Billed monthly, cancel anytime.",
            },
          },
          quantity: 1,
        }],
        return_url: returnUrl,
      });
      return {
        client_secret: session.client_secret,
        publishable_key: stripeClient.publishableKey,
        session_id: session.id,
      };
    } catch (err) { this.stripeError(err); }
  }

  async cancelInstitutionSubscription(institutionId: string, actorUserId?: string) {
    const sub = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (!sub?.stripe_subscription_id) throw new BadRequestException("No self-service subscription found — this institution's billing is managed by PAII staff.");

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      await stripeClient.stripe.subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: true });
    } catch (err) { this.stripeError(err); }

    const updated = await this.prisma.institutionSubscription.update({
      where: { institution_id: institutionId },
      data: { cancel_at_period_end: true },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.subscription_cancel_scheduled", entityType: "Institution", entityId: institutionId });
    return { cancelAtPeriodEnd: true, currentPeriodEnd: updated.current_period_end };
  }

  // PAII-staff version of the above — cancels right now instead of at
  // period end, for decommissioning an institution (e.g. clearing the way
  // to delete it) without waiting on the institution's own admin to act.
  // A manual/comped subscription (no stripe_subscription_id) has nothing to
  // cancel in Stripe, so this just marks the DB row canceled directly.
  async adminCancelInstitutionSubscription(institutionId: string, actorUserId?: string) {
    const sub = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (!sub) throw new NotFoundException("No subscription found for this institution");
    if (sub.status === "canceled") return { canceled: true };

    if (sub.stripe_subscription_id) {
      const stripeClient = await this.resolveStripe();
      if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
      try {
        await stripeClient.stripe.subscriptions.cancel(sub.stripe_subscription_id);
      } catch (err) { this.stripeError(err); }
    }

    await this.prisma.institutionSubscription.update({
      where: { institution_id: institutionId },
      data: { status: "canceled", cancel_at_period_end: false },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.subscription_ended", entityType: "Institution", entityId: institutionId });
    return { canceled: true };
  }

  // Activates the Enterprise/"Contact us" path (Package.monthly_price null)
  // that previously had no way to actually turn into a working subscription
  // once PAII sales closed a deal outside Stripe (invoice, PO, annual
  // contract) — same null-stripe_subscription_id shape the schema always
  // anticipated for comped/manual billing, just never had a UI to create.
  // Blocked only if a real self-service Stripe subscription is already
  // active, so this can't silently clobber billing the institution is
  // already paying for themselves — cancel that first if replacing it.
  async adminGrantInstitutionSubscription(institutionId: string, dto: { package_id: string; current_period_end?: string | null }, actorUserId?: string) {
    const institution = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundException("Institution not found");
    const pkg = await this.prisma.package.findUnique({ where: { id: dto.package_id } });
    if (!pkg) throw new NotFoundException("Package not found");

    const existing = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (existing?.stripe_subscription_id && existing.status !== "canceled") {
      throw new BadRequestException("This institution already has an active self-service Stripe subscription — cancel it first if you want to replace it with a manual one.");
    }

    let periodEnd: Date | null = null;
    if (dto.current_period_end) {
      periodEnd = new Date(dto.current_period_end);
      if (isNaN(periodEnd.getTime())) throw new BadRequestException("Invalid expiration date");
    }

    const sub = await this.prisma.institutionSubscription.upsert({
      where: { institution_id: institutionId },
      create: { institution_id: institutionId, package_id: dto.package_id, status: "active", current_period_end: periodEnd },
      update: { package_id: dto.package_id, status: "active", current_period_end: periodEnd, cancel_at_period_end: false, stripe_customer_id: null, stripe_subscription_id: null },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.subscription_created", entityType: "Institution", entityId: institutionId, newValue: { package_id: dto.package_id, manual: true } });
    return sub;
  }

  async resumeInstitutionSubscription(institutionId: string, actorUserId?: string) {
    const sub = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (!sub?.stripe_subscription_id) throw new BadRequestException("No self-service subscription found — this institution's billing is managed by PAII staff.");

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");
    try {
      await stripeClient.stripe.subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: false });
    } catch (err) { this.stripeError(err); }

    const updated = await this.prisma.institutionSubscription.update({
      where: { institution_id: institutionId },
      data: { cancel_at_period_end: false },
    });
    await this.auditLog.log({ userId: actorUserId, action: "institution.subscription_resumed", entityType: "Institution", entityId: institutionId });
    return { cancelAtPeriodEnd: false, currentPeriodEnd: updated.current_period_end };
  }

  // Switches an already-subscribed institution to a different package by
  // updating the existing Stripe subscription's price in place, rather than
  // routing through createInstitutionSubscriptionCheckoutSession (which
  // deliberately blocks a second checkout while one is already active) — a
  // payment method is already on file, so a brand-new checkout session would
  // just be friction. proration_behavior "always_invoice" bills/credits the
  // difference immediately and fires the same invoice.payment_succeeded
  // webhook the initial subscribe flow already relies on, so no new webhook
  // handling is needed; the DB row is also updated synchronously here
  // (matching cancel/resume above) so the UI doesn't wait on the webhook.
  // Read-only — Stripe's invoice preview doesn't create or charge anything,
  // just simulates what changeInstitutionSubscription below would actually
  // bill/credit, so the admin sees the real number before committing instead
  // of a generic "you'll be charged a prorated difference" confirm dialog.
  async previewInstitutionSubscriptionChange(institutionId: string, newPackageId: string) {
    const sub = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (!sub?.stripe_subscription_id) throw new BadRequestException("No self-service subscription found — this institution's billing is managed by PAII staff.");
    if (sub.status !== "active") throw new BadRequestException("Subscription must be active to change plans.");
    if (sub.package_id === newPackageId) throw new BadRequestException("This institution is already on that plan.");

    const pkg = await this.prisma.package.findUnique({ where: { id: newPackageId } });
    if (!pkg || !pkg.is_active) throw new NotFoundException("Package not found");
    if (pkg.monthly_price === null) throw new BadRequestException("This package requires a custom contract — contact your PAII account manager.");
    await this.assertUsageFitsPackage(institutionId, pkg);

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    try {
      const stripeSub = await stripeClient.stripe.subscriptions.retrieve(sub.stripe_subscription_id);
      const item = stripeSub.items.data[0];
      if (!item) throw new BadRequestException("Could not locate the subscription's billing line item.");
      const productId = item.price.product as string;

      const preview = await stripeClient.stripe.invoices.createPreview({
        subscription: sub.stripe_subscription_id,
        subscription_details: {
          items: [{
            id: item.id,
            price_data: { currency: "usd", unit_amount: Math.round(Number(pkg.monthly_price) * 100), recurring: { interval: "month" }, product: productId },
          }],
          proration_behavior: "always_invoice",
        },
      });

      return { amount_due: preview.amount_due / 100, currency: preview.currency, package_id: newPackageId };
    } catch (err) { this.stripeError(err); }
  }

  async changeInstitutionSubscription(institutionId: string, newPackageId: string, actorUserId?: string) {
    const sub = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (!sub?.stripe_subscription_id) throw new BadRequestException("No self-service subscription found — this institution's billing is managed by PAII staff.");
    if (sub.status !== "active") throw new BadRequestException("Subscription must be active to change plans.");
    if (sub.package_id === newPackageId) throw new BadRequestException("This institution is already on that plan.");

    const pkg = await this.prisma.package.findUnique({ where: { id: newPackageId } });
    if (!pkg || !pkg.is_active) throw new NotFoundException("Package not found");
    if (pkg.monthly_price === null) throw new BadRequestException("This package requires a custom contract — contact your PAII account manager.");
    await this.assertUsageFitsPackage(institutionId, pkg);

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    try {
      const stripeSub = await stripeClient.stripe.subscriptions.retrieve(sub.stripe_subscription_id);
      const item = stripeSub.items.data[0];
      if (!item) throw new BadRequestException("Could not locate the subscription's billing line item.");

      // Unlike Checkout Session line items, a Subscription item's inline
      // price_data can't create a Product on the fly (`product_data` isn't a
      // valid field here — only `product`, an existing Product ID). Reusing
      // the Product Stripe already created for this subscription (when it
      // was first set up via Checkout) avoids introducing a persisted
      // Stripe Product mapping just for this; the tradeoff is Stripe's own
      // invoice/dashboard line item keeps showing the plan name from
      // whenever the subscription was first created, not the new package's
      // name — cosmetic only, since our own DB (not Stripe's product name)
      // is what actually drives limits, UI, and revenue reporting.
      const productId = item.price.product as string;

      const updated = await stripeClient.stripe.subscriptions.update(sub.stripe_subscription_id, {
        items: [{
          id: item.id,
          price_data: {
            currency: "usd",
            unit_amount: Math.round(Number(pkg.monthly_price) * 100),
            recurring: { interval: "month" },
            product: productId,
          },
        }],
        proration_behavior: "always_invoice",
        metadata: { institution_id: institutionId, package_id: newPackageId, checkout_type: "institution_subscription" },
      });

      await this.prisma.institutionSubscription.update({
        where: { institution_id: institutionId },
        data: {
          package_id: newPackageId,
          current_period_end: new Date(updated.current_period_end * 1000),
          cancel_at_period_end: updated.cancel_at_period_end,
        },
      });
      await this.auditLog.log({ userId: actorUserId, action: "institution.subscription_plan_changed", entityType: "Institution", entityId: institutionId, oldValue: { package_id: sub.package_id }, newValue: { package_id: newPackageId } });
      return { success: true, package_id: newPackageId };
    } catch (err) { this.stripeError(err); }
  }

  // Lets an institution admin update their card on file or view Stripe's own
  // invoice history without a dedicated UI for either — same idea as the
  // individual-user createBillingPortalSession above, keyed by the
  // institution's Stripe customer instead of a user's email-matched one.
  async createInstitutionBillingPortalSession(institutionId: string) {
    const sub = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    if (!sub?.stripe_customer_id) throw new BadRequestException("No self-service subscription found — this institution's billing is managed by PAII staff.");

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) throw new BadRequestException("Payment processing is not configured. Please add your Stripe key in Settings → APIs.");

    const academiaUrl = this.config.get<string>("ACADEMIA_URL", "https://academia.paii.ca");
    try {
      const session = await stripeClient.stripe.billingPortal.sessions.create({
        customer: sub.stripe_customer_id,
        return_url: `${academiaUrl}/billing`,
      });
      return { portal_url: session.url };
    } catch (err) { this.stripeError(err); }
  }

  private async handleInstitutionSubscriptionInvoicePaid(invoice: Stripe.Invoice) {
    const subscriptionId = invoice.subscription as string | null;
    if (!subscriptionId) return;

    const stripeClient = await this.resolveStripe();
    if (!stripeClient) return;

    const subscription = await stripeClient.stripe.subscriptions.retrieve(subscriptionId);
    if (subscription.metadata?.checkout_type !== "institution_subscription") return;
    const institutionId = subscription.metadata.institution_id;
    const packageId = subscription.metadata.package_id;
    if (!institutionId || !packageId) return;

    const paymentIntentId = invoice.payment_intent as string | null;
    if (paymentIntentId) {
      const existingPayment = await this.prisma.payment.findFirst({ where: { stripe_payment_intent_id: paymentIntentId } });
      if (existingPayment) {
        this.logger.log(`Webhook idempotency: invoice payment ${paymentIntentId} already processed, skipping`);
        return;
      }
    }

    const periodEnd = new Date(subscription.current_period_end * 1000);
    await this.prisma.institutionSubscription.upsert({
      where: { institution_id: institutionId },
      create: {
        institution_id: institutionId,
        package_id: packageId,
        current_period_end: periodEnd,
        status: "active",
        stripe_customer_id: subscription.customer as string,
        stripe_subscription_id: subscription.id,
        cancel_at_period_end: subscription.cancel_at_period_end,
      },
      update: {
        package_id: packageId,
        current_period_end: periodEnd,
        status: "active",
        stripe_customer_id: subscription.customer as string,
        stripe_subscription_id: subscription.id,
        cancel_at_period_end: subscription.cancel_at_period_end,
      },
    });
    this.logger.log(`Institution subscription active for ${institutionId}, period ends ${periodEnd.toISOString()}`);
    if (invoice.billing_reason === "subscription_create") {
      await this.auditLog.log({ action: "institution.subscription_created", entityType: "Institution", entityId: institutionId, newValue: { package_id: packageId } });
    }

    const amount = invoice.amount_paid ? invoice.amount_paid / 100 : 0;
    if (amount > 0 && paymentIntentId) {
      const [institution, pkg, ownerMembership] = await Promise.all([
        this.prisma.institution.findUnique({ where: { id: institutionId } }),
        this.prisma.package.findUnique({ where: { id: packageId } }),
        // Payment.user_id is required and there's no per-institution "buyer"
        // the way an individual purchase has — attribute to the
        // institution's owner (its billing contact), same idea as
        // Organization purchases being tied to whichever admin bought seats.
        this.prisma.institutionMembership.findFirst({
          where: { institution_id: institutionId, role: "owner" },
          orderBy: { created_at: "asc" },
        }),
      ]);
      if (ownerMembership) {
        const description = invoice.billing_reason === "subscription_create"
          ? `Institution Subscription — ${institution?.name ?? institutionId} (${pkg?.name ?? "plan"}, first month)`
          : `Institution Subscription — ${institution?.name ?? institutionId} (${pkg?.name ?? "plan"}, monthly renewal)`;
        await this.prisma.payment.upsert({
          where: { stripe_payment_intent_id: paymentIntentId },
          create: {
            user_id: ownerMembership.user_id,
            type: PaymentType.institution_subscription,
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
      } else {
        this.logger.warn(`Institution ${institutionId} has no owner membership — skipped Payment record for invoice ${paymentIntentId}`);
      }
    }
  }

  private async handleInstitutionSubscriptionUpdated(subscription: Stripe.Subscription) {
    if (subscription.metadata?.checkout_type !== "institution_subscription") return;
    const institutionId = subscription.metadata.institution_id;
    if (!institutionId) return;

    const previous = await this.prisma.institutionSubscription.findUnique({ where: { institution_id: institutionId } });
    const nextStatus = subscription.status === "active" || subscription.status === "trialing" ? "active" : subscription.status === "past_due" ? "past_due" : "canceled";

    await this.prisma.institutionSubscription.updateMany({
      where: { institution_id: institutionId, stripe_subscription_id: subscription.id },
      data: {
        cancel_at_period_end: subscription.cancel_at_period_end,
        status: nextStatus,
        current_period_end: new Date(subscription.current_period_end * 1000),
      },
    });

    // Only on the actual transition into past_due — not on every unrelated
    // webhook update while it's already past_due — so the owner gets
    // exactly one heads-up per failed renewal charge, not a duplicate every
    // time Stripe sends a follow-up update event.
    if (nextStatus === "past_due" && previous?.status !== "past_due") {
      const [institution, ownerMembership, adminMemberships] = await Promise.all([
        this.prisma.institution.findUnique({ where: { id: institutionId } }),
        this.prisma.institutionMembership.findFirst({ where: { institution_id: institutionId, role: "owner" }, include: { user: { include: { profile: true } } } }),
        this.prisma.institutionMembership.findMany({ where: { institution_id: institutionId, role: { in: ["owner", "admin"] }, status: "active" }, select: { user_id: true } }),
      ]);
      if (ownerMembership && institution) {
        await this.mail.sendPaymentFailed({
          to: ownerMembership.user.email,
          firstName: ownerMembership.user.profile?.first_name ?? "there",
          itemName: `${institution.name} — Academic Cloud subscription`,
        }).catch(() => {});
      }
      if (institution) {
        for (const m of adminMemberships) {
          await this.notifications.create(
            m.user_id, "institution_subscription_past_due",
            "Payment failed",
            `${institution.name}'s subscription payment failed. Update the payment method to avoid losing access.`,
          ).catch(() => {});
        }
      }
    }
  }

  private async handleInstitutionSubscriptionDeleted(subscription: Stripe.Subscription) {
    if (subscription.metadata?.checkout_type !== "institution_subscription") return;
    const institutionId = subscription.metadata.institution_id;
    if (!institutionId) return;

    await this.prisma.institutionSubscription.updateMany({
      where: { institution_id: institutionId, stripe_subscription_id: subscription.id },
      data: { status: "canceled", cancel_at_period_end: false },
    });
    await this.auditLog.log({ action: "institution.subscription_ended", entityType: "Institution", entityId: institutionId });
    this.logger.log(`Institution subscription ended for ${institutionId}`);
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

    // Discount is computed as a ratio of the base price (currency-agnostic),
    // then applied to the base price resolved in whatever currency the
    // visitor selected — same pattern as createCourseCheckoutSession, so a
    // promo code means the same % off regardless of currency. Events have
    // no regional_prices override column, so this is always a live FX
    // conversion when a non-default currency is requested, never a manual
    // override.
    const discountRatio = basePrice > 0 ? price / basePrice : 1;
    const resolvedBase = await this.currencyService.resolveForCheckout(basePrice, undefined, dto.currency);
    const finalAmount = Math.round(resolvedBase.amount * discountRatio * 100) / 100;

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
  private async enrollInCourse(userId: string, courseId: string, paymentIntentId: string | null, amountPaid: number, client: any = this.prisma): Promise<boolean> {
    const rowsAffected = await client.$executeRawUnsafe(
      `INSERT INTO lms.course_enrollments (id, user_id, course_id, progress_percentage, enrolled_at, stripe_payment_intent_id, amount_paid)
       VALUES (gen_random_uuid(), $1, $2, 0, now(), $3, $4::numeric)
       ON CONFLICT (user_id, course_id) DO NOTHING`,
      userId, courseId, paymentIntentId, amountPaid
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
        await this.handleInstitutionSubscriptionInvoicePaid(invoice);
        break;
      }
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        await this.handleLabSandboxSubscriptionUpdated(subscription);
        await this.handleInstitutionSubscriptionUpdated(subscription);
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        await this.handleLabSandboxSubscriptionDeleted(subscription);
        await this.handleInstitutionSubscriptionDeleted(subscription);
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
      // Look for any in-flight application — if one exists, NEVER auto-enroll;
      // admin must verify payment and approve separately.
      const existingApp = await this.prisma.application.findFirst({
        where: {
          user_id,
          certification_id,
          status: { in: ["pending_payment", "payment_submitted", "pending_review"] },
        },
      });

      if (existingApp) {
        if (existingApp.status === "pending_payment") {
          // Move to payment_submitted with Stripe details
          await this.prisma.application.update({
            where: { id: existingApp.id },
            data: {
              status: "payment_submitted",
              stripe_checkout_session_id: session.id,
              stripe_payment_intent_id: paymentIntentId,
              amount_paid: amount || null,
              payment_status: "succeeded",
              paid_at: new Date(),
              promo_code: promo_code || null,
              institution_deal_id: institution_deal_id || null,
            },
          });
          this.logger.log(`Application ${existingApp.id} payment received, awaiting admin verification`);
        } else {
          // Already at payment_submitted or pending_review — just update Stripe details, don't change status
          await this.prisma.application.update({
            where: { id: existingApp.id },
            data: {
              stripe_checkout_session_id: session.id,
              stripe_payment_intent_id: paymentIntentId,
              amount_paid: amount || null,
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
          where: { id: user_id },
          include: { profile: true },
        });
        const fullName = cartUser?.profile
          ? `${cartUser.profile.first_name ?? ""} ${cartUser.profile.last_name ?? ""}`.trim()
          : (cartUser?.email ?? "");
        await this.prisma.application.create({
          data: {
            user_id,
            certification_id,
            status: "payment_submitted",
            full_name: fullName || cartUser?.email || "",
            email: cartUser?.email ?? "",
            stripe_checkout_session_id: session.id,
            stripe_payment_intent_id: paymentIntentId ?? null,
            amount_paid: amount || null,
            payment_status: "succeeded",
            paid_at: new Date(),
            promo_code: promo_code || null,
            institution_deal_id: institution_deal_id || null,
          },
        });
        this.logger.log(`Cart certification purchase by ${user_id} for cert ${certification_id} — application created, awaiting admin review`);
      }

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
  }) {
    if (opts.saleAmount <= 0) return;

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
        stripe_payment_intent_id: opts.paymentIntentId ?? null,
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

  async adminRefund(paymentId: string, reason?: string) {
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
    const commission = await this.prisma.affiliateCommission.findUnique({
      where: { stripe_payment_intent_id: payment.stripe_payment_intent_id! },
    });
    if (commission && commission.status !== "voided") {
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

  // Best-effort inverse of revokeAccessForRefund. Un-suspends enrollments
  // and un-revokes certificates that this exact payment's refund had
  // touched — matched by the "Payment refunded" revocation_reason so a
  // certificate revoked for an unrelated reason (e.g. academic integrity)
  // is never accidentally reactivated. A deleted CourseEnrollment cannot be
  // restored (its lesson progress is gone), so that case only logs.
  private async restoreAccessAfterReversedRefund(payment: Payment) {
    const pi = payment.stripe_payment_intent_id;
    if (!pi) return;

    const application = await this.prisma.application.findFirst({ where: { stripe_payment_intent_id: pi } });
    if (application) {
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

  // Looks up whatever the payment granted (by stripe_payment_intent_id,
  // the only reliable join key stored across these entities — see
  // handleCheckoutCompleted) and revokes it. Returns a human-readable item
  // name for the refund email even when nothing could be auto-revoked.
  private async revokeAccessForRefund(payment: Payment): Promise<{ itemName: string; accessRevoked: boolean }> {
    const pi = payment.stripe_payment_intent_id!;

    // Certification purchase — Application → Enrollment → Certificate
    const application = await this.prisma.application.findFirst({ where: { stripe_payment_intent_id: pi } });
    if (application) {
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
        return { itemName: `${enrollment.certification.acronym} — ${enrollment.certification.title}`, accessRevoked: true };
      }
      // No enrollment yet (application never got past review) — just close out the application.
      if (!["rejected", "withdrawn"].includes(application.status)) {
        await this.prisma.application.update({ where: { id: application.id }, data: { status: "rejected" } });
      }
      const cert = await this.prisma.certification.findUnique({ where: { id: application.certification_id } });
      this.logger.log(`Refund ${payment.id}: rejected application ${application.id} (no enrollment existed yet)`);
      return { itemName: cert ? `${cert.acronym} — ${cert.title}` : "your certification application", accessRevoked: true };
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
