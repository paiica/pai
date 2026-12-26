"use client";

import { create } from "zustand";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";

// A cart for visitors who aren't signed in yet. It lives only in this
// browser (localStorage on learn.paii.ca) and holds course slugs, nothing
// else — titles and prices are always fetched fresh from the public course
// endpoint, so a stale price can never be shown. Certifications never go in
// here: they go through the apply form, which creates the account itself.
//
// When the visitor signs in (or signs up and then signs in), every item is
// added to their real account cart with the normal add-to-cart API and this
// cart is emptied — see mergeGuestCart(), called from cart.store.ts.

const STORAGE_KEY = "pai-guest-cart";
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,199}$/i;

export interface GuestCartEntry {
  type: "course";
  slug: string;
}

function read(): GuestCartEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e: any) => e && e.type === "course" && typeof e.slug === "string" && SLUG_RE.test(e.slug),
    );
  } catch {
    return [];
  }
}

function write(entries: GuestCartEntry[]) {
  if (typeof window === "undefined") return;
  try {
    if (entries.length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch { /* storage full or blocked — the guest cart just won't persist */ }
}

interface GuestCartState {
  entries: GuestCartEntry[];
  load: () => void;
  add: (slug: string) => boolean;
  remove: (slug: string) => void;
  clear: () => void;
}

export const useGuestCartStore = create<GuestCartState>()((set, get) => ({
  entries: [],

  load: () => set({ entries: read() }),

  // Returns false when the slug isn't a plausible course slug, so the
  // ?add= link can't be used to stuff arbitrary text into storage.
  add: (slug) => {
    if (!SLUG_RE.test(slug)) return false;
    const current = read();
    if (!current.some((e) => e.slug === slug)) {
      const next = [...current, { type: "course" as const, slug }];
      write(next);
      set({ entries: next });
    } else {
      set({ entries: current });
    }
    return true;
  },

  remove: (slug) => {
    const next = read().filter((e) => e.slug !== slug);
    write(next);
    set({ entries: next });
  },

  clear: () => {
    write([]);
    set({ entries: [] });
  },
}));

export function hasGuestCartItems(): boolean {
  return read().length > 0;
}

// Parses the marketing site's `?add=course:<slug>` hand-off value.
export function parseAddParam(value: string | null): string | null {
  if (!value) return null;
  const [type, slug] = value.split(":");
  if (type !== "course" || !slug || !SLUG_RE.test(slug)) return null;
  return slug;
}

// Moves every guest item into the signed-in account's cart. Items that
// can't be added (course removed, already enrolled, network error) are
// dropped rather than retried forever. Only one merge runs at a time.
let merging: Promise<void> | null = null;

export function mergeGuestCart(): Promise<void> {
  if (merging) return merging;
  if (read().length === 0) return Promise.resolve();

  merging = (async () => {
    // Re-read after each pass: a course added while a merge was already
    // running (e.g. the ?add= link landing as the session loads) still
    // gets moved over.
    let pending = read();
    while (pending.length > 0) {
      for (const entry of pending) {
        // Read the token each time: a refresh mid-merge replaces it, and a
        // sign-out mid-merge means the rest should stay in the guest cart.
        const token = useAuthStore.getState().accessToken;
        if (!token) return;
        try {
          const res = await api.get<any>(`/prep-courses/${encodeURIComponent(entry.slug)}`, token);
          const course = res?.data ?? res;
          if (course?.id) {
            await api.post("/cart/items", { type: "course", course_id: course.id }, token);
          }
        } catch { /* skip this one */ }
        // Drop each entry once it's been tried, so a merge cut short by a
        // sign-out or a closed tab never adds the same course twice.
        useGuestCartStore.getState().remove(entry.slug);
      }
      pending = read();
    }
  })().finally(() => { merging = null; });

  return merging;
}
