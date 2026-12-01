"use client";

import { useEffect } from "react";

// The only thing ever allowed to embed this page (see next.config.ts's
// frame-ancestors on this route) — using it as postMessage's targetOrigin
// below, rather than "*", means the browser itself won't deliver this
// message anywhere else even if this page somehow ended up embedded
// elsewhere.
const LMS = process.env.NEXT_PUBLIC_LMS_URL || "https://learn.paii.ca";

// Loaded in a hidden iframe by the student portal's logout() — clears this
// origin's own session so the two apps' independent localStorage copies
// (see auth-context.tsx) don't drift out of sync when this app wasn't the
// one that initiated the sign-out. Any other open tabs on this origin pick
// the change up via auth-context.tsx's own `storage` event listener.
//
// This route is carved out of the site-wide X-Frame-Options: DENY policy
// (see next.config.ts) with a scoped Content-Security-Policy that only
// allows framing from the student portal's own origin — nothing else on
// the site should ever be embeddable.
export default function LogoutSyncPage() {
  useEffect(() => {
    localStorage.removeItem("pai-auth");
    // Tells the parent it's safe to remove this iframe now — onload alone
    // fires once the document loads, before this effect runs, so removing
    // on onload can kill the iframe before the localStorage write above
    // ever happens (see the syncViaIframe fix on the sender side).
    try { window.parent.postMessage({ type: "pai-sync-complete" }, LMS); } catch {}
  }, []);

  return null;
}
