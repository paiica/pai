import { CertificatesService } from "./certificates.service";

describe("CertificatesService — centralized certification eligibility engine", () => {
  function buildEnrollment(overrides: Partial<any> = {}) {
    return {
      id: "enrollment-1",
      user_id: "user-1",
      certification_id: "cert-1",
      progress_percentage: 100,
      exam_exempt: false,
      exam_exempt_reason: null,
      exam_exempt_by: null,
      exam_exempt_at: null,
      certification_fee_waived: false,
      certification_fee_waived_reason: null,
      certification_fee_waived_by: null,
      certification_fee_waived_at: null,
      certification_payment_status: "pending",
      certification_paid_at: null,
      certification_marked_paid_by: null,
      certification: { price: 49, title: "AI Practitioner", acronym: "AIP", validity_years: 2 },
      certificate: null,
      user: { email: "student@test.com", profile: { first_name: "Jane" } },
      ...overrides,
    };
  }

  function buildService(opts: {
    enrollment?: Partial<any>;
    passedAttempt?: any;
    failedAttempt?: any;
  } = {}) {
    // Mutable, so an update made mid-method (e.g. waiveFee's own update) is
    // visible to the very next findUnique call the same method makes (e.g.
    // tryAutoIssue's internal getEligibility re-fetch) — matches real Prisma
    // behavior against a real DB, which a single static mockResolvedValue
    // would not.
    let currentEnrollment = buildEnrollment(opts.enrollment);
    const passedAttempt = opts.passedAttempt ?? null;
    const failedAttempt = opts.failedAttempt ?? null;

    const enrollmentUpdateMock = jest.fn().mockImplementation(({ data }: any) => {
      currentEnrollment = { ...currentEnrollment, ...data };
      return currentEnrollment;
    });
    const certificateCreateMock = jest.fn().mockResolvedValue({
      id: "cert-row-1", user_id: currentEnrollment.user_id, enrollment_id: currentEnrollment.id,
      certificate_number: "PAII-AIP-2026-ABC123", expires_at: new Date(), verification_url: "https://paii.ca/verify?id=x",
    });

    const prisma = {
      enrollment: {
        findUnique: jest.fn().mockImplementation(() => Promise.resolve(currentEnrollment)),
        update: enrollmentUpdateMock,
      },
      certificate: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: certificateCreateMock,
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "payment-1" }),
      },
      courseCertRecommendation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      enrollmentCourseWaiver: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      examAttempt: {
        findFirst: jest.fn().mockImplementation(({ where }: any) => {
          if (where.status === "passed") return Promise.resolve(passedAttempt);
          if (where.status === "failed") return Promise.resolve(failedAttempt);
          return Promise.resolve(null);
        }),
      },
      $transaction: jest.fn((ops: any[]) => Promise.all(ops)),
    } as any;

    const mail = {
      sendCertificateIssued: jest.fn().mockResolvedValue(undefined),
      sendExamExemptionGranted: jest.fn().mockResolvedValue(undefined),
      sendExamExemptionRevoked: jest.fn().mockResolvedValue(undefined),
      sendCertificationFeeWaived: jest.fn().mockResolvedValue(undefined),
      sendCertificationFeeWaiverRemoved: jest.fn().mockResolvedValue(undefined),
      sendCertificationPaymentMarkedPaid: jest.fn().mockResolvedValue(undefined),
      sendCourseWaiverGranted: jest.fn().mockResolvedValue(undefined),
    } as any;
    const auditLog = { log: jest.fn().mockResolvedValue(undefined) } as any;
    const memberships = { getDiscountForCertification: jest.fn().mockResolvedValue(null) } as any;

    const service = new CertificatesService(prisma, mail, auditLog, memberships);
    return { service, prisma, mail, auditLog, memberships, enrollment: currentEnrollment, certificateCreateMock };
  }

  // 1. Paid course + paid/included certification
  it("issues a certificate once the exam is passed and the certification fee is paid", async () => {
    const { service, certificateCreateMock } = buildService({
      passedAttempt: { score_percentage: 92 },
      enrollment: { certification_payment_status: "succeeded" },
    });
    const cert = await service.tryAutoIssue("enrollment-1", 92);
    expect(cert).not.toBeNull();
    expect(certificateCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ exam_score: 92 }),
    }));
  });

  // 2. Free course + paid certification (payment still pending)
  it("blocks issuance when the exam is passed but the certification fee is still pending", async () => {
    const { service, certificateCreateMock } = buildService({
      passedAttempt: { score_percentage: 88 },
      enrollment: { certification_payment_status: "pending" },
    });
    const cert = await service.tryAutoIssue("enrollment-1", 88);
    expect(cert).toBeNull();
    expect(certificateCreateMock).not.toHaveBeenCalled();
  });

  // 3. Free course + free certification
  it("treats a $0 certification price as fee_paid, issuing immediately once the exam passes", async () => {
    const { service, certificateCreateMock } = buildService({
      passedAttempt: { score_percentage: 75 },
      enrollment: { certification_payment_status: "pending", certification: { price: 0, title: "Free Cert" } },
    });
    const eligibility = await service.getEligibility("enrollment-1");
    expect(eligibility.fee_paid).toBe(true);
    const cert = await service.tryAutoIssue("enrollment-1", 75);
    expect(cert).not.toBeNull();
    expect(certificateCreateMock).toHaveBeenCalled();
  });

  // 4. Free course + exam exemption + paid certification
  it("issues on exam_exempt alone with no passed attempt, once the fee is separately paid", async () => {
    const { service, certificateCreateMock } = buildService({
      enrollment: { exam_exempt: true, certification_payment_status: "succeeded" },
    });
    const eligibility = await service.getEligibility("enrollment-1");
    expect(eligibility.exam_status).toBe("exempt");
    expect(eligibility.eligible_to_issue).toBe(true);
    const cert = await service.tryAutoIssue("enrollment-1");
    expect(cert).not.toBeNull();
    expect(certificateCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ exam_score: null }),
    }));
  });

  // 5. Free course + exam exemption + waived certification fee
  it("issues when both exam_exempt and certification_fee_waived are true with no payment at all", async () => {
    const { service, certificateCreateMock } = buildService({
      enrollment: { exam_exempt: true, certification_fee_waived: true, certification_payment_status: "pending" },
    });
    const cert = await service.tryAutoIssue("enrollment-1");
    expect(cert).not.toBeNull();
    expect(certificateCreateMock).toHaveBeenCalled();
  });

  // 6. Student who has not completed all required courses
  it("blocks issuance when required courses are incomplete, regardless of exam/fee status", async () => {
    const { service, certificateCreateMock } = buildService({
      passedAttempt: { score_percentage: 90 },
      enrollment: { progress_percentage: 50, certification_payment_status: "succeeded" },
    });
    const eligibility = await service.getEligibility("enrollment-1");
    expect(eligibility.course_completion).toBe(false);
    expect(eligibility.blocking_reasons).toContain("Required course(s) not yet completed");
    const cert = await service.tryAutoIssue("enrollment-1", 90);
    expect(cert).toBeNull();
    expect(certificateCreateMock).not.toHaveBeenCalled();
  });

  // 7. Student whose exam exemption is revoked
  it("reflects exam requirement as blocking once an exemption is revoked with no passed attempt", async () => {
    const { service, prisma } = buildService({ enrollment: { exam_exempt: true } });
    await service.revokeExamExemption("enrollment-1", "admin-1", "granted in error");
    // Re-fetch reflects the post-revoke state for the next eligibility check
    prisma.enrollment.findUnique.mockResolvedValue(buildEnrollment({ exam_exempt: false }));
    const eligibility = await service.getEligibility("enrollment-1");
    expect(eligibility.blocking_reasons).toContain("Examination not yet passed or exempted");
  });

  it("refuses to revoke an exam exemption once a certificate has already been issued on its basis", async () => {
    const { service, prisma } = buildService({
      enrollment: { exam_exempt: true, certificate: { id: "cert-row-1" } },
    });
    await expect(service.revokeExamExemption("enrollment-1", "admin-1")).rejects.toThrow(
      "A certificate has already been issued",
    );
  });

  // 8. Student whose certification payment fails
  it("distinguishes a failed payment from a simply-pending one in blocking reasons", async () => {
    const { service } = buildService({
      passedAttempt: { score_percentage: 80 },
      enrollment: { certification_payment_status: "failed" },
    });
    const eligibility = await service.getEligibility("enrollment-1");
    expect(eligibility.fee_paid).toBe(false);
    expect(eligibility.blocking_reasons).toContain("Certification payment failed");
  });

  // 9. Administrator manually issues a certificate
  it("force-issues bypassing eligibility entirely, requires a reason, and logs a distinct audit action", async () => {
    const { service, certificateCreateMock, auditLog } = buildService({
      enrollment: { certification_payment_status: "pending" }, // deliberately ineligible
    });
    await expect(service.forceIssue("enrollment-1", "superadmin-1", "")).rejects.toThrow(
      "A reason is required",
    );
    const cert = await service.forceIssue("enrollment-1", "superadmin-1", "Goodwill certificate, approved by leadership");
    expect(cert).toBeTruthy();
    expect(certificateCreateMock).toHaveBeenCalled();
    expect(auditLog.log).toHaveBeenCalledWith(expect.objectContaining({ action: "certificate.issued_forced" }));
  });

  it("issues automatically once an admin waives the fee on an otherwise-eligible enrollment", async () => {
    const { service, certificateCreateMock } = buildService({
      passedAttempt: { score_percentage: 85 },
      enrollment: { certification_payment_status: "pending" },
    });
    await service.waiveFee("enrollment-1", "admin-1", "Scholarship recipient");
    expect(certificateCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ exam_score: 85 }), // preserves the real exam score, not null
    }));
  });

  // 10. Student with existing enrollment before this feature was introduced
  it("treats a pre-migration enrollment (backfilled certification_payment_status) as fee_paid", async () => {
    const { service } = buildService({
      passedAttempt: { score_percentage: 100 },
      enrollment: {
        // Exactly what the migration backfill produces for every historical row.
        exam_exempt: false, certification_fee_waived: false, certification_payment_status: "succeeded",
      },
    });
    const eligibility = await service.getEligibility("enrollment-1");
    expect(eligibility.fee_paid).toBe(true);
    expect(eligibility.eligible_to_issue).toBe(true);
  });
});
