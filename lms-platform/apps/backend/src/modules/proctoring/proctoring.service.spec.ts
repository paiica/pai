import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ProctoringService } from "./proctoring.service";
import { answeredCount, proctorIceServers, resumedTimeLimitSeconds } from "./proctoring-rules";

describe("proctoring rules", () => {
  it("adds the whole paused span to the time limit on resume", () => {
    const pausedAt = new Date("2026-12-31T10:00:00Z");
    expect(resumedTimeLimitSeconds(3600, pausedAt, pausedAt.getTime() + 125_400)).toBe(3600 + 126);
    expect(resumedTimeLimitSeconds(null, pausedAt)).toBeNull();
  });

  it("counts answered questions like the exam room does", () => {
    expect(answeredCount({ q1: 0, q2: "", q3: [], q4: {}, q5: ["a"], q6: { l: "r" }, q7: "text", __position: { currentIdx: 3 } })).toBe(4);
    expect(answeredCount(null)).toBe(0);
  });

  it("uses public STUN, plus a TURN relay only when one is configured", () => {
    expect(proctorIceServers({})).toHaveLength(1);
    const withTurn = proctorIceServers({ PROCTOR_TURN_URLS: "turn:t.example:3478, turns:t.example:5349", PROCTOR_TURN_USERNAME: "u", PROCTOR_TURN_CREDENTIAL: "c" });
    expect(withTurn[1]).toEqual({ urls: ["turn:t.example:3478", "turns:t.example:5349"], username: "u", credential: "c" });
  });
});

