// Sites whose pictures Next.js may resize, kept in step with
// images.remotePatterns in next.config.ts. Anything else (a local upload in
// development, a pasted link) is shown as it is.
const OPTIMIZED_HOSTS = [/(^|\.)paii\.ca$/, /^pub-0c606097bb0a40d79793d3b80d5cb8c0\.r2\.dev$/];

export function canOptimize(src: string): boolean {
  if (/\.(svg|ico|gif)(\?|$)/i.test(src)) return false;
  if (src.startsWith("/")) return true;
  try {
    const u = new URL(src);
    return u.protocol === "https:" && OPTIMIZED_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/** A small version of a picture for places that need a plain address, such as
 *  the browser tab icon. `width` must be one of Next's sizes (48, 96, 256…). */
export function resizedUrl(src: string, width: number): string {
  return canOptimize(src) ? `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75` : src;
}
