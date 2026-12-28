"use client";

// TAVI's first-visit orientation: the PAII mascot walks a new student
// through the portal one stop at a time — each menu tab, the top bar, and
// the dashboard's profile card — with his picture beside a short
// explanation and a spotlight on the thing he's talking about.
//
// It starts by itself once, on the dashboard, for students whose profile
// has onboarding_tour_seen = false (new accounts; existing accounts were
// marked as seen when the column was added). Skipping or finishing marks it
// seen on the server, so it doesn't come back on another device. Anyone can
// replay it from their name menu ("Take the tour"), which calls
// startTaviTour().
//
// Stops point at elements tagged data-tour="…". A stop whose element isn't
// on screen (a tab this student doesn't have, or the sidebar while it's
// folded away on a phone) falls back to its next target — on phones that's
// the menu button — and finally to a centred card.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import useSWR from "swr";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";

const START_EVENT = "paii:tavi-tour";
const SEEN_KEY = "paii.taviTourSeen";

/** Opens the tour from anywhere (the "Take the tour" menu item). */
export function startTaviTour() {
  window.dispatchEvent(new Event(START_EVENT));
}

type Pose =
  | "waving-hello" | "pointing-left" | "pointing-up" | "holding-certificate"
  | "reading-studying" | "typing-laptop" | "coding" | "searching-magnifier"
  | "checklist" | "climbing-growth" | "holding-key" | "presenting"
  | "reaching-helping-hand" | "thumbs-up" | "celebrating-confetti";

interface Step {
  /** Message key under Tavi.steps.<id> (title + body). */
  id: string;
  /** data-tour names to try in order; none or none visible → centred card. */
  targets?: string[];
  pose: Pose;
}

// On a phone the sidebar is folded behind the menu button, so every menu
// stop falls back to pointing at that button.
const MENU = "mobile-menu";

const STEPS: Step[] = [
  { id: "welcome",        pose: "waving-hello" },
  { id: "dashboard",      targets: ["nav-dashboard", MENU],      pose: "pointing-left" },
  { id: "certifications", targets: ["nav-certifications", MENU], pose: "holding-certificate" },
  { id: "myLearning",     targets: ["nav-myLearning", MENU],     pose: "reading-studying" },
  { id: "myCourses",      targets: ["nav-myCourses", MENU],      pose: "typing-laptop" },
  { id: "labs",           targets: ["nav-labs", MENU],           pose: "coding" },
  { id: "tools",          targets: ["nav-onlineTools", MENU],    pose: "searching-magnifier" },
  { id: "grades",         targets: ["nav-grades", MENU],         pose: "checklist" },
  { id: "moreTabs",       pose: "climbing-growth" },
  { id: "account",        targets: ["nav-account", MENU],        pose: "holding-key" },
  { id: "bottom",         targets: ["nav-bottom", MENU],         pose: "pointing-left" },
  { id: "cart",           targets: ["top-cart"],                 pose: "pointing-up" },
  { id: "bell",           targets: ["top-bell"],                 pose: "pointing-up" },
  { id: "membership",     targets: ["top-membership"],           pose: "presenting" },
  { id: "userMenu",       targets: ["top-user"],                 pose: "pointing-up" },
  { id: "support",        targets: ["top-support"],              pose: "reaching-helping-hand" },
  { id: "profile",        targets: ["dash-profile"],             pose: "thumbs-up" },
  { id: "finish",         pose: "celebrating-confetti" },
];

function readSeenLocally(userId: string) {
  try { return localStorage.getItem(`${SEEN_KEY}.${userId}`) === "1"; } catch { return false; }
}
function writeSeenLocally(userId: string) {
  try { localStorage.setItem(`${SEEN_KEY}.${userId}`, "1"); } catch { /* private mode */ }
}

function isOnScreen(el: Element) {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  if (r.right <= 0 || r.left >= window.innerWidth || r.bottom <= 0 || r.top >= window.innerHeight + 400) return false;
  return getComputedStyle(el).visibility !== "hidden";
}

