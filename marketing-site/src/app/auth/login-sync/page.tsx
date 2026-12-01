"use client";

import { useEffect } from "react";

const AUTH_KEY = "pai-auth";
// The only thing ever allowed to embed this page (see next.config.ts's
// frame-ancestors on this route) — using it as postMessage's targetOrigin
// here too, rather than "*", means the browser itself won't deliver these
// messages anywhere else even if this page somehow ended up embedded
// elsewhere.
const LMS = process.env.NEXT_PUBLIC_LMS_URL || "https://learn.paii.ca";

// Loaded in a hidden iframe by the student portal's login() — sets this
// origin's own session so a direct login on the student portal (not
// through the marketing site's own ssoLink handoff) still shows up here
// too. Just writes to localStorage and lets auth-context.tsx's own
// `storage` event listener pick the change up in any already-open tab on
// this origin, the same way it already does for logout-sync; this page
// itself renders nothing and doesn't need its own copy of that logic.
//
// The session data arrives via postMessage, not the URL — it used to ride
// in this page's own query string (?t=...&r=...&u=...), which meant every
// login wrote live access/refresh tokens and profile PII into this site's
// own server/CDN access logs. Request it from the parent instead: send
// "ready", the parent (which only replies to its own iframe, origin-
// checked) posts back the actual payload.
export default function LoginSyncPage() {
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== window.parent || e.data?.type !== "pai-sync-data") return;
      const { t, r, u } = e.data as { t?: string; r?: string; u?: unknown };
      if (!t) return;
      localStorage.setItem(AUTH_KEY, JSON.stringify({
        state: { user: u ?? null, accessToken: t, refreshToken: r || null },
        version: 0,
      }));
      // Tells the parent it's safe to remove this iframe now — onload alone
      // fires once the document loads, before this effect runs, so removing
      // on onload can kill the iframe before the localStorage write above
      // ever happens (see the syncViaIframe fix on the sender side).
      try { window.parent.postMessage({ type: "pai-sync-complete" }, LMS); } catch {}
      window.removeEventListener("message", onMessage);
    }
    window.addEventListener("message", onMessage);
    try { window.parent.postMessage({ type: "pai-sync-ready" }, LMS); } catch {}
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return null;
}
