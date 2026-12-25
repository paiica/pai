import { useEffect, useRef, useState } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** True when the visitor has asked the OS/browser for reduced motion. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(REDUCED_MOTION_QUERY).matches;
}

/**
 * Tracks prefers-reduced-motion and follows changes to it. Starts as false
 * on the server and the first client render (so hydration matches), then
 * picks up the real value right after mount.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(REDUCED_MOTION_QUERY);
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  return reduced;
}

/**
 * Fade/slide-in on scroll that never hides content it can't bring back.
 *
 * Content is visible by default: in the server HTML, without JS, without
 * IntersectionObserver, under prefers-reduced-motion, and when the element
 * is already on screen at mount. Only an element that starts below the
 * fold, with motion allowed, is hidden and then revealed as it scrolls in.
 *
 * `visible`  – apply the shown styles (opacity 1 / no offset) when true.
 * `animated` – true only once a real scroll reveal has happened; use it to
 *              trigger extra motion such as a number count-up.
 */
export function useRevealOnScroll<T extends HTMLElement>(threshold = 0.3) {
  const ref = useRef<T>(null);
  const [state, setState] = useState<"static" | "hidden" | "revealed">("static");

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
    if (prefersReducedMotion()) return;

    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) return;

    setState("hidden");
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setState("revealed");
          obs.disconnect();
        }
      },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);

  return { ref, visible: state !== "hidden", animated: state === "revealed" };
}

/**
 * Counts the first number in `target` up from 0 when `trigger` turns true
 * (e.g. "12,000+" -> "0+" … "12,000+"). Shows `target` as-is until then,
 * so the real value is what renders on the server and when motion is off.
 */
export function useCountUp(target: string, trigger: boolean): string {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    setDisplay(target);
    if (!trigger) return;
    const match = target.match(/^(.*?)(\d[\d,]*)(.*)$/);
    if (!match) return;
    const [, prefix, numStr, suffix] = match;
    const num = parseInt(numStr.replace(/,/g, ""), 10);
    if (isNaN(num)) return;

    const duration = 1400;
    const startTime = performance.now();
    let frame = 0;
    function step(now: number) {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(prefix + Math.round(eased * num).toLocaleString() + suffix);
      if (progress < 1) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [trigger, target]);

  return display;
}
