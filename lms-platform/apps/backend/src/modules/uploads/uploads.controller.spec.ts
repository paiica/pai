import { ServiceUnavailableException } from "@nestjs/common";
import { existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { UploadsController } from "./uploads.controller";
import { ExamsController } from "../exams/exams.controller";

// file-type is ESM-only and Jest runs this suite as CommonJS, so it can't load
// the real package. This stand-in recognises PNG's signature, which is all
// these tests upload. The real package is exercised when the API runs.
jest.mock("file-type", () => ({
  fileTypeFromBuffer: async (buffer: Buffer) =>
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      ? { ext: "png", mime: "image/png" }
      : undefined,
}), { virtual: true });

// Render wipes the container disk on every deploy, so in production uploads
// must go to object storage and must never fall back to local disk.
describe("Uploads — no local disk in production", () => {
  const originalEnv = process.env.NODE_ENV;
  const originalCwd = process.cwd();
  let workDir: string;

  // A real PNG signature, so the upload passes the file-content check.
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const file = {
    originalname: "photo.png",
    mimetype: "image/png",
    size: pngBytes.length,
    buffer: pngBytes,
  } as Express.Multer.File;

  function uploadsService(configured: boolean) {
    return {
      isS3Configured: jest.fn().mockResolvedValue(configured),
      uploadBufferServerSide: jest.fn().mockResolvedValue("https://cdn.example.com/exam-images/x-photo.png"),
    } as any;
  }

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "uploads-spec-"));
    process.chdir(workDir);
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    process.chdir(originalCwd);
    rmSync(workDir, { recursive: true, force: true });
  });

  it("rejects a general upload in production when storage is not configured, and writes nothing to disk", async () => {
    process.env.NODE_ENV = "production";
    const controller = new UploadsController(uploadsService(false));
    await expect(controller.uploadLocal(file, "document")).rejects.toThrow(ServiceUnavailableException);
    await expect(controller.uploadDocument(file, "document")).rejects.toThrow(ServiceUnavailableException);
    await expect(controller.uploadContentImage(file, "lesson_content")).rejects.toThrow(ServiceUnavailableException);
    expect(existsSync(join(workDir, "uploads"))).toBe(false);
  });

  it("still saves to local disk in development when storage is not configured", async () => {
    process.env.NODE_ENV = "development";
    const controller = new UploadsController(uploadsService(false));
    const res = await controller.uploadLocal(file, "document");
    expect(res.url).toContain("/uploads/local/");
    expect(existsSync(join(workDir, "uploads", "local"))).toBe(true);
  });

  it("sends exam question images to storage when it is configured", async () => {
    process.env.NODE_ENV = "production";
    const service = uploadsService(true);
    const controller = new ExamsController({} as any, service);
    const res = await controller.adminUploadExamImage(file);
    expect(service.uploadBufferServerSide).toHaveBeenCalledWith(file.buffer, "photo.png", "image/png", "exam-images");
    expect(res.url).toBe("https://cdn.example.com/exam-images/x-photo.png");
    expect(existsSync(join(workDir, "uploads"))).toBe(false);
  });

  it("rejects exam question images in production when storage is not configured", async () => {
    process.env.NODE_ENV = "production";
    const controller = new ExamsController({} as any, uploadsService(false));
    await expect(controller.adminUploadExamImage(file)).rejects.toThrow(ServiceUnavailableException);
    expect(existsSync(join(workDir, "uploads"))).toBe(false);
  });

  it("rejects a file whose contents aren't the image type it claims to be", async () => {
    process.env.NODE_ENV = "development";
    const controller = new UploadsController(uploadsService(false));
    const html = { ...file, buffer: Buffer.from("<html><script></script></html>") } as Express.Multer.File;
    await expect(controller.uploadContentImage(html, "lesson_content")).rejects.toThrow("Could not verify this file's actual type");
    expect(existsSync(join(workDir, "uploads"))).toBe(false);
  });
});
