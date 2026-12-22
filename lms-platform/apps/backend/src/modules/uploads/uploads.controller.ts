import {
  Controller, Post, Get, Delete, Body, Param, UseGuards, ParseUUIDPipe, HttpCode, HttpStatus,
  UseInterceptors, UploadedFile, Query, BadRequestException, HttpException, Logger,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { FileInterceptor } from "@nestjs/platform-express";
import { extname, join } from "path";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { Role } from "@prisma/client";
import {
  UploadsService, PURPOSE_FOLDERS, DEFAULT_FOLDER, isLocalDiskAllowed, storageNotConfiguredError, verifySniffedMimeType,
} from "./uploads.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { PresignDto } from "./dto/presign.dto";
import { ConfirmUploadDto } from "./dto/confirm-upload.dto";

const localUploadLogger = new Logger("LocalUploadFallback");

// Mirrors PresignDto's ALLOWED_TYPES (presign.dto.ts) for the browser-direct-to-S3 path —
// kept separate here since these routes buffer the file server-side instead of validating
// a declared mime_type up front, so the actual multipart file must be checked itself.
export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "application/zip",
];

export function allowMimeTypes(allowed: string[]) {
  return (_req: any, file: Express.Multer.File, cb: (error: Error | null, acceptFile: boolean) => void) => {
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new BadRequestException(`Unsupported file type: ${file.mimetype}`), false);
  };
}

// Custom in-memory storage that avoids importing multer v2 directly (ESM-only package).
// Implements the multer StorageEngine contract: _handleFile buffers the stream,
// _removeFile is a no-op. The buffer is merged into file.buffer by multer.
const RAM_STORAGE: any = {
  _handleFile(_req: any, file: any, cb: any) {
    const chunks: Buffer[] = [];
    file.stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    file.stream.on("end", () => cb(null, { buffer: Buffer.concat(chunks) }));
    file.stream.on("error", (err: Error) => cb(err));
  },
  _removeFile(_req: any, _file: any, cb: any) { cb(null); },
};

