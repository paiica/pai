import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { tap } from "rxjs/operators";
import { randomUUID } from "crypto";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger("HTTP");

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    const { method, url } = req;
    const now = Date.now();

    // A per-request id ties this log line to whatever the exception filter
    // logs for the same request if it fails, and to the id returned to the
    // client via X-Request-Id — the thing you'd actually search logs by
    // when a user reports "it broke."
    const requestId: string = req.headers["x-request-id"] || randomUUID();
    req.requestId = requestId;

    // Set the header before the handler runs. Setting it afterwards threw
    // ERR_HTTP_HEADERS_SENT for handlers that write the response themselves
    // (file downloads, redirects), as seen in production on Dec 19, 2026.
    const res = context.switchToHttp().getResponse();
    if (!res.headersSent) res.setHeader("X-Request-Id", requestId);

    return next.handle().pipe(
      tap({
        next: () => {
          this.logger.log(`[${requestId}] ${method} ${url} ${res.statusCode} +${Date.now() - now}ms`);
        },
        // Failed requests were never logged here, so 4xx/5xx responses left
        // no request line to search by. The exception filter sets the final
        // status; this records which request failed and how long it took.
        error: (err: any) => {
          const status = typeof err?.getStatus === "function" ? err.getStatus() : 500;
          const line = `[${requestId}] ${method} ${url} ${status} +${Date.now() - now}ms`;
          if (status >= 500) this.logger.error(line);
          else this.logger.warn(line);
        },
      })
    );
  }
}
