import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { UploadsService } from "./uploads.service";

// The admin application page downloads attached files through the backend,
// so the stored file reference has to resolve back to a key in our bucket,
// whichever shape the upload flow saved it in.
describe("UploadsService — reading stored files", () => {
  function service(settings: Record<string, string>) {
    const siteSettings = { getAll: jest.fn().mockResolvedValue(settings) };
    const config = { get: jest.fn((_key: string, fallback?: string) => fallback) };
    return new UploadsService({} as any, config as any, siteSettings as any);
  }

  const r2 = {
    s3_bucket_name: "paii",
    s3_endpoint: "https://acct.r2.cloudflarestorage.com",
    s3_public_url_base: "https://files.paii.ca/",
    s3_access_key_id: "key",
    s3_secret_access_key: "secret",
  };

  it("turns a public URL saved as s3_key back into the bucket key", async () => {
    const key = await service(r2).resolveStorageKey({
      s3_key: "https://files.paii.ca/application-resumes/1234-My CV.pdf",
      file_url: "https://files.paii.ca/application-resumes/1234-My CV.pdf",
    });
    expect(key).toBe("application-resumes/1234-My CV.pdf");
  });

  it("uses a bare key from the presign flow as it is", async () => {
    const key = await service(r2).resolveStorageKey({ s3_key: "uploads/user-1/abc.pdf", file_url: null });
    expect(key).toBe("uploads/user-1/abc.pdf");
  });

  it("falls back to file_url when s3_key is a dev placeholder", async () => {
    const key = await service(r2).resolveStorageKey({
      s3_key: "local/123",
      file_url: "https://files.paii.ca/application-documents/9-transcript.pdf",
    });
    expect(key).toBe("application-documents/9-transcript.pdf");
  });

  it("resolves path-style endpoint URLs when there is no public URL base", async () => {
    const key = await service({ ...r2, s3_public_url_base: "" }).resolveStorageKey({
      s3_key: "https://acct.r2.cloudflarestorage.com/paii/application-documents/x.pdf",
    });
    expect(key).toBe("application-documents/x.pdf");
  });

  it("refuses a URL that isn't one of ours", async () => {
    const key = await service(r2).resolveStorageKey({
      s3_key: "https://evil.example.com/application-documents/x.pdf",
      file_url: "https://evil.example.com/application-documents/x.pdf",
    });
    expect(key).toBeNull();
  });

  describe("local disk in development", () => {
    const originalEnv = process.env.NODE_ENV;
    const originalCwd = process.cwd();
    let workDir: string;

    beforeEach(() => {
      workDir = mkdtempSync(join(tmpdir(), "uploads-read-spec-"));
      process.chdir(workDir);
      mkdirSync(join(workDir, "uploads", "local"), { recursive: true });
      writeFileSync(join(workDir, "uploads", "local", "1-cv.pdf"), "%PDF-1.4 test");
    });

    afterEach(() => {
      process.env.NODE_ENV = originalEnv;
      process.chdir(originalCwd);
      rmSync(workDir, { recursive: true, force: true });
    });

    it("reads a dev upload from disk when storage isn't configured", async () => {
      process.env.NODE_ENV = "development";
      const file = await service({}).readStoredFile({ s3_key: "local/1", file_url: "http://localhost:4000/uploads/local/1-cv.pdf" });
      expect(file?.buffer.toString()).toBe("%PDF-1.4 test");
    });

    it("never reads local disk in production", async () => {
      process.env.NODE_ENV = "production";
      const file = await service({}).readStoredFile({ s3_key: "local/1", file_url: "http://localhost:4000/uploads/local/1-cv.pdf" });
      expect(file).toBeNull();
    });

    it("won't follow a path outside the uploads folder", async () => {
      process.env.NODE_ENV = "development";
      const file = await service({}).readStoredFile({ file_url: "http://localhost:4000/uploads/local/..%2F..%2Fetc" });
      expect(file).toBeNull();
    });
  });
});
