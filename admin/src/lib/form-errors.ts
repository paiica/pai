import { ApiError } from "./api";

// NestJS's ValidationPipe returns `{ message: string[] }` for a
// class-validator failure, each entry shaped like "<property> <constraint
// description>" (e.g. "years_experience must not be less than 0"). This
// pulls the leading property name back out so a form can show the error
// next to the actual field instead of only as a generic toast.
export function parseFieldErrors(err: unknown): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  if (!(err instanceof ApiError)) return fieldErrors;

  const raw = (err.data as { message?: unknown })?.message;
  const messages: string[] = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];

  for (const msg of messages) {
    const match = /^([a-zA-Z0-9_]+)\s/.exec(msg);
    if (match && !fieldErrors[match[1]]) fieldErrors[match[1]] = msg;
  }
  return fieldErrors;
}

// A field name a backend DTO wouldn't recognize (e.g. a UI-only toggle)
// never matches the regex above, so it's simply absent from the result —
// callers always fall back to a toast for anything parseFieldErrors can't
// place next to a specific input.
