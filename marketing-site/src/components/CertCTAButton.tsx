"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { sendGAEvent } from "@next/third-parties/google";
import { Award, ShoppingCart, Clock, Loader2, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useCart } from "@/contexts/cart-context";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type AppStatus = "pending_payment" | "payment_submitted" | "pending_review" | "approved" | "rejected" | "withdrawn";

export default function CertCTAButton({
  certId,
  certSlug,
  title,
  price,
  className,
}: {
  certId: string;
  certSlug: string;
  title: string;
  price: number;
  className?: string;
}) {
  const t = useTranslations("CertificationDetail");
  const { user, accessToken, hydrated, ssoLink } = useAuth();
  const { addItem, hasItem }            = useCart();
  const [appStatus, setAppStatus]       = useState<AppStatus | null>(null);
  const [checking,  setChecking]        = useState(false);
  const [submitting, setSubmitting]     = useState(false);

  const inCart    = hasItem(certId);
  const base      = className ?? "w-full btn-primary !py-4 !text-base justify-center flex items-center gap-2 mb-3";

  // A ticket is only valid for 60s, so it has to be minted at click time,
  // not pre-computed once at render and left to go stale before the click.
  // Signed out, ssoLink is a plain link to the apply form (with any
  // referral code), which creates the account as part of applying.
  async function goToApply() {
    setSubmitting(true);
    try {
      window.location.href = await ssoLink(`/apply/${certSlug}`);
    } catch {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!user || !accessToken) return;
    setChecking(true);
    fetch(`${API}/applications/my`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        const items: any[] = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
        const match = items.find((a: any) => a.certification_id === certId);
        setAppStatus(match?.status ?? null);
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [user, accessToken, certId]);

  async function handleGetCertified() {
    setSubmitting(true);
    try {
      // Must await this — redirecting to the student portal (a different
      // origin, so this is a full page unload) before the POST resolves
      // aborts the in-flight request, leaving this button showing "In Cart"
      // for an item that was never actually saved server-side.
      if (!inCart) {
        await addItem({ id: certId, type: "certification", slug: certSlug, title, price });
        sendGAEvent("event", "add_to_cart", { currency: "USD", value: price, items: [{ item_id: certId, item_name: title, price }] });
      }
      window.location.href = await ssoLink("/cart");
    } catch {
      setSubmitting(false);
    }
  }

  if (!hydrated) {
    return (
      <div className={`${base} opacity-50 pointer-events-none`}>
        <Award size={18} /> {t("applyNow")}
      </div>
    );
  }

  // Same destination as every other apply link on the page (sticky bar,
  // tabs, bottom call-to-action): the apply form, signed in or not.
  if (!user) {
    return (
      <button onClick={goToApply} disabled={submitting} className={`${base} disabled:opacity-60`}>
        {submitting ? <Loader2 size={18} className="animate-spin" /> : <Award size={18} />}
        {submitting ? t("redirecting") : t("applyNow")}
      </button>
    );
  }

  if (checking) {
    return (
      <div className={`${base} opacity-60 pointer-events-none`}>
        <Loader2 size={18} className="animate-spin" /> {t("checkingStatus")}
      </div>
    );
  }

  // Paid and waiting for an admin to review: nothing for the student to do.
  if (appStatus === "payment_submitted" || appStatus === "pending_review") {
    return (
      <div className={`${base} !bg-amber-500 pointer-events-none`}>
        <Clock size={18} /> {appStatus === "payment_submitted" ? t("paymentReceivedInReview") : t("applicationUnderReview")}
      </div>
    );
  }

  if (appStatus === "approved") {
    if (inCart) {
      return (
        <button onClick={async () => { window.location.href = await ssoLink("/cart"); }} disabled={submitting} className={`${base} disabled:opacity-60`}>
          <CheckCircle2 size={18} /> {t("inCartViewCart")}
        </button>
      );
    }
    return (
      <button onClick={handleGetCertified} disabled={submitting} className={`${base} disabled:opacity-60`}>
        {submitting ? <Loader2 size={18} className="animate-spin" /> : <ShoppingCart size={18} />}
        {submitting ? t("redirecting") : t("getCertified")}
      </button>
    );
  }

  // Started an application but hasn't paid for it yet: the apply form picks
  // up where they left off.
  if (appStatus === "pending_payment") {
    return (
      <button onClick={goToApply} disabled={submitting} className={`${base} disabled:opacity-60`}>
        {submitting ? <Loader2 size={18} className="animate-spin" /> : <Award size={18} />}
        {submitting ? t("redirecting") : t("completeApplication")}
      </button>
    );
  }

  return (
    <button onClick={goToApply} disabled={submitting} className={`${base} disabled:opacity-60`}>
      {submitting ? <Loader2 size={18} className="animate-spin" /> : <Award size={18} />}
      {/* No application yet (signed in or not) is "Apply now"; "Complete
          application" is only for one they've actually started. */}
      {submitting ? t("redirecting") : appStatus === "rejected" || appStatus === "withdrawn" ? t("applyAgain") : t("applyNow")}
    </button>
  );
}
