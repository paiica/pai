import { BadRequestException } from "@nestjs/common";
import { PaymentType, PaymentStatus } from "@prisma/client";

// The real Stripe SDK verifies webhook signatures (so these tests sign events
// exactly the way Stripe does), but every call that would reach Stripe's
// servers is replaced. Nothing here touches the network or a database.
const mockPaymentIntentsRetrieve = jest.fn();
jest.mock("stripe", () => {
  const actual = jest.requireActual("stripe");
  const RealStripe = actual.default ?? actual;
  function MockStripe(this: any, key: string, opts: any) {
    const instance = new RealStripe(key, opts);
    instance.paymentIntents = { retrieve: mockPaymentIntentsRetrieve };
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
        delete: jest.fn().mockResolvedValue({}),
      },
      courseInvitation: { update: jest.fn().mockResolvedValue({}) },
      application: {
        findFirst: jest.fn().mockResolvedValue(opts.application ?? null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "app-new" }),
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
      affiliateCommission: { findUnique: jest.fn().mockResolvedValue(null), update: jest.fn() },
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

      expect(prisma.application.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          user_id: "user-1", certification_id: "cert-1", status: "payment_submitted",
          full_name: "Jane Doe", payment_status: "succeeded", amount_paid: 49,
        }),
      });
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
      expect(prisma.application.create).not.toHaveBeenCalled();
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
});