describe("ProctoringService", () => {
  const startedAt = new Date(Date.now() - 10 * 60 * 1000);

  function build(attempt: any = { id: "att-1", user_id: "stu-1", status: "in_progress", started_at: startedAt, time_limit_seconds: 3600, paused_at: null }) {
    const prisma: any = {
      examAttempt: {
        findUnique: jest.fn().mockResolvedValue(attempt),
        findFirst: jest.fn().mockResolvedValue(attempt),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      proctorAction: {
        create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: "act-1", ...data })),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      proctorSignal: {
        create: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue({ id: "sig-1" }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const auditLog: any = { log: jest.fn().mockResolvedValue(undefined) };
    return { service: new ProctoringService(prisma, auditLog), prisma, auditLog };
  }

  it("records a warning for the student to acknowledge", async () => {
    const { service, prisma } = build();
    await service.warn("proc-1", "att-1", "  Please keep your face in view.  ");
    expect(prisma.proctorAction.create).toHaveBeenCalledWith({
      data: { attempt_id: "att-1", kind: "warning", message: "Please keep your face in view.", created_by: "proc-1" },
    });
  });

  it("refuses an empty warning and any action on a finished exam", async () => {
    const { service } = build();
    await expect(service.warn("proc-1", "att-1", "   ")).rejects.toBeInstanceOf(BadRequestException);
    const finished = build({ id: "att-1", user_id: "stu-1", status: "failed", started_at: startedAt, time_limit_seconds: 3600, paused_at: null });
    await expect(finished.service.warn("proc-1", "att-1", "Hi")).rejects.toThrow("already ended");
    await expect(finished.service.terminate("proc-1", "att-1", "Phone")).rejects.toThrow("already ended");
  });

  it("pauses only a running, unpaused exam", async () => {
    const { service, prisma } = build();
    await service.pause("proc-1", "att-1", "Show me your desk, please.");
    expect(prisma.examAttempt.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "att-1", status: "in_progress", paused_at: null },
    }));
    expect(prisma.proctorAction.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "pause", message: "Show me your desk, please." }) });

    const paused = build({ id: "att-1", user_id: "stu-1", status: "in_progress", started_at: startedAt, time_limit_seconds: 3600, paused_at: new Date() });
    await expect(paused.service.pause("proc-1", "att-1", null)).rejects.toThrow("already paused");
  });

  it("gives the paused time back on resume, guarded against a double resume", async () => {
    const pausedAt = new Date(Date.now() - 90_000);
    const { service, prisma } = build({ id: "att-1", user_id: "stu-1", status: "in_progress", started_at: startedAt, time_limit_seconds: 3600, paused_at: pausedAt });
    const res = await service.resume("proc-1", "att-1");
    expect(res.time_limit_seconds).toBeGreaterThanOrEqual(3690);
    expect(res.time_limit_seconds).toBeLessThanOrEqual(3692);
    expect(prisma.examAttempt.updateMany).toHaveBeenCalledWith({
      where: { id: "att-1", status: "in_progress", paused_at: pausedAt },
      data: { paused_at: null, time_limit_seconds: res.time_limit_seconds },
    });

    prisma.examAttempt.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.resume("proc-1", "att-1")).rejects.toThrow("already resumed");
  });

  it("terminates as a failed attempt with who and why, and audits it", async () => {
    const { service, prisma, auditLog } = build();
    await service.terminate("proc-1", "att-1", "A second person was helping");
    const call = prisma.examAttempt.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "att-1", status: "in_progress" });
    expect(call.data).toEqual(expect.objectContaining({
      status: "failed", passed: false, score_percentage: 0, paused_at: null,
      terminated_by: "proc-1", termination_reason: "A second person was helping",
    }));
    expect(prisma.proctorAction.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "terminate" }) });
    expect(auditLog.log).toHaveBeenCalledWith(expect.objectContaining({ action: "exam_attempt.terminated_by_proctor", entityId: "att-1" }));
  });

  it("needs a reason to terminate, and loses a race with a submit cleanly", async () => {
    const { service, prisma } = build();
    await expect(service.terminate("proc-1", "att-1", "")).rejects.toThrow("Please enter the reason");
    prisma.examAttempt.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.terminate("proc-1", "att-1", "Phone")).rejects.toThrow("already ended");
    expect(prisma.proctorAction.create).not.toHaveBeenCalled();
  });

  it("shows the student only their own attempt, with the clock frozen while paused", async () => {
    const pausedAt = new Date(startedAt.getTime() + 5 * 60 * 1000);
    const { service, prisma } = build({ id: "att-1", status: "in_progress", started_at: startedAt, time_limit_seconds: 3600, paused_at: pausedAt, terminated_at: null, termination_reason: null });
    prisma.proctorAction.findFirst.mockResolvedValue({ message: "Wait please" });
    const inbox = await service.studentInbox("stu-1", "att-1");
    expect(prisma.examAttempt.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "att-1", user_id: "stu-1" } }));
    expect(inbox.paused).toBe(true);
    expect(inbox.pause_message).toBe("Wait please");
    expect(inbox.remaining_seconds).toBe(3600 - 300);

    prisma.examAttempt.findFirst.mockResolvedValue(null);
    await expect(service.studentInbox("someone-else", "att-1")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("only lets a student answer a proctor who offered a connection", async () => {
    const { service, prisma } = build();
    const payload = { offer_id: "o1", type: "answer", sdp: "v=0" };
    await service.studentSignal("stu-1", "att-1", { proctor_id: "proc-1", kind: "answer", payload });
    expect(prisma.proctorSignal.create).toHaveBeenCalledWith({
      data: { attempt_id: "att-1", proctor_id: "proc-1", direction: "to_proctor", kind: "answer", payload },
    });

    prisma.proctorSignal.findFirst.mockResolvedValueOnce(null);
    await expect(service.studentSignal("stu-1", "att-1", { proctor_id: "proc-x", kind: "answer", payload })).rejects.toThrow("No proctor connection");
    await expect(service.studentSignal("stu-1", "att-1", { proctor_id: "proc-1", kind: "offer", payload })).rejects.toThrow("Unsupported signal");
    await expect(service.proctorSignal("proc-1", "att-1", { kind: "offer", payload: { sdp: 1 } })).rejects.toThrow("Invalid signal");
  });
});
