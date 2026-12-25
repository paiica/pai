"use client";

import { Suspense, useEffect } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useAuthStore } from "@/store/auth.store";

// Pages a signed-out visitor may open. They get `guestView` (the page on
// its own, without the signed-in sidebar and top bar) instead of being sent
// to /login. Today that's only the cart, which shows the guest cart.
const GUEST_PATHS = new Set(["/cart"]);

type Props = { children: React.ReactNode; guestView?: React.ReactNode };

export default function AuthGuard(props: Props) {
  return (
    <Suspense fallback={null}>
      <AuthGuardInner {...props} />
    </Suspense>
  );
}

function AuthGuardInner({ children, guestView }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // A session is defined by having a token, not by already having a
  // resolved user profile object — e.g. right after the SSO handoff from
  // the marketing site, the token is valid immediately but the profile is
  // still being fetched (or a page reload happens before that finishes).
  // Gating on `user` instead bounced people with perfectly valid sessions
  // straight back to /login any time it happened to be momentarily null.
  const { accessToken, _hasHydrated } = useAuthStore();
  const guestAllowed = guestView !== undefined && GUEST_PATHS.has(pathname);

  useEffect(() => {
    if (_hasHydrated && !accessToken && !guestAllowed) {
      // Preserve where they were actually headed (e.g. /cart) — otherwise
      // the login page has nothing to go on and falls back to /dashboard,
      // so a signed-out visitor clicking "Cart" ends up on their dashboard
      // with no cart in sight instead of back where they clicked from.
      const query = searchParams.toString();
      const target = query ? `${pathname}?${query}` : pathname;
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
    }
  }, [_hasHydrated, accessToken, guestAllowed, pathname, searchParams, router]);

  if (!_hasHydrated) return null;
  if (!accessToken) return guestAllowed ? <>{guestView}</> : null;

  return <>{children}</>;
}