// Disk fallback used only in development when S3 credentials aren't configured
// (see uploads.service.ts createPresignedUrl). Local disk does NOT persist across
// restarts/redeploys and does NOT work across multiple instances, so production
// refuses it outright instead of accepting a file that will later vanish.
function saveLocally(file: Express.Multer.File): { filename: string; fileUrl: string } {
  if (!isLocalDiskAllowed()) {
    localUploadLogger.error("Upload rejected: file storage is not configured in production.");
    throw storageNotConfiguredError();
  }
  const dir = join(process.cwd(), "uploads", "local");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${extname(file.originalname)}`;
  writeFileSync(join(dir, filename), file.buffer);

  const baseUrl = process.env.API_URL || "http://localhost:4000";
  return { filename, fileUrl: `${baseUrl}/uploads/local/${filename}` };
}

@ApiTags("Uploads")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("uploads")
export class UploadsController {
  constructor(private uploadsService: UploadsService) {}

  @Post("presign")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Get S3 presigned URL for direct browser upload" })
  presign(@CurrentUser("id") userId: string, @Body() dto: PresignDto) {
    return this.uploadsService.createPresignedUrl(userId, dto);
  }

  @Post("confirm")
  @ApiOperation({ summary: "Confirm upload complete and store file metadata" })
  confirm(@CurrentUser("id") userId: string, @Body() dto: ConfirmUploadDto) {
    return this.uploadsService.confirmUpload(userId, dto);
  }

  @Get("my")
  @ApiOperation({ summary: "List my uploaded files" })
  getMyFiles(@CurrentUser("id") userId: string) {
    return this.uploadsService.getMyFiles(userId);
  }

  @Delete(":fileId")
  @ApiOperation({ summary: "Delete an uploaded file" })
  deleteFile(
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @CurrentUser("id") userId: string,
  ) {
    return this.uploadsService.deleteFile(fileId, userId);
  }

  @Post("local")
  @ApiOperation({ summary: "Upload a general-purpose file (documents, avatars, banners) — R2 when configured, local disk fallback in dev" })
  @UseInterceptors(FileInterceptor("file", {
    storage: RAM_STORAGE,
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: allowMimeTypes([...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES]),
  }))
  async uploadLocal(
    @UploadedFile() file: Express.Multer.File,
    @Query("purpose") purpose = "document",
  ) {
    if (!file) throw new BadRequestException("No file received");
    const sniffedType = await verifySniffedMimeType(file.buffer, [...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES], file.mimetype);
    const folder = PURPOSE_FOLDERS[purpose] ?? DEFAULT_FOLDER;

    if (await this.uploadsService.isS3Configured()) {
      const url = await this.uploadsService.uploadBufferServerSide(file.buffer, file.originalname, sniffedType, folder);
      return { url, filename: file.originalname, original_name: file.originalname, size: file.size, mime_type: sniffedType, purpose };
    }

    const { filename, fileUrl } = saveLocally(file);
    return {
      url: fileUrl,
      filename,
      original_name: file.originalname,
      size: file.size,
      mime_type: file.mimetype,
      purpose,
    };
  }

  @Post("delete-by-url")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Delete a previously-uploaded file by its public URL (admin) — e.g. cleaning up a replaced hero/logo/banner image" })
  async deleteByUrl(@Body("url") url: string) {
    if (!url) throw new BadRequestException("url is required");
    await this.uploadsService.deleteByPublicUrl(url);
    return { deleted: true };
  }

  @Post("content-image")
  @ApiOperation({ summary: "Upload an image for lesson content (block builder, rich text editors)" })
  @UseInterceptors(FileInterceptor("file", {
    storage: RAM_STORAGE,
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: allowMimeTypes(IMAGE_MIME_TYPES),
  }))
  async uploadContentImage(@UploadedFile() file: Express.Multer.File, @Query("purpose") purpose = "lesson_content") {
    if (!file) throw new BadRequestException("No file received");
    if (!isLocalDiskAllowed() && !(await this.uploadsService.isS3Configured())) {
      throw storageNotConfiguredError();
    }
    const sniffedType = await verifySniffedMimeType(file.buffer, IMAGE_MIME_TYPES, file.mimetype);
    const folder = PURPOSE_FOLDERS[purpose] ?? DEFAULT_FOLDER;
    const url = await this.uploadsService.uploadBufferServerSide(file.buffer, file.originalname, sniffedType, folder);
    return { url };
  }

  @Post("document")
  @ApiOperation({ summary: "Upload a document — R2 when configured, local disk fallback in dev" })
  @UseInterceptors(FileInterceptor("file", {
    storage: RAM_STORAGE,
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: allowMimeTypes([...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES]),
  }))
  async uploadDocument(@UploadedFile() file: Express.Multer.File, @Query("purpose") purpose = "document") {
    if (!file) throw new BadRequestException("No file received");
    const sniffedType = await verifySniffedMimeType(file.buffer, [...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES], file.mimetype);
    const folder = PURPOSE_FOLDERS[purpose] ?? DEFAULT_FOLDER;
    try {
      if (await this.uploadsService.isS3Configured()) {
        const url = await this.uploadsService.uploadBufferServerSide(file.buffer, file.originalname, sniffedType, folder);
        return {
          file_url: url,
          public_url: url,
          s3_key: url,
          file_name: file.originalname,
          mime_type: sniffedType,
          file_size: file.size,
        };
      }
      const { fileUrl } = saveLocally(file);
      return {
        file_url: fileUrl,
        public_url: fileUrl,
        s3_key: `local/${Date.now()}`,
        file_name: file.originalname,
        mime_type: file.mimetype,
        file_size: file.size,
      };
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      throw new BadRequestException(`Upload save failed: ${e?.message ?? String(e)}`);
    }
  }
}
