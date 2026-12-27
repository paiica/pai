import { NotFoundException } from "@nestjs/common";
import { ApplicationsService } from "./applications.service";
import * as pdf from "./application-pdf";

// @react-pdf/renderer is ESM-only, so the real renderer can't load under
// Jest; the PDF's content is covered by application-pdf-helpers.spec.ts.
jest.mock("./application-pdf", () => ({
  renderApplicationPdf: jest.fn().mockResolvedValue(Buffer.from("%PDF-1.4 fake")),
}));
const renderApplicationPdf = pdf.renderApplicationPdf as jest.Mock;

describe("ApplicationsService — admin downloads", () => {
  const app = {
    id: "app-1",
    user_id: "user-1",
    email: "student@test.com",
    full_name: "Jane Doe",
    status: "pending_review",
    promo_code: null,
    reviewed_by: "admin-2",
    education_entries: [{ institution: "U of T", degree: "BSc", start_year: "2015", end_year: "2019" }],
    experience_entries: [{ title: "Analyst", company: "Acme", description: "Built models" }],
    certification: { acronym: "CAIP", title: "Certified AI Professional", required_documents: [] },
    documents: [{ id: "doc-1", kind: "resume", file_name: "cv.pdf" }],
  };

  const doc = {
    id: "doc-1",
    application_id: "app-1",
    s3_key: "https://files.paii.ca/application-resumes/1-cv.pdf",
    file_url: "https://files.paii.ca/application-resumes/1-cv.pdf",
    file_name: "cv.pdf",
    mime_type: "application/pdf",
  };

  function build(opts: { doc?: any; file?: any; app?: any } = {}) {
    const prisma = {
      applicationDocument: {
        findFirst: jest.fn().mockImplementation(({ where }: any) =>
          Promise.resolve(opts.doc !== undefined ? opts.doc : where.id === doc.id && where.application_id === doc.application_id ? doc : null)),
      },
      application: {
        findUnique: jest.fn().mockResolvedValue(opts.app !== undefined ? opts.app : app),
      },
      user: {
        findUnique: jest.fn().mockImplementation(({ where }: any) => Promise.resolve({
          id: where.id,
          email: `${where.id}@paii.ca`,
          profile: where.id === "admin-2" ? { first_name: "Rev", last_name: "Iewer" } : { first_name: "Ad", last_name: "Min" },
        })),
      },
      affiliateLead: { findMany: jest.fn().mockResolvedValue([]) },
      affiliatePromoCode: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const uploads = {
      readStoredFile: jest.fn().mockResolvedValue(opts.file !== undefined ? opts.file : { buffer: Buffer.from("bytes"), contentType: "application/pdf" }),
    };
    const auditLog = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new ApplicationsService(prisma as any, {} as any, auditLog as any, uploads as any);
    return { service, prisma, uploads, auditLog };
  }

  beforeEach(() => jest.clearAllMocks());

  it("returns an attached document's bytes from storage, not its public link", async () => {
    const { service, uploads, auditLog } = build();
    const out = await service.getDocumentFile("app-1", "doc-1", "admin-1");
    expect(uploads.readStoredFile).toHaveBeenCalledWith({ s3_key: doc.s3_key, file_url: doc.file_url });
    expect(out).toEqual({ buffer: Buffer.from("bytes"), contentType: "application/pdf", filename: "cv.pdf" });
    expect(auditLog.log).toHaveBeenCalledWith(expect.objectContaining({ action: "application.document_downloaded", entityId: "app-1" }));
  });

  it("won't serve a document that belongs to another application", async () => {
    const { service, uploads } = build();
    await expect(service.getDocumentFile("app-2", "doc-1", "admin-1")).rejects.toThrow(NotFoundException);
    expect(uploads.readStoredFile).not.toHaveBeenCalled();
  });

  it("says so when the file is missing from storage", async () => {
    const { service } = build({ file: null });
    await expect(service.getDocumentFile("app-1", "doc-1", "admin-1")).rejects.toThrow("could not be found in storage");
  });

  it("builds the application PDF with every entry, the reviewer and the admin who downloaded it", async () => {
    const { service, auditLog } = build();
    const out = await service.generateApplicationPdf("app-1", "admin-1");
    expect(out.buffer.toString()).toBe("%PDF-1.4 fake");
    expect(out.filename).toMatch(/^application-caip-jane-doe-\d{4}-\d{2}-\d{2}\.pdf$/);

    const input = renderApplicationPdf.mock.calls[0][0];
    expect(input.application.education_entries).toHaveLength(1);
    expect(input.application.experience_entries).toHaveLength(1);
    expect(input.application.documents).toHaveLength(1);
    expect(input.reviewerName).toBe("Rev Iewer");
    expect(input.generatedByName).toBe("Ad Min");
    expect(auditLog.log).toHaveBeenCalledWith(expect.objectContaining({ action: "application.pdf_downloaded" }));
  });

  it("404s the PDF for an unknown application", async () => {
    const { service } = build({ app: null });
    await expect(service.generateApplicationPdf("nope", "admin-1")).rejects.toThrow(NotFoundException);
  });
});

describe("ApplicationsService — document requests", () => {
  const baseApp = {
    id: "app-1",
    user_id: "user-1",
    email: "form@test.com",
    full_name: "Jane Doe",
    certification_id: "cert-1",
    certification: { id: "cert-1", title: "Certified AI Professional", acronym: "CAIP" },
    user: { email: "jane@test.com", profile: { first_name: "Jane" } },
  };

  function build(opts: { app?: any; sent?: boolean; mailThrows?: boolean } = {}) {
    const prisma = {
      application: {
        findUnique: jest.fn().mockResolvedValue(opts.app ?? baseApp),
        findFirst: jest.fn().mockResolvedValue(opts.app ?? baseApp),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const mail = {
      sendApplicationDocumentsRequested: opts.mailThrows
        ? jest.fn().mockRejectedValue(new Error("resend down"))
        : jest.fn().mockResolvedValue({ sent: opts.sent ?? true }),
    };
    const service = new ApplicationsService(prisma as any, mail as any, { log: jest.fn() } as any, {} as any);
    return { service, prisma, mail };
  }

  it("emails the student the admin's exact message with a link to their application", async () => {
    const { service, prisma, mail } = build();
    const out = await service.requestDocuments("app-1", "admin-1", "  Please upload your CV.  ");
    expect(prisma.application.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ documents_requested: true, documents_request_message: "Please upload your CV." }),
    }));
    expect(mail.sendApplicationDocumentsRequested).toHaveBeenCalledWith({
      to: "jane@test.com", firstName: "Jane", certTitle: "Certified AI Professional", certAcronym: "CAIP",
      message: "Please upload your CV.", certificationId: "cert-1",
    });
    expect(out.emailed).toBe(true);
  });

  it("keeps the request and reports it when the email can't be sent", async () => {
    const { service, prisma } = build({ mailThrows: true });
    const out = await service.requestDocuments("app-1", "admin-1", "Need your CV");
    expect(prisma.application.update).toHaveBeenCalled();
    expect(out.emailed).toBe(false);
  });

  it("accepts a CV uploaded after the request as the answer to it", async () => {
    const { service, prisma } = build({ app: {
      ...baseApp, documents_requested_at: "2026-12-27T10:00:00Z",
      documents: [{ kind: "resume", uploaded_at: "2026-12-27T11:00:00Z" }],
    } });
    await service.submitDocuments("app-1", "user-1");
    expect(prisma.application.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { documents_requested: false, documents_request_message: null },
    }));
  });

  it("doesn't count the CV sent with the original application", async () => {
    const { service } = build({ app: {
      ...baseApp, documents_requested_at: "2026-12-27T10:00:00Z",
      documents: [{ kind: "resume", uploaded_at: "2026-12-20T09:00:00Z" }],
    } });
    await expect(service.submitDocuments("app-1", "user-1")).rejects.toThrow("Please upload at least one document");
  });
});
