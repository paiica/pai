import { MembershipsService } from "./memberships.service";

describe("MembershipsService", () => {
  function buildPlan(overrides: Partial<any> = {}) {
    return {
      id: "plan-1", name: "Professional Member", price: 99, currency: "USD",
      billing_frequency: "monthly", duration_days: null,
      free_courses: [{ id: "fc-1", plan_id: "plan-1", course_id: "course-1", category: null }],
      discount_rules: [{ id: "dr-1", plan_id: "plan-1", scope: "all_courses", course_id: null, certification_id: null, category: null, discount_type: "percentage", discount_value: 20 }],
      ...overrides,
    };
  }

  function buildMembership(overrides: Partial<any> = {}) {
    return {
      id: "membership-1", membership_number: "PAII-MEM-2026-ABCDEF", user_id: "user-1", plan_id: "plan-1",
      status: "active", payment_status: "paid", assignment_source: "self_purchase",
      started_at: new Date(), expires_at: new Date(Date.now() + 30 * 86400000),
      amount_paid: 99, currency: "USD", granted_by: null, grant_reason: null,
      plan: buildPlan(),
      ...overrides,
    };
  }

  function buildService(opts: { memberships?: any[] } = {}) {
    let memberships = opts.memberships ?? [];

    const prisma = {
      userMembership: {
        findFirst: jest.fn().mockImplementation(({ where }: any) => {
          return Promise.resolve(memberships.find((m) =>
            (!where.user_id || m.user_id === where.user_id) &&
            (!where.status || m.status === where.status) &&
            (!where.stripe_subscription_id || m.stripe_subscription_id === where.stripe_subscription_id),
          ) ?? null);
        }),
        findUnique: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(memberships.find((m) => m.id === where.id) ?? null)),
        findMany: jest.fn().mockImplementation(({ where }: any = {}) => {
          return Promise.resolve(memberships.filter((m) =>
            (!where?.status || m.status === where.status) &&
            (!where?.expires_at?.lte || (m.expires_at && m.expires_at <= where.expires_at.lte)),
          ));
        }),
        create: jest.fn().mockImplementation(({ data }: any) => {
          const created = { ...buildMembership(data), ...data, plan: buildPlan(), user: { email: "student@test.com", profile: { first_name: "Jane" } } };
          memberships.push(created);
          return Promise.resolve(created);
        }),
        update: jest.fn().mockImplementation(({ where, data }: any) => {
          const idx = memberships.findIndex((m) => m.id === where.id);
          memberships[idx] = { ...memberships[idx], ...data };
          return Promise.resolve(memberships[idx]);
        }),
        count: jest.fn().mockImplementation(({ where }: any = {}) => {
          return Promise.resolve(memberships.filter((m) => !where || (!where.status || m.status === where.status) && (!where.payment_status || m.payment_status === where.payment_status)).length);
        }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      membershipPlan: {
        findUnique: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(where.id === "plan-1" ? buildPlan() : null)),
        findMany: jest.fn().mockResolvedValue([]),
      },
      user: {
        findUnique: jest.fn().mockImplementation(({ where }: any) => {
          if (where.email === "existing@test.com") return Promise.resolve({ id: "user-2", email: "existing@test.com", profile: { first_name: "Jane" } });
          return Promise.resolve(null);
        }),
      },
    } as any;

    const auditLog = { log: jest.fn().mockResolvedValue(undefined) } as any;
    const mail = {
      sendMembershipComplimentaryGranted: jest.fn().mockResolvedValue(undefined),
      sendMembershipExpired: jest.fn().mockResolvedValue(undefined),
      sendMembershipExpirationReminder: jest.fn().mockResolvedValue(undefined),
      sendMembershipUpgrade: jest.fn().mockResolvedValue(undefined),
    } as any;

    const institutions = { inviteStudent: jest.fn().mockResolvedValue(undefined) } as any;

    const service = new MembershipsService(prisma, auditLog, mail, institutions);
    return { service, prisma, auditLog, mail, memberships, institutions };
  }

  // 1. Admin grants an individual complimentary membership
  it("grants a complimentary membership without creating a Payment, recording who granted it and why", async () => {
    const { service, mail } = buildService();
    const membership = await service.adminGrantIndividual("user-1", { plan_id: "plan-1", complimentary: true, reason: "Scholarship recipient" }, "admin-1");
    expect(membership.payment_status).toBe("complimentary");
    expect(membership.amount_paid).toBe(0);
    expect(membership.granted_by).toBe("admin-1");
    expect(membership.grant_reason).toBe("Scholarship recipient");
    expect(mail.sendMembershipComplimentaryGranted).toHaveBeenCalled();
  });

  it("requires a reason for a complimentary grant", async () => {
    const { service } = buildService();
    await expect(service.adminGrantIndividual("user-1", { plan_id: "plan-1", complimentary: true }, "admin-1")).rejects.toThrow("A reason is required");
  });

  it("refuses to grant a second active membership to the same student", async () => {
    const { service } = buildService({ memberships: [buildMembership()] });
    await expect(service.adminGrantIndividual("user-1", { plan_id: "plan-1", complimentary: true, reason: "test" }, "admin-1")).rejects.toThrow("already has an active membership");
  });

  // 2. Bulk assign with a not-found email in the batch
  it("reports not-found, invalid, and already-member emails separately from successes in a bulk assignment", async () => {
    const { service } = buildService({ memberships: [buildMembership({ user_id: "user-2" })] });
    const report = await service.adminBulkAssign(
      ["existing@test.com", "nobody@test.com", "not-an-email"],
      "plan-1",
      { complimentary: true, reason: "Bulk grant" },
      "admin-1",
    );
    expect(report.already_member).toContain("existing@test.com");
    expect(report.not_found).toContain("nobody@test.com");
    expect(report.invalid).toContain("not-an-email");
    expect(report.succeeded).toHaveLength(0);
  });

  // 8. A member accesses an eligible free course / a non-member is blocked
  it("grants free-course eligibility only to a user with an active membership whose plan includes that course", async () => {
    const { service } = buildService({ memberships: [buildMembership()] });
    const eligible = await service.getFreeCourseEligibility("user-1", "course-1");
    expect(eligible.eligible).toBe(true);
    expect(eligible.membershipId).toBe("membership-1");

    const ineligibleCourse = await service.getFreeCourseEligibility("user-1", "course-999");
    expect(ineligibleCourse.eligible).toBe(false);

    const nonMember = await service.getFreeCourseEligibility("user-2", "course-1");
    expect(nonMember.eligible).toBe(false);
  });

  it("applies a membership's course discount rule for an active member", async () => {
    const { service } = buildService({ memberships: [buildMembership()] });
    const discount = await service.getDiscountForCourse("user-1", "course-1");
    expect(discount).toEqual({ discount_type: "percentage", discount_value: 20 });
  });

  // An expired membership (status flipped by the cron, or expires_at already
  // past even if status hasn't caught up yet) must never grant NEW free
  // access — this is the real-time safety net the service's own comment
  // describes, independent of cron timing.
  it("denies free-course eligibility for a membership whose expires_at has already passed, even if status still says active", async () => {
    const { service } = buildService({ memberships: [buildMembership({ expires_at: new Date(Date.now() - 86400000) })] });
    const eligible = await service.getFreeCourseEligibility("user-1", "course-1");
    expect(eligible.eligible).toBe(false);
  });

  // 13. Admin extends a membership
  it("extends a membership's expiry date and logs the change", async () => {
    const { service, auditLog, prisma } = buildService({ memberships: [buildMembership()] });
    const newDate = new Date(Date.now() + 90 * 86400000).toISOString();
    const updated = await service.adminExtend("membership-1", newDate, "admin-1");
    expect(updated.expires_at!.toISOString()).toBe(newDate);
    expect(auditLog.log).toHaveBeenCalledWith(expect.objectContaining({ action: "membership.extended" }));
  });

  // Admin suspends then reactivates
  it("suspends a membership (requires a reason) and allows reactivating it afterward", async () => {
    const { service } = buildService({ memberships: [buildMembership()] });
    await expect(service.adminSuspend("membership-1", "", "admin-1")).rejects.toThrow("A reason is required");
    const suspended = await service.adminSuspend("membership-1", "Suspicious activity", "admin-1");
    expect(suspended.status).toBe("suspended");
    const reactivated = await service.adminReactivate("membership-1", "admin-1");
    expect(reactivated.status).toBe("active");
  });

  it("refuses to reactivate a membership that isn't suspended", async () => {
    const { service } = buildService({ memberships: [buildMembership({ status: "active" })] });
    await expect(service.adminReactivate("membership-1", "admin-1")).rejects.toThrow("Only a suspended membership");
  });

  // Admin revokes a membership
  it("revokes a membership immediately, requiring a reason", async () => {
    const { service } = buildService({ memberships: [buildMembership()] });
    await expect(service.adminRevoke("membership-1", "", "admin-1")).rejects.toThrow("A reason is required");
    const revoked = await service.adminRevoke("membership-1", "Fraudulent payment", "admin-1");
    expect(revoked.status).toBe("cancelled");
    expect(revoked.expires_at!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  // Complimentary memberships must never contribute to revenue sums
  it("excludes complimentary memberships from monthly/annual revenue in the admin overview", async () => {
    const { service, prisma } = buildService({
      memberships: [
        buildMembership({ id: "m-paid", payment_status: "paid", amount_paid: 99, created_at: new Date() }),
        buildMembership({ id: "m-comp", payment_status: "complimentary", amount_paid: 0, created_at: new Date() }),
      ],
    });
    prisma.userMembership.findMany.mockImplementation(({ where }: any = {}) => {
      if (where?.payment_status === "paid") return Promise.resolve([{ amount_paid: 99, currency: "USD", created_at: new Date() }]);
      return Promise.resolve([]);
    });
    const overview = await service.adminOverview();
    expect(overview.monthly_revenue).toBe(99);
  });
});
