import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { Request, Response } from "express";
import { Prisma } from "@prisma/client";

// Maps the Prisma error codes that actually reach an HTTP boundary in this
// app (constraint/relation violations from a service that didn't pre-check)
// to a clean 4xx instead of the generic 500 they'd otherwise fall through
// to — these are client-caused conditions (duplicate value, missing related
// row), not server bugs, and shouldn't look like one in the response or in
// Sentry.
function mapPrismaError(exception: Prisma.PrismaClientKnownRequestError): { status: number; message: string } | null {
  switch (exception.code) {
    case "P2002": {
      const target = (exception.meta?.target as string[] | undefined)?.join(", ");
      return { status: HttpStatus.CONFLICT, message: target ? `A record with this ${target} already exists` : "A record with these values already exists" };
    }
    case "P2025":
      return { status: HttpStatus.NOT_FOUND, message: "Record not found" };
    case "P2003":
      return { status: HttpStatus.BAD_REQUEST, message: "This action references a record that doesn't exist" };
    case "P2014":
      return { status: HttpStatus.BAD_REQUEST, message: "This change would violate a required relationship" };
    default:
      return null;
  }
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = "Internal server error";
    let errors: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === "string") {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === "object" && exceptionResponse !== null) {
        const res = exceptionResponse as Record<string, unknown>;
        message = (res.message as string) || message;
        errors = res.errors;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError && mapPrismaError(exception)) {
      const mapped = mapPrismaError(exception)!;
      status = mapped.status;
      message = mapped.message;
    } else if (exception instanceof Error) {
      const requestId = (request as any).requestId;
      this.logger.error(`[${requestId ?? "-"}] Unhandled error: ${exception.message}`, exception.stack);
      this.reportToErrorTracker(exception, request);
    }

    // A handler that already started writing the response (a stream or a
    // file download) can't get a JSON error body any more; trying to send one
    // threw a second ERR_HTTP_HEADERS_SENT error on top of the first.
    if (response.headersSent) {
      this.logger.warn(`[${(request as any).requestId ?? "-"}] Error after the response was sent: ${(exception as any)?.message ?? exception}`);
      return;
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      message,
      errors,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }

  // Reports unexpected (non-HttpException) errors to Sentry if it's installed
  // and SENTRY_DSN is configured — inert otherwise, so this never affects
  // behavior or requires the dependency until someone opts in.
  private async reportToErrorTracker(exception: Error, request: Request) {
    if (!process.env.SENTRY_DSN) return;
    try {
      // Indirected through a variable so TypeScript doesn't require this
      // genuinely-optional package to be installed just to compile.
      const moduleName = "@sentry/node";
      const Sentry = await import(moduleName);
      Sentry.captureException(exception, {
        tags: { requestId: (request as any).requestId },
        extra: { url: request.url, method: request.method },
      });
    } catch {
      this.logger.warn("SENTRY_DSN is set but @sentry/node isn't installed — run `npm install @sentry/node` to enable error reporting.");
    }
  }
}
