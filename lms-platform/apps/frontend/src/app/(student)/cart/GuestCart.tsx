"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ShoppingCart, X, ArrowRight, Loader2, Info, BookOpen, GraduationCap } from "lucide-react";
import { useGuestCartStore } from "@/store/guest-cart.store";
import { useCurrencyStore } from "@/store/currency.store";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
const MARKETING = process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca";

type GuestItem = {
  slug: string;
  title: string;
  subtitle?: string;
  price: number;
  thumbnail_url?: string;
};

// The cart a signed-out visitor sees. Items are kept in this browser only;
// checking out needs an account, so the main action is "Create account and
// check out" and both it and "Sign in" come back here afterwards, where the
// items have been moved into the account cart (see mergeGuestCart).
export default function GuestCart() {
  const t = useTranslations("Cart");
  const locale = useLocale();
  const entries = useGuestCartStore((s) => s.entries);
  const load = useGuestCartStore((s) => s.load);
  const remove = useGuestCartStore((s) => s.remove);

  const currencies = useCurrencyStore((s) => s.currencies);
  const initCurrencies = useCurrencyStore((s) => s.init);
  const baseCurrency = currencies.find((c) => c.is_default);
  const baseCode = baseCurrency?.code ?? "USD";
  const baseSymbol = baseCurrency?.symbol ?? "$";

  const [details, setDetails] = useState<Record<string, GuestItem>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); initCurrencies(); }, [load, initCurrencies]);

  // Titles and prices always come from the public course endpoint, never
  // from storage, so the visitor sees today's price.
  const slugKey = entries.map((e) => e.slug).join(",");
  useEffect(() => {
    let cancelled = false;
    const missing = entries.filter((e) => !details[e.slug]);
    if (missing.length === 0) { setLoading(false); return; }
    setLoading(true);
    Promise.all(missing.map(async (e) => {
      try {
        const res = await fetch(`${API_BASE}/prep-courses/${encodeURIComponent(e.slug)}?lang=${encodeURIComponent(locale)}`);
        if (res.status === 404) return { slug: e.slug, gone: true as const };
        if (!res.ok) return null;
        const json = await res.json();
        const c = json?.data ?? json;
        if (!c?.id) return { slug: e.slug, gone: true as const };
        return {
          slug: e.slug,
          item: {
            slug: e.slug,
            title: c.title ?? e.slug,
            subtitle: c.subtitle ?? undefined,
            price: Number(c.price ?? 0),
            thumbnail_url: c.thumbnail_url ?? undefined,
          } as GuestItem,
        };
      } catch {
        return null;
      }
    })).then((results) => {
      if (cancelled) return;
      const next: Record<string, GuestItem> = {};
      for (const r of results) {
        if (!r) continue;
        if ("gone" in r) remove(r.slug); // course no longer offered
        else next[r.slug] = r.item;
      }
      setDetails((d) => ({ ...d, ...next }));
      setLoading(false);
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugKey, locale]);

  const items = entries.map((e) => details[e.slug]).filter(Boolean) as GuestItem[];
  const subtotal = items.reduce((s, i) => s + i.price, 0);
  const registerHref = `/register?redirect=${encodeURIComponent("/cart")}`;
  const loginHref = `/login?redirect=${encodeURIComponent("/cart")}`;

  const formatPrice = (n: number) => (n === 0 ? t("free") : `${baseSymbol}${n.toFixed(2)} ${baseCode}`);

  return (
    <div className="min-h-screen bg-[#f7f8fa]">
      {/* Slim bar — the signed-in sidebar and top bar aren't shown to guests */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <Link href={MARKETING} className="flex items-center">
            <Image src="/paii.logo.png" alt="Professional Artificial Intelligence Institute" width={110} height={44} className="object-contain" style={{ maxHeight: "40px", width: "auto" }} />
          </Link>
          <Link href={loginHref} className="text-sm font-semibold text-navy-700 hover:text-navy-900">
            {t("guestSignIn")}
          </Link>
        </div>
      </div>

      {loading && entries.length > 0 && items.length === 0 ? (
        <div className="flex items-center justify-center py-32">
          <Loader2 size={24} className="animate-spin text-slate-300" />
        </div>
      ) : entries.length === 0 ? (
        /* ── Empty guest cart ── */
        <div className="flex items-center justify-center p-8 pt-20">
          <div className="text-center max-w-sm">
            <div className="w-20 h-20 rounded-3xl bg-slate-100 flex items-center justify-center mx-auto mb-6">
              <ShoppingCart size={36} className="text-slate-300" />
            </div>
            <h2 className="text-2xl font-display font-black text-navy-900 mb-2">{t("emptyHeading")}</h2>
            <p className="text-slate-400 text-sm mb-8 leading-relaxed">{t("guestEmptyBody")}</p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <a href={`${MARKETING}/courses`} className="btn-primary w-full sm:w-auto justify-center">
                <BookOpen size={15} /> {t("browseCourses")}
              </a>
              <a href={`${MARKETING}/certifications`} className="btn-outline w-full sm:w-auto justify-center">
                <GraduationCap size={15} /> {t("browseCertifications")}
              </a>
            </div>
            <p className="text-sm text-slate-500 mt-6">
              {t("guestHaveAccount")}{" "}
              <Link href={loginHref} className="text-navy-700 font-semibold hover:text-navy-900">{t("guestSignIn")}</Link>
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="max-w-5xl mx-auto px-6 pt-6">
            <h1 className="text-xl font-display font-black text-navy-900 leading-none">{t("heading")}</h1>
            <p className="text-xs text-slate-400 mt-1">{entries.length} {entries.length !== 1 ? t("itemPlural") : t("itemSingular")}</p>
          </div>

          <div className="max-w-5xl mx-auto px-6 py-6">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
              {/* ── Items ── */}
              <div className="lg:col-span-3 space-y-3">
                {items.map((item) => (
                  <div key={item.slug} className="bg-white rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4 p-4">
                    {item.thumbnail_url ? (
                      <img src={item.thumbnail_url} alt="" className="w-16 h-16 object-cover flex-shrink-0 rounded-xl" />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-400 to-cyan-500 flex items-center justify-center flex-shrink-0 text-white font-black text-lg">
                        {item.title.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide bg-blue-50 text-blue-700">
                        {t("typeCourse")}
                      </span>
                      <p className="font-bold text-navy-900 text-sm leading-snug mt-1">{item.title}</p>
                      {item.subtitle && <p className="text-xs text-slate-400 mt-0.5 truncate">{item.subtitle}</p>}
                      <p className="font-black text-navy-900 text-sm mt-2">
                        {item.price === 0 ? <span className="text-emerald-600">{t("free")}</span> : formatPrice(item.price)}
                      </p>
                    </div>
                    <button
                      onClick={() => remove(item.slug)}
                      className="p-1.5 text-slate-300 hover:text-red-400 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0 self-start"
                      title={t("removeItemTitle")}
                      aria-label={t("removeItemTitle")}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {/* ── Summary ── */}
              <div className="lg:col-span-2">
                <div className="sticky top-6 bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-4">{t("orderSummary")}</p>
                  <div className="space-y-2 mb-4">
                    {items.map((item) => (
                      <div key={item.slug} className="flex justify-between gap-3">
                        <span className="text-xs text-slate-500 truncate flex-1">{item.title}</span>
                        <span className="text-xs font-semibold text-slate-700 flex-shrink-0">
                          {item.price === 0 ? t("free") : `${baseSymbol}${item.price.toFixed(2)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between items-baseline font-black text-navy-900 text-lg pt-3 border-t border-slate-100">
                    <span>{t("subtotal")}</span>
                    <span>{baseSymbol}{subtotal.toFixed(2)} <span className="text-xs">{baseCode}</span></span>
                  </div>

                  <p className="text-[11px] text-slate-400 mt-3 leading-relaxed flex gap-1.5">
                    <Info size={12} className="flex-shrink-0 mt-0.5" />
                    {t("guestNote")}
                  </p>

                  <Link
                    href={registerHref}
                    className="mt-5 w-full flex items-center justify-center gap-2 py-4 bg-navy-900 hover:bg-navy-700 text-white rounded-2xl font-black text-sm transition-all shadow-sm"
                  >
                    {t("guestCheckoutCta")} <ArrowRight size={15} className="rtl:rotate-180" />
                  </Link>
                  <p className="text-center text-sm text-slate-500 mt-4">
                    {t("guestHaveAccount")}{" "}
                    <Link href={loginHref} className="text-navy-700 font-semibold hover:text-navy-900">{t("guestSignIn")}</Link>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
