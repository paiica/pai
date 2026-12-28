import { MailService, emailTypeFromMethod } from "./mail.service";

const flush = () => new Promise((r) => setTimeout(r, 0));

function build(sendResult: any, user: any = { id: "user-1" }) {
  const config = { get: (_k: string, d?: any) => d } as any;
  const settings = { getAll: jest.fn().mockResolvedValue({}) } as any;
  const prisma = {
    user: { findFirst: jest.fn().mockResolvedValue(user) },
    emailLog: { create: jest.fn().mockResolvedValue({}) },
  } as any;
  const service = new MailService(config, settings, prisma);
  const send = typeof sendResult === "function" ? sendResult : jest.fn().mockResolvedValue(sendResult);
  jest.spyOn(service as any, "resolveClient").mockResolvedValue({ resend: { emails: { send } }, from: "PAII <noreply@paii.ca>" });
  return { service, prisma, send };
}

describe("MailService email log", () => {
  it("names the email type after the send method", () => {
    expect(emailTypeFromMethod("sendApplicationCvRequested")).toBe("application_cv_requested");
    expect(emailTypeFromMethod("sendPasswordReset")).toBe("password_reset");
  });

  it("records a sent email with its type, recipient account and provider id", async () => {
    const { service, prisma } = build({ data: { id: "msg-1" }, error: null });
    const out = await service.sendSupportRequest({ name: "Jane", email: "jane@test.com", subject: "Help", message: "Hi" });
    await flush();
    expect(out).toEqual({ sent: true });
    expect(prisma.emailLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        user_id: "user-1",
        to_email: "support@paii.ca",
        template: "support_request",
        subject: "[Support] Help",
        status: "sent",
        error: null,
        provider_message_id: "msg-1",
      }),
    });
  });

  it("records a failure Resend reports in its result, and reports it as not sent", async () => {
    const { service, prisma } = build({ data: null, error: { message: "Invalid `to` field" } }, null);
    const out = await service.sendSupportRequest({ name: "Jane", email: "jane@test.com", subject: "Help", message: "Hi" });
    await flush();
    expect(out.sent).toBe(false);
    expect(prisma.emailLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ user_id: null, status: "failed", error: "Invalid `to` field" }),
    });
  });

  it("never lets a logging problem affect sending", async () => {
    const { service, prisma } = build({ data: { id: "msg-2" } });
    prisma.emailLog.create.mockRejectedValue(new Error("table missing"));
    const out = await service.sendSupportRequest({ name: "Jane", email: "jane@test.com", subject: "Help", message: "Hi" });
    await flush();
    expect(out).toEqual({ sent: true });
  });
});
