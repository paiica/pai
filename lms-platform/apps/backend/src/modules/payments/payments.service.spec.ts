import { BadRequestException } from "@nestjs/common";
import { PaymentType, PaymentStatus } from "@prisma/client";

// The real Stripe SDK verifies webhook signatures (so these tests sign events
// exactly the way Stripe does), but every call that would reach Stripe's
// servers is replaced. Nothing here touches the network or a database.
const mockPaymentIntentsRetrieve = jest.fn();
const mockSessionsCreate = jest.fn();
jest.mock("stripe", () => {
  const actual = jest.requireActual("stripe");
  const RealStripe = actual.default ?? actual;
  function MockStripe(this: any, key: string, opts: any) {
    const instance = new RealStripe(key, opts);
    instance.paymentIntents = { retrieve: mockPaymentIntentsRetrieve };
    instance.checkout = { sessions: { create: mockSessionsCreate } };
    return instance;
  }
  Object.assign(MockStripe, RealStripe);
  return { __esModule: true, default: MockStripe };
});

import Stripe from "stripe";
import { PaymentsService } from "./payments.service";

const WEBHOOK_SECRET = "whsec_test_secret_for_unit_tests";
const STRIPE_KEY = "sk_test_unit_tests_only_000000000000";

describe("PaymentsService — Stripe webhook fulfillment and refunds", () => {
  const signer = new (Stripe as any)(STRIPE_KEY, { apiVersion: "2025-02-24.acacia" });

  function signedEvent(type: string, object: any) {
    const payload = JSON.stringify({ id: `evt_${type}`, object: "event", type, data: { object } });
    const signature = signer.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    return { body: Buffer.from(payload), signature };
  }

  function checkoutSession(metadata: Record<string, string>, overrides: Partial<any> = {}) {
    return {
      id: "cs_test_1",
      object: "checkout.session",
      mode: "payment",
      amount_total: 4900,
      currency: "usd",
      payment_intent: "pi_test_1",
      metadata: { user_id: "user-1", ...metadata },
      ...overrides,
    };
  }

  function buildService(opts: { settings?: Record<string, string>; existingPayment?: any; application?: any; promoCapReached?: boolean } = {}) {
    const tx = {
      programEnrollment: { upsert: jest.fn().mockResolvedValue({}) },
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
    };

    const prisma: any = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ title: "Intro to AI" }]),
      $transaction: jest.fn().mockImplementation((fn: any) => fn(tx)),
      payment: {
        findFirst: jest.fn().mockResolvedValue(opts.existingPayment ?? null),
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: "payment-1", ...data })),
      },
      cartItem: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      courseEnrollment: {
        findUnique: jest.fn().mockResolvedValue({ id: "ce-1" }),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        delete: jest.fn().mockResolvedValue({}),
      },
      courseInvitation: { update: jest.fn().mockResolvedValue({}) },
      application: {
        findFirst: jest.fn().mockResolvedValue(opts.application ?? null),
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: "app-new" }),
        upsert: jest.fn().mockResolvedValue({ id: "app-new" }),
        update: jest.fn().mockResolvedValue({}),
      },
      certification: {
        findUnique: jest.fn().mockResolvedValue({ id: "cert-1", acronym: "AIP", title: "AI Practitioner" }),
      },
      program: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: "program-1", title: "AI Foundations", access_duration_days: 365,
          courses: [{ course_id: "course-a" }, { course_id: "course-b" }],
        }),
      },
      programEnrollment: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() },
      enrollment: {
        update: jest.fn().mockResolvedValue({ paid_retakes: 1, certification: { title: "AI Practitioner", acronym: "AIP" } }),
        upsert: jest.fn(),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      certificate: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() },
      organization: { update: jest.fn().mockResolvedValue({}) },
      membershipPlan: {
        findUnique: jest.fn().mockResolvedValue({ id: "plan-1", name: "Lifetime Member", billing_frequency: "lifetime", duration_days: null, currency: "USD" }),
      },
      userMembership: { create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: "membership-1", ...data })) },
      affiliateCommission: { findUnique: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
      revenueTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: "user-1", email: "student@test.com", profile: { first_name: "Jane", last_name: "Doe" } }),
      },
    };

    const config = { get: jest.fn().mockReturnValue(undefined) } as any;
    const promoCodes = {
      incrementUsed: opts.promoCapReached
        ? jest.fn().mockRejectedValue(new BadRequestException("Promo code usage limit reached"))
        : jest.fn().mockResolvedValue(undefined),
    } as any;
    const mail = {
      sendPurchaseConfirmation: jest.fn().mockResolvedValue(undefined),
      sendPaymentFailed: jest.fn().mockResolvedValue(undefined),
      sendRefundConfirmation: jest.fn().mockResolvedValue(undefined),
      sendMembershipWelcome: jest.fn().mockResolvedValue(undefined),
      sendMembershipPaymentConfirmation: jest.fn().mockResolvedValue(undefined),
    } as any;
    const settings = {
      getAll: jest.fn().mockResolvedValue(opts.settings ?? { stripe_secret_key: STRIPE_KEY, stripe_webhook_secret: WEBHOOK_SECRET }),
    } as any;
    const certificatesService = {
      renew: jest.fn().mockResolvedValue({ certification_acronym: "AIP", certification_title: "AI Practitioner" }),
    } as any;
    const revenue = { recordSaleIfApplicable: jest.fn().mockResolvedValue(undefined) } as any;
    const stub = {} as any;

    const service = new PaymentsService(
      prisma, config, promoCodes, mail, settings, certificatesService, stub, revenue,
      stub, stub, stub, stub, stub,
    );
    const affiliate = jest.spyOn(service as any, "_handleAffiliateCommission").mockResolvedValue(undefined);
    return { service, prisma, tx, promoCodes, mail, revenue, certificatesService, affiliate };
  }

  beforeEach(() => {
    mockPaymentIntentsRetrieve.mockReset();
    mockSessionsCreate.mockReset();
    mockSessionsCreate.mockResolvedValue({ id: "cs_cart_1", url: "https://checkout.stripe.com/c/pay/cs_cart_1" });
    mockPaymentIntentsRetrieve.mockResolvedValue({ latest_charge: { id: "ch_test_1", receipt_url: "https://pay.stripe.com/receipts/test" } });
  });

  describe("signature checks", () => {
    it("rejects an event whose signature doesn't match the webhook secret", async () => {
      const { service, prisma } = buildService();
      const { body } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1" }));
      const forged = signer.webhooks.generateTestHeaderString({ payload: body.toString(), secret: "whsec_someone_else" });

      await expect(service.handleWebhook(body, forged)).rejects.toThrow("Webhook signature verification failed");
      expect(prisma.payment.upsert).not.toHaveBeenCalled();
      expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
    });

    it("rejects a body that was changed after Stripe signed it", async () => {
      const { service } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1" }));
      const tampered = Buffer.from(body.toString().replace("4900", "1"));

      await expect(service.handleWebhook(tampered, signature)).rejects.toThrow(BadRequestException);
    });

    it("refuses webhooks when no Stripe key is configured anywhere", async () => {
      const { service } = buildService({ settings: {} });
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({}));

      await expect(service.handleWebhook(body, signature)).rejects.toThrow("Payment processing is not configured");
    });

    it("acknowledges event types it doesn't handle", async () => {
      const { service } = buildService();
      const { body, signature } = signedEvent("customer.created", { id: "cus_1", object: "customer" });

      await expect(service.handleWebhook(body, signature)).resolves.toEqual({ received: true });
    });
  });

  describe("checkout.session.completed", () => {
    it("enrolls a course buyer, clears the cart item, records the payment and emails a receipt", async () => {
      const { service, prisma, mail, revenue, affiliate } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO lms.course_enrollments"),
        "user-1", "course-1", "pi_test_1", 49, null,
      );
      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({ where: { user_id: "user-1", course_id: "course-1" } });
      expect(revenue.recordSaleIfApplicable).toHaveBeenCalledWith("course-1", 49, "pi_test_1", "usd");
      expect(prisma.payment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { stripe_payment_intent_id: "pi_test_1" },
        create: expect.objectContaining({
          user_id: "user-1", type: PaymentType.enrollment, status: PaymentStatus.succeeded, amount: 49,
          stripe_checkout_session_id: "cs_test_1", stripe_charge_id: "ch_test_1", description: "Course: Intro to AI",
        }),
      }));
      expect(mail.sendPurchaseConfirmation).toHaveBeenCalledWith(expect.objectContaining({ to: "student@test.com", amount: 49, itemName: "Course: Intro to AI" }));
      expect(affiliate).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-1", courseId: "course-1", saleAmount: 49 }));
    });

    it("does nothing the second time Stripe delivers the same session", async () => {
      const { service, prisma, mail } = buildService({ existingPayment: { id: "payment-1" } });
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
      expect(prisma.payment.upsert).not.toHaveBeenCalled();
      expect(mail.sendPurchaseConfirmation).not.toHaveBeenCalled();
    });

    it("still records the payment and grants access when the promo code hit its cap after the student paid", async () => {
      const { service, prisma, promoCodes } = buildService({ promoCapReached: true });
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1", promo_id: "promo-1" }));

      await expect(service.handleWebhook(body, signature)).resolves.toEqual({ received: true });
      expect(promoCodes.incrementUsed).toHaveBeenCalledWith("promo-1", "user-1");
      expect(prisma.$executeRawUnsafe).toHaveBeenCalled();
      expect(prisma.payment.upsert).toHaveBeenCalled();
    });

    it("still records the payment when Stripe's receipt lookup fails", async () => {
      mockPaymentIntentsRetrieve.mockRejectedValue(new Error("network down"));
      const { service, prisma } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.payment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({ stripe_receipt_url: null, stripe_charge_id: null }),
      }));
    });

    it("never enrolls a certification buyer directly: with no application it opens one for staff review", async () => {
      const { service, prisma } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "certification", certification_id: "cert-1" }));

      await service.handleWebhook(body, signature);

      // upsert, not create: a returning student re-uses their previous application row.
      expect(prisma.application.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { user_id_certification_id: { user_id: "user-1", certification_id: "cert-1" } },
        create: expect.objectContaining({
          user_id: "user-1", certification_id: "cert-1", status: "payment_submitted",
          full_name: "Jane Doe", payment_status: "succeeded", amount_paid: 49,
        }),
        update: expect.objectContaining({ status: "payment_submitted", reviewed_by: null, reviewed_at: null }),
      }));
      expect(prisma.enrollment.upsert).not.toHaveBeenCalled();
      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({ where: { user_id: "user-1", certification_id: "cert-1" } });
    });

    it("moves an application waiting for payment to payment_submitted", async () => {
      const { service, prisma } = buildService({ application: { id: "app-1", status: "pending_payment" } });
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "certification", certification_id: "cert-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.application.update).toHaveBeenCalledWith({
        where: { id: "app-1" },
        data: expect.objectContaining({ status: "payment_submitted", stripe_payment_intent_id: "pi_test_1", payment_status: "succeeded" }),
      });
      expect(prisma.application.upsert).not.toHaveBeenCalled();
    });

    it("keeps an application that's already under review at its current status", async () => {
      const { service, prisma } = buildService({ application: { id: "app-1", status: "pending_review" } });
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "certification", certification_id: "cert-1" }));

      await service.handleWebhook(body, signature);

      const call = prisma.application.update.mock.calls[0][0];
      expect(call.where).toEqual({ id: "app-1" });
      expect(call.data.status).toBeUndefined();
      expect(call.data.payment_status).toBe("succeeded");
    });

    it("grants a program and every one of its courses in one transaction", async () => {
      const { service, prisma, tx } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "program", program_id: "program-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.programEnrollment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { user_id_program_id: { user_id: "user-1", program_id: "program-1" } },
      }));
      const coursesGranted = tx.$executeRawUnsafe.mock.calls.map((c: any[]) => c[2]);
      expect(coursesGranted).toEqual(["course-a", "course-b"]);
      expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
      expect(prisma.payment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({ type: PaymentType.program, description: "Program: AI Foundations" }),
      }));
    });

    it("adds one paid retake and records it as a retake fee", async () => {
      const { service, prisma } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "retake", enrollment_id: "enr-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.enrollment.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: "enr-1" }, data: { paid_retakes: { increment: 1 } },
      }));
      expect(prisma.payment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({ type: PaymentType.retake_fee }),
      }));
    });

    it("renews a certificate through the certificates service", async () => {
      const { service, certificatesService, prisma } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "renewal", certificate_id: "certificate-1" }));

      await service.handleWebhook(body, signature);

      expect(certificatesService.renew).toHaveBeenCalledWith("certificate-1", "user-1", "pi_test_1", 49);
      expect(prisma.payment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({ type: PaymentType.renewal_fee }),
      }));
    });

    it("adds employer seats without paying an affiliate commission", async () => {
      const { service, prisma, affiliate } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "org_seats", organization_id: "org-1", seat_count: "5" }));

      await service.handleWebhook(body, signature);

      expect(prisma.organization.update).toHaveBeenCalledWith({ where: { id: "org-1" }, data: { seats_purchased: { increment: 5 } } });
      expect(prisma.payment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({ type: PaymentType.corporate_bundle, organization_id: "org-1" }),
      }));
      expect(affiliate).not.toHaveBeenCalled();
    });

    it("grants a free (zero-amount) course without creating a payment record", async () => {
      const { service, prisma, mail } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1" }, { amount_total: 0 }));

      await service.handleWebhook(body, signature);

      expect(prisma.$executeRawUnsafe).toHaveBeenCalled();
      expect(prisma.payment.upsert).not.toHaveBeenCalled();
      expect(mail.sendPurchaseConfirmation).not.toHaveBeenCalled();
    });

    it("ignores a session with no user on it", async () => {
      const { service, prisma } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "course", course_id: "course-1", user_id: "" }));

      await service.handleWebhook(body, signature);

      expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
      expect(prisma.payment.upsert).not.toHaveBeenCalled();
    });
  });

  describe("membership checkout", () => {
    it("starts a one-time membership and records its payment", async () => {
      const { service, prisma, mail } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "membership", plan_id: "plan-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.userMembership.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ user_id: "user-1", plan_id: "plan-1", status: "active", payment_status: "paid", amount_paid: 49, expires_at: null }),
      });
      expect(prisma.payment.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: PaymentType.membership, amount: 49, membership_id: "membership-1", stripe_payment_intent_id: "pi_test_1" }),
      });
      expect(mail.sendMembershipWelcome).toHaveBeenCalled();
    });

    it("leaves monthly and annual memberships to the invoice webhook", async () => {
      const { service, prisma } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "membership", plan_id: "plan-1" }, { mode: "subscription" }));

      await service.handleWebhook(body, signature);

      expect(prisma.userMembership.create).not.toHaveBeenCalled();
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it("does nothing the second time Stripe delivers the same membership session", async () => {
      const { service, prisma } = buildService({ existingPayment: { id: "payment-1" } });
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession({ checkout_type: "membership", plan_id: "plan-1" }));

      await service.handleWebhook(body, signature);

      expect(prisma.userMembership.create).not.toHaveBeenCalled();
    });
  });

  describe("checkout.session.expired", () => {
    it("tells the student they weren't charged", async () => {
      const { service, mail } = buildService();
      const { body, signature } = signedEvent("checkout.session.expired", checkoutSession({ checkout_type: "course" }));

      await service.handleWebhook(body, signature);

      expect(mail.sendPaymentFailed).toHaveBeenCalledWith({ to: "student@test.com", firstName: "Jane", itemName: "your purchase" });
    });
  });

  describe("charge.refunded", () => {
    function refundedCharge(overrides: Partial<any> = {}) {
      return {
        id: "ch_test_1", object: "charge", payment_intent: "pi_test_1",
        amount_refunded: 4900, refunded: true,
        refunds: { object: "list", data: [{ id: "re_test_1", reason: "requested_by_customer" }] },
        ...overrides,
      };
    }
    const paidPayment = {
      id: "payment-1", user_id: "user-1", status: PaymentStatus.succeeded, currency: "usd",
      stripe_payment_intent_id: "pi_test_1", stripe_refund_id: null, description: "Course: Intro to AI", type: PaymentType.enrollment,
    };

    it("marks a full refund, voids the commission and removes the course enrollment", async () => {
      const { service, prisma, mail } = buildService();
      prisma.payment.findUnique.mockResolvedValue(paidPayment);
      prisma.affiliateCommission.findUnique.mockResolvedValue({ id: "comm-1", status: "pending" });
      prisma.courseEnrollment.findFirst.mockResolvedValue({ id: "ce-1", course: { title: "Intro to AI" } });
      const { body, signature } = signedEvent("charge.refunded", refundedCharge());

      await service.handleWebhook(body, signature);

      expect(prisma.payment.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: "payment-1" },
        data: expect.objectContaining({ status: PaymentStatus.refunded, stripe_refund_id: "re_test_1", refund_amount: 49 }),
      }));
      expect(prisma.affiliateCommission.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: "comm-1" }, data: expect.objectContaining({ status: "voided" }),
      }));
      expect(prisma.courseEnrollment.delete).toHaveBeenCalledWith({ where: { id: "ce-1" } });
      expect(mail.sendRefundConfirmation).toHaveBeenCalledWith(expect.objectContaining({ amount: 49, accessRevoked: true }));
    });

    it("keeps access after a partial refund", async () => {
      const { service, prisma, mail } = buildService();
      prisma.payment.findUnique.mockResolvedValue(paidPayment);
      prisma.courseEnrollment.findFirst.mockResolvedValue({ id: "ce-1", course: { title: "Intro to AI" } });
      const { body, signature } = signedEvent("charge.refunded", refundedCharge({ amount_refunded: 1000, refunded: false }));

      await service.handleWebhook(body, signature);

      expect(prisma.payment.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: PaymentStatus.partially_refunded, refund_amount: 10 }),
      }));
      expect(prisma.courseEnrollment.delete).not.toHaveBeenCalled();
      expect(mail.sendRefundConfirmation).toHaveBeenCalledWith(expect.objectContaining({ accessRevoked: false }));
    });

    it("skips a refund it has already recorded", async () => {
      const { service, prisma } = buildService();
      prisma.payment.findUnique.mockResolvedValue({ ...paidPayment, status: PaymentStatus.refunded, stripe_refund_id: "re_test_1" });
      const { body, signature } = signedEvent("charge.refunded", refundedCharge());

      await service.handleWebhook(body, signature);

      expect(prisma.payment.update).not.toHaveBeenCalled();
    });
  });

  describe("cart checkout — one Stripe session for every paid item", () => {
    // Webhook side: a cart session's metadata, as createCartCheckoutSession writes it.
    function cartMetadata(items: any[], extra: Record<string, string> = {}) {
      const md: Record<string, string> = { checkout_type: "cart", item_count: String(items.length), ...extra };
      items.forEach((item, i) => { md[`item_${i}`] = JSON.stringify(item); });
      return md;
    }
    const mixedCart = cartMetadata(
      [{ t: "cert", id: "cert-1", a: "100.00", p: "promo-1" }, { t: "course", id: "course-1", a: "50.00" }],
      { promo_code: "SAVE10" },
    );

    it("fulfils a mixed certification + course order once, from one payment", async () => {
      const { service, prisma, mail, revenue, affiliate, promoCodes } = buildService();
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession(mixedCart, { amount_total: 16950 }));

      await service.handleWebhook(body, signature);

      // Certification: never enrolled directly — an application for staff review.
      expect(prisma.application.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({
          user_id: "user-1", certification_id: "cert-1", status: "payment_submitted",
          stripe_checkout_session_id: "cs_test_1", stripe_payment_intent_id: "pi_test_1",
          amount_paid: 113, promo_code: "SAVE10",
        }),
      }));
      expect(prisma.enrollment.upsert).not.toHaveBeenCalled();
      // Course: granted at once; its share of the $169.50 total (tax included) is 50/150 of it.
      expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO lms.course_enrollments"),
        "user-1", "course-1", "pi_test_1", 56.5, null,
      );
      expect(revenue.recordSaleIfApplicable).toHaveBeenCalledWith("course-1", 56.5, "pi_test_1", "usd");
      expect(promoCodes.incrementUsed).toHaveBeenCalledTimes(1);
      expect(promoCodes.incrementUsed).toHaveBeenCalledWith("promo-1", "user-1");
      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({ where: { user_id: "user-1", certification_id: "cert-1" } });
      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({ where: { user_id: "user-1", course_id: "course-1" } });

      // One payment row for the whole order, one receipt email.
      expect(prisma.payment.upsert).toHaveBeenCalledTimes(1);
      expect(prisma.payment.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { stripe_payment_intent_id: "pi_test_1" },
        create: expect.objectContaining({
          type: PaymentType.enrollment, amount: 169.5, stripe_checkout_session_id: "cs_test_1",
          description: "Order (2 items): AIP — AI Practitioner; Course: Intro to AI",
          metadata: expect.objectContaining({ checkout_type: "cart" }),
        }),
      }));
      expect(mail.sendPurchaseConfirmation).toHaveBeenCalledTimes(1);
      expect(mail.sendPurchaseConfirmation).toHaveBeenCalledWith(expect.objectContaining({ amount: 169.5, itemName: "Order (2 items): AIP — AI Practitioner; Course: Intro to AI" }));

      // Affiliate commission per item, each under its own key.
      expect(affiliate).toHaveBeenCalledTimes(2);
      expect(affiliate).toHaveBeenCalledWith(expect.objectContaining({
        certificationId: "cert-1", saleAmount: 113, promoId: "promo-1", promoCode: "SAVE10", commissionKey: "pi_test_1:certification:cert-1",
      }));
      expect(affiliate).toHaveBeenCalledWith(expect.objectContaining({
        courseId: "course-1", saleAmount: 56.5, promoId: undefined, commissionKey: "pi_test_1:course:course-1",
      }));
    });

    it("does nothing when Stripe redelivers a cart session that was fully processed", async () => {
      const { service, prisma, mail, affiliate } = buildService({ existingPayment: { id: "payment-1" } });
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession(mixedCart, { amount_total: 16950 }));

      await service.handleWebhook(body, signature);

      expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
      expect(prisma.application.upsert).not.toHaveBeenCalled();
      expect(prisma.application.update).not.toHaveBeenCalled();
      expect(prisma.payment.upsert).not.toHaveBeenCalled();
      expect(mail.sendPurchaseConfirmation).not.toHaveBeenCalled();
      expect(affiliate).not.toHaveBeenCalled();
    });

    it("skips items already done when a redelivery follows a crash partway through", async () => {
      // First delivery got as far as the application and the enrollment, then died
      // before the Payment row was written — so the session guard doesn't stop the retry.
      const { service, prisma, promoCodes, revenue, mail } = buildService({
        application: { id: "app-1", status: "payment_submitted", stripe_checkout_session_id: "cs_test_1" },
      });
      prisma.$executeRawUnsafe.mockResolvedValue(0); // enrollment already exists
      prisma.revenueTransaction.findFirst.mockResolvedValue({ id: "rt-1" });
      const md = cartMetadata(
        [{ t: "cert", id: "cert-1", a: "100.00", p: "promo-1" }, { t: "course", id: "course-1", a: "50.00", p: "promo-1" }],
        { promo_code: "SAVE10" },
      );
      const { body, signature } = signedEvent("checkout.session.completed", checkoutSession(md, { amount_total: 15000 }));

      await service.handleWebhook(body, signature);

      expect(prisma.application.update).not.toHaveBeenCalled();
      expect(prisma.application.upsert).not.toHaveBeenCalled();
      expect(promoCodes.incrementUsed).not.toHaveBeenCalled();
      expect(revenue.recordSaleIfApplicable).not.toHaveBeenCalled();
      // The parts that never ran the first time still happen, once.
      expect(prisma.payment.upsert).toHaveBeenCalledTimes(1);
      expect(mail.sendPurchaseConfirmation).toHaveBeenCalledTimes(1);
    });

    it("credits each item's affiliate commission only once across retries", async () => {
      const { service, prisma, affiliate } = buildService();
      affiliate.mockRestore();
      prisma.affiliateCommission.findUnique.mockResolvedValue({ id: "comm-existing" });
      prisma.affiliateCommission.create = jest.fn();
      prisma.affiliateLead = { findFirst: jest.fn() };

      await (service as any)._handleAffiliateCommission({
        userId: "user-1", userEmail: "student@test.com", courseId: "course-1", saleAmount: 50,
        paymentIntentId: "pi_test_1", commissionKey: "pi_test_1:course:course-1",
      });

      expect(prisma.affiliateCommission.findUnique).toHaveBeenCalledWith({ where: { stripe_payment_intent_id: "pi_test_1:course:course-1" } });
      expect(prisma.affiliateCommission.create).not.toHaveBeenCalled();
      expect(prisma.affiliateLead.findFirst).not.toHaveBeenCalled();
    });

    it("refunds a cart order: voids every item's commission and revokes every item", async () => {
      const { service, prisma, mail } = buildService();
      prisma.payment.findUnique.mockResolvedValue({
        id: "payment-cart", user_id: "user-1", status: PaymentStatus.succeeded, currency: "usd",
        stripe_payment_intent_id: "pi_test_1", stripe_refund_id: null, type: PaymentType.enrollment,
        description: "Order (2 items): AIP — AI Practitioner; Course: Intro to AI",
        metadata: { checkout_type: "cart", items: [{ type: "certification", id: "cert-1" }, { type: "course", id: "course-1" }] },
      });
      prisma.affiliateCommission.findMany.mockResolvedValue([{ id: "comm-a", status: "pending" }, { id: "comm-b", status: "voided" }]);
      prisma.application.findMany.mockResolvedValue([{ id: "app-1", status: "payment_submitted", certification_id: "cert-1" }]);
      prisma.courseEnrollment.findMany.mockResolvedValue([{ id: "ce-1" }]);
      const { body, signature } = signedEvent("charge.refunded", {
        id: "ch_test_1", object: "charge", payment_intent: "pi_test_1", amount_refunded: 16950, refunded: true,
        refunds: { object: "list", data: [{ id: "re_test_1", reason: "requested_by_customer" }] },
      });

      await service.handleWebhook(body, signature);

      expect(prisma.affiliateCommission.findMany).toHaveBeenCalledWith({ where: { stripe_payment_intent_id: { startsWith: "pi_test_1:" } } });
      expect(prisma.affiliateCommission.update).toHaveBeenCalledTimes(1);
      expect(prisma.affiliateCommission.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "comm-a" } }));
      expect(prisma.application.update).toHaveBeenCalledWith({ where: { id: "app-1" }, data: { status: "rejected" } });
      expect(prisma.courseEnrollment.delete).toHaveBeenCalledWith({ where: { id: "ce-1" } });
      expect(mail.sendRefundConfirmation).toHaveBeenCalledWith(expect.objectContaining({
        amount: 169.5, accessRevoked: true, itemName: "Order (2 items): AIP — AI Practitioner; Course: Intro to AI",
      }));
    });

    // Session side: createCartCheckoutSession.
    function buildCartService(opts: { promo?: (code: string, subtotal: number, ctx: any) => any; promoUsesLeft?: number; currencyCode?: string; memberDiscount?: number; includedCourses?: Record<string, string>; certIncludes?: { course_title: string; acronym: string }; certFeeIncludedBy?: string } = {}) {
      const courses: Record<string, any> = {
        "course-1": { id: "course-1", title: "Intro to AI", subtitle: "Start here", price: "50.00", is_listed: true, created_by: null, category: null, regional_prices: null },
        "course-free": { id: "course-free", title: "Free Primer", price: "0", is_listed: true, created_by: null, category: null, regional_prices: null },
      };
      const certs: Record<string, any> = {
        aip: { id: "cert-1", slug: "aip", title: "AI Practitioner", acronym: "AIP", description: "The core credential", price: "100.00", status: "active", regional_prices: { CAD: { price: 150 } } },
      };
      const prisma: any = {
        $queryRawUnsafe: jest.fn().mockImplementation((sql: string, id: string) => {
          if (sql.includes("FROM lms.course_cert_recommendations")) return Promise.resolve(opts.certIncludes ? [opts.certIncludes] : []);
          if (sql.includes("FROM lms.courses")) return Promise.resolve(courses[id] ? [courses[id]] : []);
          return Promise.resolve([]); // not already enrolled
        }),
        $executeRawUnsafe: jest.fn().mockResolvedValue(1),
        certification: { findUnique: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(certs[where.slug] ?? null)) },
        enrollment: { findFirst: jest.fn().mockResolvedValue(null) },
        application: { findFirst: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}) },
        user: { findUnique: jest.fn().mockResolvedValue({ id: "user-1", email: "student@test.com", profile: { first_name: "Jane", last_name: "Doe" } }) },
        cartItem: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      const promoCodes = {
        validate: jest.fn().mockImplementation((code: string, subtotal: number, ctx: any) =>
          Promise.resolve(opts.promo ? opts.promo(code, subtotal, ctx) : { valid: false, discount_amount: 0, message: "Invalid promo code" })),
        remainingUses: jest.fn().mockResolvedValue(opts.promoUsesLeft ?? Infinity),
        incrementUsed: jest.fn().mockResolvedValue(undefined),
      } as any;
      const mail = { sendFreeEnrollmentConfirmation: jest.fn().mockResolvedValue(undefined) } as any;
      const settings = { getAll: jest.fn().mockResolvedValue({ stripe_secret_key: STRIPE_KEY, stripe_webhook_secret: WEBHOOK_SECRET }) } as any;
      const config = { get: jest.fn().mockImplementation((k: string) => (k === "frontendUrl" ? "https://paii.test" : undefined)) } as any;
      const prepCourses = {
        canViewPrivateCourse: jest.fn().mockResolvedValue(true),
        assertPrerequisitesMet: jest.fn().mockResolvedValue(undefined),
        assertNotIncludedInCertification: jest.fn().mockImplementation((_userId: string, courseId: string) => {
          const acronym = opts.includedCourses?.[courseId];
          return acronym
            ? Promise.reject(new BadRequestException(`This course is already included with your ${acronym} enrollment, so there's nothing to buy.`))
            : Promise.resolve(undefined);
        }),
        // What cart/purchase-eligibility.ts reads to decide the same thing.
        getIncludingCertification: jest.fn().mockImplementation((_userId: string, courseId: string) => {
          const acronym = opts.includedCourses?.[courseId];
          return Promise.resolve(acronym ? { id: "cert-x", acronym, title: acronym, enrollment_id: "enr-x" } : null);
        }),
        getMemberDiscount: jest.fn().mockResolvedValue({ percentage: opts.memberDiscount ?? 0, certification: null }),
        // A paid course whose price covers this certification's fee.
        getCourseIncludingCertificationFee: jest.fn().mockResolvedValue(opts.certFeeIncludedBy ? { id: "course-paid", title: opts.certFeeIncludedBy } : null),
      } as any;
      const institutions = {
        hasActiveAccessPassSeat: jest.fn().mockResolvedValue(false),
        findApplicableCertificationDeal: jest.fn().mockResolvedValue(null),
      } as any;
      const memberships = {
        getFreeCourseEligibility: jest.fn().mockResolvedValue({ eligible: false }),
        getDiscountForCourse: jest.fn().mockResolvedValue(null),
        getFreeCertificationEligibility: jest.fn().mockResolvedValue({ eligible: false }),
        getDiscountForCertification: jest.fn().mockResolvedValue(null),
      } as any;
      const currencyService = {
        resolveForCheckout: jest.fn().mockImplementation((base: number, regional: any, requested?: string) => {
          const code = (requested || "USD").toUpperCase();
          if (code === "USD") return Promise.resolve({ currency_code: "USD", amount: base });
          if (regional?.[code]?.price) return Promise.resolve({ currency_code: code, amount: regional[code].price });
          return Promise.resolve({ currency_code: code, amount: Math.round(base * 1.4 * 100) / 100 });
        }),
      } as any;
      const stub = {} as any;
      const service = new PaymentsService(
        prisma, config, promoCodes, mail, settings, stub, prepCourses, stub,
        stub, institutions, stub, currencyService, memberships,
      );
      return { service, prisma, promoCodes, mail, currencyService, prepCourses };
    }

    it("refuses to sell a course that a certification the student is enrolled in already includes", async () => {
      const { service, prisma } = buildCartService({ includedCourses: { "course-1": "CAIP" } });

      await expect(service.createCourseCheckoutSession("user-1", "course-1"))
        .rejects.toThrow("already included with your CAIP enrollment");
      expect(mockSessionsCreate).not.toHaveBeenCalled();
      expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
    });

    it("refuses a free enrollment in a course that a certification already includes", async () => {
      const { service, prisma, mail } = buildCartService({ includedCourses: { "course-free": "CAIP" } });

      await expect(service.createCourseCheckoutSession("user-1", "course-free"))
        .rejects.toThrow("already included with your CAIP enrollment");
      expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
      expect(mail.sendFreeEnrollmentConfirmation).not.toHaveBeenCalled();
    });

    it("refuses a cart holding a certification and a course that certification includes", async () => {
      const { service } = buildCartService({ certIncludes: { course_title: "Intro to AI", acronym: "AIP" } });

      await expect(service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] }))
        .rejects.toThrow('"Intro to AI" is included with AIP');
      expect(mockSessionsCreate).not.toHaveBeenCalled();
    });

    it("puts a certification and a course into one session, one line item each", async () => {
      const { service } = buildCartService();

      const result = await service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] });

      expect(result).toEqual(expect.objectContaining({ checkout_url: "https://checkout.stripe.com/c/pay/cs_cart_1", session_id: "cs_cart_1" }));
      expect(mockSessionsCreate).toHaveBeenCalledTimes(1);
      const params = mockSessionsCreate.mock.calls[0][0];
      expect(params.mode).toBe("payment");
      expect(params.customer_email).toBe("student@test.com");
      expect(params.automatic_tax).toEqual({ enabled: true });
      expect(params.line_items).toEqual([
        { price_data: { currency: "usd", unit_amount: 10000, tax_behavior: "exclusive", product_data: { name: "AI Practitioner (AIP) — PAII Certification", description: "The core credential" } }, quantity: 1 },
        { price_data: { currency: "usd", unit_amount: 5000, tax_behavior: "exclusive", product_data: { name: "Intro to AI", description: "Start here" } }, quantity: 1 },
      ]);
      expect(params.metadata).toEqual(expect.objectContaining({ user_id: "user-1", checkout_type: "cart", item_count: "2", promo_code: "" }));
      expect(JSON.parse(params.metadata.item_0)).toEqual({ t: "cert", id: "cert-1", a: "100.00" });
      expect(JSON.parse(params.metadata.item_1)).toEqual({ t: "course", id: "course-1", a: "50.00" });
      expect(params.success_url).toBe("https://paii.test/cart/success?session_id={CHECKOUT_SESSION_ID}&type=mixed");
      expect(params.cancel_url).toBe("https://paii.test/cart?checkout=cancelled");
    });

    it("applies an item-scoped promo code only to the items it's valid for", async () => {
      const { service } = buildCartService({
        promo: (_code, subtotal, ctx) => ctx.courseId === "course-1"
          ? { valid: true, discount_amount: subtotal * 0.2, message: "20% off applied", promo_id: "promo-20" }
          : { valid: false, discount_amount: 0, message: "This promo code is not valid for this item" },
      });

      await service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] }, "SAVE20");

      const params = mockSessionsCreate.mock.calls[0][0];
      expect(params.line_items.map((l: any) => l.price_data.unit_amount)).toEqual([10000, 4000]);
      expect(JSON.parse(params.metadata.item_1)).toEqual({ t: "course", id: "course-1", a: "40.00", p: "promo-20" });
      expect(JSON.parse(params.metadata.item_0).p).toBeUndefined();
      expect(params.metadata.promo_code).toBe("SAVE20");
    });

    it("never discounts more items than the promo code has uses left", async () => {
      const { service } = buildCartService({
        promoUsesLeft: 1,
        promo: (_code, subtotal) => ({ valid: true, discount_amount: subtotal * 0.5, message: "50% off applied", promo_id: "promo-once" }),
      });

      await service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] }, "ONCE");

      const params = mockSessionsCreate.mock.calls[0][0];
      expect(params.line_items.map((l: any) => l.price_data.unit_amount)).toEqual([5000, 5000]);
      expect(JSON.parse(params.metadata.item_0).p).toBe("promo-once");
      expect(JSON.parse(params.metadata.item_1).p).toBeUndefined();
    });

    it("refuses a promo code that fits none of the items, as a single checkout would", async () => {
      const { service } = buildCartService();

      await expect(service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] }, "NOPE"))
        .rejects.toThrow("Invalid promo code");
      expect(mockSessionsCreate).not.toHaveBeenCalled();
    });

    it("charges every line in the chosen currency, regional prices first", async () => {
      const { service } = buildCartService();

      await service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] }, undefined, undefined, "CAD");

      const params = mockSessionsCreate.mock.calls[0][0];
      expect(params.line_items.map((l: any) => [l.price_data.currency, l.price_data.unit_amount])).toEqual([["cad", 15000], ["cad", 7000]]);
    });

    it("keeps the member discount on a course line", async () => {
      const { service } = buildCartService({ memberDiscount: 10 });

      await service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] });

      const params = mockSessionsCreate.mock.calls[0][0];
      expect(params.line_items[1].price_data.unit_amount).toBe(4500);
    });

    it("enrolls free items directly and sends a lone paid item through its usual checkout", async () => {
      const { service, prisma, mail } = buildCartService();

      const result: any = await service.createCartCheckoutSession("user-1", { course_ids: ["course-free", "course-1"] });

      expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO lms.course_enrollments"), "user-1", "course-free", null, 0, null);
      expect(mail.sendFreeEnrollmentConfirmation).toHaveBeenCalledWith(expect.objectContaining({ itemName: "Free Primer" }));
      expect(result.free_items).toEqual([{ type: "course", id: "course-free", title: "Free Primer", enrolled: true }]);
      // The single paid course went through the existing single-course checkout.
      const params = mockSessionsCreate.mock.calls[0][0];
      expect(params.metadata).toEqual(expect.objectContaining({ checkout_type: "course", course_id: "course-1" }));
      expect(params.line_items).toHaveLength(1);
    });

    it("charges nothing for a certification whose fee came with a course the student paid for", async () => {
      const { service, prisma, mail, prepCourses } = buildCartService({ certFeeIncludedBy: "AIP Prep Course" });

      const result: any = await service.createCartCheckoutSession("user-1", { course_ids: ["course-1"], certification_slugs: ["aip"] });

      expect(prepCourses.getCourseIncludingCertificationFee).toHaveBeenCalledWith("user-1", "cert-1");
      expect(prisma.application.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({ certification_id: "cert-1", amount_paid: 0, payment_status: "succeeded", status: "payment_submitted" }),
      }));
      expect(mail.sendFreeEnrollmentConfirmation).toHaveBeenCalledWith(expect.objectContaining({ type: "certification" }));
      expect(result.free_items).toEqual([expect.objectContaining({ type: "certification", id: "cert-1" })]);
      // Only the course is charged.
      const params = mockSessionsCreate.mock.calls[0][0];
      expect(params.metadata).toEqual(expect.objectContaining({ checkout_type: "course", course_id: "course-1" }));
      expect(params.line_items).toHaveLength(1);
    });

    it("refuses an empty cart and one that's too big", async () => {
      const { service } = buildCartService();
      await expect(service.createCartCheckoutSession("user-1", {})).rejects.toThrow("no items");
      const many = Array.from({ length: 21 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`);
      await expect(service.createCartCheckoutSession("user-1", { course_ids: many })).rejects.toThrow("up to 20 items");
    });
  });
});
