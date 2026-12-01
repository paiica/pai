"use client";

import { useEffect, useRef, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle, ArrowRight, BookOpen, Award, Loader2 } from "lucide-react";
import { useCartStore } from "@/store/cart.store";
import { useAuthStore } from "@/store/auth.store";
import { useCurrencyStore } from "@/store/currency.store";
import { api } from "@/lib/api";

function CheckoutSuccessContent() {
  const searchParams = useSearchParams();
  const isCertification = searchParams.get("type") === "certification";
  const [show, setShow] = useState(false);
  // When the cart had more than one paid item, Stripe checkout only ever
  // covers one at a time (there's no multi-line-item session across
  // different course/cert checkout endpoints) — so landing here doesn't
  // mean the whole cart is settled. Before celebrating, check whether a
  // paid item is still waiting and, if so, immediately continue checkout
  // for it instead of silently stranding it (what used to happen).
  const [continuing, setContinuing] = useState(false);
  const [continueError, setContinueError] = useState(false);
  const fetchCart = useCartStore((s) => s.fetchCart);
  const token = useAuthStore((s) => s.accessToken);
  const t = useTranslations("CartSuccess");
  // Guards against firing the continuation POST twice for the same page
  // load (e.g. React re-running the effect, or `fetchCart`/`token`
  // reference changes retriggering it) — without this, two concurrent
  // checkout-session requests for the same item could both succeed and
  // open two live Stripe sessions for one purchase.
  const continuationStartedRef = useRef(false);

  useEffect(() => { setTimeout(() => setShow(true), 100); }, []);
  // The webhook that fulfilled this purchase already removed the item from
  // the account cart server-side — refresh so the cart badge/page reflect
  // that immediately instead of showing stale pre-purchase state.
  useEffect(() => {
    if (continuationStartedRef.current) return;
    (async () => {
      await fetchCart();
      if (!token) return;
      const remaining = useCartStore.getState().items.find((i) => (i.final_price ?? i.price) > 0);
      if (!remaining) {
        try { sessionStorage.removeItem("paii_pending_promo"); } catch { /* non-critical */ }
        return;
      }

      continuationStartedRef.current = true;
      setContinuing(true);
      // This is a fresh full page load (Stripe redirected back from its own
      // origin), so the currency store hasn't been populated yet — load it
      // before deciding whether to pass a currency override.
      await useCurrencyStore.getState().init();
      const { currencies, currency } = useCurrencyStore.getState();
      const activeCurrency = currencies.find((c) => c.code === currency);
      const isDefaultCurrency = !activeCurrency || activeCurrency.is_default;
      // Carried over from the cart page via sessionStorage — this fresh page
      // load has no access to that component's promoCode state otherwise,
      // and without it a promo code would silently stop applying after the
      // first paid item.
      let pendingPromo: string | undefined;
      try { pendingPromo = sessionStorage.getItem("paii_pending_promo") || undefined; } catch { /* unavailable */ }
      const endpoint = remaining.type === "course" ? "/payments/course-checkout" : "/payments/certification-checkout";
      const body = remaining.type === "course"
        ? { course_id: remaining.course_id, promo_code: pendingPromo, currency: isDefaultCurrency ? undefined : activeCurrency?.code }
        : { certification_slug: remaining.slug, promo_code: pendingPromo, currency: isDefaultCurrency ? undefined : activeCurrency?.code };
      try {
        const res = await api.post<any>(endpoint, body, token);
        const data = res?.data ?? res;
        if (data.checkout_url) {
          window.location.href = data.checkout_url;
        } else {
          // Resolved without a checkout session (e.g. turned out free) —
          // nothing more to pay for, re-check for anything left after this.
          try { sessionStorage.removeItem("paii_pending_promo"); } catch { /* non-critical */ }
          await fetchCart();
          setContinuing(false);
        }
      } catch {
        setContinuing(false);
        setContinueError(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchCart, token]);

  if (continuing) {
    return (
      <div className="min-h-screen bg-[#f7f8fa] flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center">
          <Loader2 size={32} className="animate-spin text-navy-600 mx-auto mb-4" />
          <p className="text-navy-900 font-semibold">{t("continuingNextItem")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f7f8fa] flex items-center justify-center p-8">
      <div className={`max-w-md w-full text-center transition-all duration-500 ${show ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"}`}>
        <div className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6 ${isCertification ? "bg-blue-100" : "bg-emerald-100"}`}>
          {isCertification
            ? <Award size={40} className="text-blue-600" />
            : <CheckCircle size={40} className="text-emerald-600" />}
        </div>

        <h1 className="text-2xl font-display font-black text-navy-900 mb-2">
          {isCertification ? t("certHeading") : t("courseHeading")}
        </h1>
        <p className="text-slate-500 mb-8">
          {isCertification ? t("certBody") : t("courseBody")}
        </p>

        {continueError && (
          <div className="mb-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-left">
            <p className="text-sm font-semibold text-amber-900">{t("continueErrorTitle")}</p>
            <p className="text-xs text-amber-700 mt-1">{t("continueErrorBody")}</p>
            <Link href="/cart" className="inline-flex items-center gap-1 text-xs font-bold text-amber-900 hover:underline mt-2">
              {t("continueErrorCta")} <ArrowRight size={12} />
            </Link>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mb-6">
          {isCertification ? (
            <>
              <Link
                href="/certificates"
                className="flex flex-col items-center gap-2 p-4 bg-white rounded-2xl border border-slate-200 hover:border-navy-300 hover:shadow-sm transition-all text-center"
              >
                <Award size={20} className="text-gold-600" />
                <span className="text-sm font-semibold text-navy-900">{t("myCertifications")}</span>
                <span className="text-xs text-slate-400">{t("trackApplication")}</span>
              </Link>
              <Link
                href="/tools"
                className="flex flex-col items-center gap-2 p-4 bg-white rounded-2xl border border-slate-200 hover:border-navy-300 hover:shadow-sm transition-all text-center"
              >
                <BookOpen size={20} className="text-navy-600" />
                <span className="text-sm font-semibold text-navy-900">{t("browseCourses")}</span>
                <span className="text-xs text-slate-400">{t("prepareWhileYouWait")}</span>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/learn"
                className="flex flex-col items-center gap-2 p-4 bg-white rounded-2xl border border-slate-200 hover:border-navy-300 hover:shadow-sm transition-all text-center"
              >
                <BookOpen size={20} className="text-navy-600" />
                <span className="text-sm font-semibold text-navy-900">{t("myCourses")}</span>
                <span className="text-xs text-slate-400">{t("startLearning")}</span>
              </Link>
              <Link
                href="/certificates"
                className="flex flex-col items-center gap-2 p-4 bg-white rounded-2xl border border-slate-200 hover:border-navy-300 hover:shadow-sm transition-all text-center"
              >
                <Award size={20} className="text-gold-600" />
                <span className="text-sm font-semibold text-navy-900">{t("certifications")}</span>
                <span className="text-xs text-slate-400">{t("trackProgress")}</span>
              </Link>
            </>
          )}
        </div>

        <Link
          href="/tools"
          className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-navy-700 transition-colors"
        >
          {t("browseMoreCourses")} <ArrowRight size={13} />
        </Link>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense>
      <CheckoutSuccessContent />
    </Suspense>
  );
}
