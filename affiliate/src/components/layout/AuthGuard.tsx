"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="text-center">
        <Loader2 size={28} className="animate-spin text-navy-400 mx-auto mb-3" />
        <p className="text-sm text-slate-400 font-medium">Loading…</p>
      </div>
    </div>
  );
}

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <AuthGuardInner>{children}</AuthGuardInner>
    </Suspense>
  );
}

function AuthGuardInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, accessToken, _hasHydrated, fetchMe } = useAuthStore();
  const [syncDone, setSyncDone] = useState(false);
  const syncInitiated = useRef(false);

  // Where they were actually headed — passed through to /login so a
  // signed-out click lands back on the right page after logging in,
  // instead of always falling back to /dashboard.
  function redirectTarget() {
    const query = searchParams.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  // Fetch fresh user from server before evaluating auth state (in case localStorage is stale)
  useEffect(() => {
    if (!_hasHydrated || syncInitiated.current) return;
    syncInitiated.current = true;
    if (!accessToken) {
      router.replace(`/login?redirect=${encodeURIComponent(redirectTarget())}`);
      return;
    }
    fetchMe().finally(() => setSyncDone(true));
  }, [_hasHydrated, accessToken, router, fetchMe]);

  // Redirect based on fresh user status after sync
  useEffect(() => {
    if (!syncDone) return;
    if (!user) { router.replace(`/login?redirect=${encodeURIComponent(redirectTarget())}`); return; }
    if (user.status === "pending") { router.replace("/pending-approval"); return; }
    // Suspended isn't something logging back in resolves — a plain bounce,
    // not a redirect target, since sending them back to the same protected
    // page would just trip this exact check again.
    if (user.status === "suspended") { router.replace("/login"); }
  }, [syncDone, user, router]);

  if (!syncDone || !user || user.status !== "approved") {
    return <LoadingScreen />;
  }

  return <>{children}</>;
}
