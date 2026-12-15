import { ServiceUnavailableException } from "@nestjs/common";
import { existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { UploadsController } from "./uploads.controller";
import { ExamsController } from "../exams/exams.controller";

// Render wipes the container disk on every deploy, so in production uploads
// must go to object storage and must never fall back to local disk.
describe("Uploads — no local disk in production", () => {
  const originalEnv = process.env.NODE_ENV;
  const originalCwd = process.cwd();
  let workDir: string;

  const file = {
    originalname: "photo.png",
    mimetype: "image/png",
    size: 4,
    buffer: Buffer.from("test"),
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
});