function findTarget(names?: string[]): HTMLElement | null {
  for (const name of names ?? []) {
    const els = document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`);
    for (const el of Array.from(els)) if (isOnScreen(el)) return el;
  }
  return null;
}

type Rect = { top: number; left: number; width: number; height: number };
type Layout =
  | { kind: "center" }
  | { kind: "anchored"; spot: Rect; top: number; left: number; side: "right" | "left" | "below" | "above" };

const PAD = 6;      // spotlight padding around the target
const GAP = 14;     // space between the spotlight and the card
const MARGIN = 12;  // keep the card this far from the viewport edge

function computeLayout(el: HTMLElement | null, card: { w: number; h: number }): Layout {
  if (!el) return { kind: "center" };
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const spot = { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
  const clampX = (x: number) => Math.max(MARGIN, Math.min(x, vw - card.w - MARGIN));
  const clampY = (y: number) => Math.max(MARGIN, Math.min(y, vh - card.h - MARGIN));
  const spotRight = spot.left + spot.width;
  const spotBottom = spot.top + spot.height;

  // Narrow things in a column (the sidebar) read best with TAVI beside
  // them; things in a row (the top bar) with TAVI underneath.
  const narrow = r.width < vw * 0.4 && r.height < vh * 0.5;
  if (narrow && vw - spotRight >= card.w + GAP + MARGIN && r.left < vw / 2) {
    return { kind: "anchored", spot, side: "right", left: spotRight + GAP, top: clampY(r.top + r.height / 2 - card.h / 2) };
  }
  // Arabic puts the sidebar on the right, so TAVI stands on its left.
  if (narrow && spot.left >= card.w + GAP + MARGIN && r.left >= vw / 2 && r.top > 48) {
    return { kind: "anchored", spot, side: "left", left: spot.left - GAP - card.w, top: clampY(r.top + r.height / 2 - card.h / 2) };
  }
  if (vh - spotBottom >= card.h + GAP + MARGIN) {
    return { kind: "anchored", spot, side: "below", top: spotBottom + GAP, left: clampX(r.left + r.width / 2 - card.w / 2) };
  }
  if (spot.top >= card.h + GAP + MARGIN) {
    return { kind: "anchored", spot, side: "above", top: spot.top - GAP - card.h, left: clampX(r.left + r.width / 2 - card.w / 2) };
  }
  return { kind: "anchored", spot, side: "below", top: clampY(spotBottom + GAP), left: clampX(r.left + r.width / 2 - card.w / 2) };
}

export default function TaviTour() {
  const t = useTranslations("Tavi");
  const locale = useLocale();
  const rtl = locale === "ar";
  const pathname = usePathname();
  const router = useRouter();
  const token = useAuthStore((s) => s.accessToken);
  const authUser = useAuthStore((s) => s.user);

  const { data: me, mutate } = useSWR(
    token ? ["/users/me/profile", token] : null,
    ([url, tk]) => api.get<any>(url, tk).then((r: any) => (r && typeof r === "object" && "data" in r ? r.data : r)),
    { revalidateOnFocus: false },
  );

  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout>({ kind: "center" });
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const autoStarted = useRef(false);

  const step = STEPS[index];
  const isFirst = index === 0;
  const isLast = index === STEPS.length - 1;

  // ── Starting ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (autoStarted.current || open || !me || pathname !== "/dashboard") return;
    if (me.role !== "student") return;
    // Strictly false: undefined means the server doesn't have the column
    // yet, and then nobody should get an unexpected tour.
    if (me.profile?.onboarding_tour_seen !== false) return;
    if (readSeenLocally(me.id)) return;
    autoStarted.current = true;
    // Give the dashboard a moment to draw so TAVI has something to point at.
    const timer = setTimeout(() => { setIndex(0); setOpen(true); }, 900);
    return () => clearTimeout(timer);
  }, [me, pathname, open]);

  useEffect(() => {
    function onStart() {
      if (pathname !== "/dashboard") router.push("/dashboard");
      setIndex(0);
      setOpen(true);
    }
    window.addEventListener(START_EVENT, onStart);
    return () => window.removeEventListener(START_EVENT, onStart);
  }, [pathname, router]);

  const close = useCallback(() => {
    setOpen(false);
    const userId = me?.id ?? authUser?.id;
    if (userId) writeSeenLocally(userId);
    if (token && me?.profile && me.profile.onboarding_tour_seen === false) {
      api.patch("/users/me/profile", { onboarding_tour_seen: true }, token)
        .then(() => mutate())
        .catch(() => { /* the local flag still stops it repeating here */ });
    }
  }, [me, authUser, token, mutate]);

  const next = useCallback(() => (isLast ? close() : setIndex((i) => i + 1)), [isLast, close]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // ── Positioning ─────────────────────────────────────────────────────────
  const place = useCallback(() => {
    if (!open) return;
    const card = cardRef.current;
    const size = card ? { w: card.offsetWidth, h: card.offsetHeight } : { w: 380, h: 220 };
    setLayout(computeLayout(findTarget(STEPS[index].targets), size));
  }, [open, index]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = findTarget(STEPS[index].targets);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: "center" });
    }
    place();
    // Measure again once the card has rendered at its real size for this
    // step's text, and once more after images/fonts settle.
    const raf = requestAnimationFrame(place);
    const timer = setTimeout(place, 250);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [open, index, place]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  // ── Keyboard ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!open) return;
    nextRef.current?.focus({ preventScroll: true });
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) { e.preventDefault(); next(); }
      else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) { e.preventDefault(); back(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, index, close, next, back, rtl]);

  if (!open) return null;

  const firstName = me?.profile?.first_name || authUser?.profile?.first_name || "";
  const centered = layout.kind === "center";
  // The pointing poses are drawn pointing left; mirror him when the card
  // sits on the target's left, and use "pointing up" when he's underneath.
  let pose: Pose = step.pose;
  if (!centered && pose === "pointing-left" && (layout.side === "below")) pose = "pointing-up";
  if (!centered && pose === "pointing-up" && (layout.side === "right" || layout.side === "left")) pose = "pointing-left";
  const mirror = !centered && layout.side === "left";
  // TAVI stands on the side of the card nearest the thing he's showing.
  const taviAfterBubble = !centered && layout.side === "left";

  const title = t(`steps.${step.id}.title`, { name: firstName || t("friend") });
  const body = t(`steps.${step.id}.body`);

  return (
    <div className="fixed inset-0 z-[200]" aria-live="polite">
      {/* Dims the page and swallows clicks so the tour stays in charge. */}
      {centered ? (
        <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[1px]" onClick={(e) => e.stopPropagation()} />
      ) : (
        <>
          <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />
          <div
            className="absolute rounded-xl ring-2 ring-teal-400 pointer-events-none transition-all duration-300 ease-out"
            style={{
              top: layout.spot.top, left: layout.spot.left,
              width: layout.spot.width, height: layout.spot.height,
              boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.6)",
            }}
          />
        </>
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tavi-tour-title"
        aria-describedby="tavi-tour-body"
        dir="ltr"
        className={cn(
          "absolute flex items-end gap-1 transition-[top,left] duration-300 ease-out",
          centered ? "w-[min(30rem,calc(100vw-1.5rem))] flex-col sm:flex-row sm:items-center" : "w-[min(24rem,calc(100vw-1.5rem))]",
          taviAfterBubble && "flex-row-reverse",
        )}
        style={
          centered
            ? { top: "50%", left: "50%", transform: "translate(-50%, -50%)" }
            : { top: layout.top, left: layout.left }
        }
      >
        <span className={cn("flex-shrink-0", centered ? "w-32 sm:w-40 self-center" : "w-20 sm:w-24", mirror && "-scale-x-100")}>
          <img
            key={pose}
            src={`/tavi/${pose}.webp`}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="block w-full h-auto select-none drop-shadow-xl animate-[tavi-pop_280ms_ease-out]"
          />
        </span>

        <div
          dir={rtl ? "rtl" : "ltr"}
          className="relative flex-1 min-w-0 bg-white rounded-2xl shadow-2xl border border-slate-100 p-4 sm:p-5"
        >
          <button
            onClick={close}
            aria-label={t("close")}
            className="absolute top-2.5 end-2.5 p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-50"
          >
            <X size={15} />
          </button>

          <p className="text-[10px] font-bold uppercase tracking-widest text-teal-600 mb-1">
            {t("tavi")} · {t("stepOf", { current: index + 1, total: STEPS.length })}
          </p>
          <h2 id="tavi-tour-title" className="font-display font-black text-navy-900 text-base leading-snug pe-6">
            {title}
          </h2>
          <p id="tavi-tour-body" className="text-sm text-slate-600 leading-relaxed mt-1.5">
            {body}
          </p>

          {/* Progress dots */}
          <div className="flex flex-wrap gap-1 mt-3" aria-hidden="true">
            {STEPS.map((s, i) => (
              <span
                key={s.id}
                className={cn("h-1.5 rounded-full transition-all", i === index ? "w-4 bg-teal-500" : i < index ? "w-1.5 bg-teal-300" : "w-1.5 bg-slate-200")}
              />
            ))}
          </div>

          <div className="flex items-center gap-2 mt-4">
            {!isLast && (
              <button onClick={close} className="text-xs font-semibold text-slate-400 hover:text-slate-600 me-auto">
                {t("skip")}
              </button>
            )}
            {isLast && <span className="me-auto" />}
            {!isFirst && (
              <button
                onClick={back}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-navy-900 px-3 py-2 rounded-lg hover:bg-slate-50"
              >
                <ArrowLeft size={13} className="rtl:rotate-180" /> {t("back")}
              </button>
            )}
            <button
              ref={nextRef}
              onClick={next}
              className="inline-flex items-center gap-1 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 px-4 py-2 rounded-lg shadow-sm"
            >
              {isFirst ? t("start") : isLast ? t("finish") : t("next")}
              {!isLast && <ArrowRight size={13} className="rtl:rotate-180" />}
            </button>
          </div>
        </div>
      </div>

      <style>{`@keyframes tavi-pop { from { opacity: 0; transform: translateY(6px) scale(.96); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}
