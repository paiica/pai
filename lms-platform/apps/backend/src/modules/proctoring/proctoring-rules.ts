// Pure helpers for live proctoring, kept free of Nest/Prisma so they can be
// unit-tested directly and shared by the exam service's pause guards.

import { BadRequestException } from "@nestjs/common";
import { Role } from "@prisma/client";

// Who may watch and act on live exams. A dedicated proctor role can be added
// here later without touching the controller.
export const PROCTOR_ROLES: Role[] = [Role.admin, Role.super_admin];

export const PAUSED_MESSAGE = "Your exam is paused by the proctor. Please wait for them to resume it.";

export const MAX_PROCTOR_MESSAGE_LENGTH = 1000;

// A pause doesn't use up the candidate's time: on resume, the whole paused
// span (rounded up to the second) is added to the attempt's time limit.
export function resumedTimeLimitSeconds(
  limitSeconds: number | null | undefined,
  pausedAt: Date,
  nowMs: number = Date.now(),
): number | null {
  if (limitSeconds == null) return null;
  const pausedSeconds = Math.max(0, Math.ceil((nowMs - pausedAt.getTime()) / 1000));
  return limitSeconds + pausedSeconds;
}

// How many questions have an answer in the autosaved scratch answers. Same
// notion of "answered" as the exam room's progress bar: the __position marker
// doesn't count, and empty strings, arrays and objects aren't answers.
export function answeredCount(inProgress: unknown): number {
  if (!inProgress || typeof inProgress !== "object" || Array.isArray(inProgress)) return 0;
  let n = 0;
  for (const [key, value] of Object.entries(inProgress as Record<string, unknown>)) {
    if (key === "__position") continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === "object" && !Array.isArray(value) && Object.keys(value as object).length === 0) continue;
    n++;
  }
  return n;
}

export function cleanMessage(value: unknown, required: boolean, what: string): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    if (required) throw new BadRequestException(`Please enter ${what}.`);
    return null;
  }
  if (text.length > MAX_PROCTOR_MESSAGE_LENGTH) {
    throw new BadRequestException(`Please keep ${what} under ${MAX_PROCTOR_MESSAGE_LENGTH} characters.`);
  }
  return text;
}

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

// Public STUN finds a direct route for most home networks. School and office
// networks that block direct connections need a TURN relay: set
// PROCTOR_TURN_URLS (comma-separated, e.g. "turn:turn.example.com:3478,
// turns:turn.example.com:5349"), PROCTOR_TURN_USERNAME and
// PROCTOR_TURN_CREDENTIAL on the backend to enable one.
export function proctorIceServers(env: Record<string, string | undefined> = process.env): IceServer[] {
  const servers: IceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const turnUrls = (env.PROCTOR_TURN_URLS ?? "").split(",").map((u) => u.trim()).filter(Boolean);
  if (turnUrls.length) {
    servers.push({ urls: turnUrls, username: env.PROCTOR_TURN_USERNAME || undefined, credential: env.PROCTOR_TURN_CREDENTIAL || undefined });
  }
  return servers;
}
