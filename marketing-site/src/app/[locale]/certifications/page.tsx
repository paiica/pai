import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { ChevronRight } from "lucide-react";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import { getCurrencyCookie } from "@/lib/currency";
import CertificationsBrowser from "./CertificationsBrowser";
import { COMPARE_PARAM, getCourseStats, parseCompareParam, toComparableCert, type ComparableCert } from "./compare-types";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { hero_enabled: boolean; title?: string; meta_description?: string };

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/certifications?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.data ?? json) as CmsPage;
  } catch {
    return null;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return pageMetadata({
    title: cms?.title || "AI Certification Programs | Professional Artificial Intelligence Institute",
    description: cms?.meta_description || "Compare PAII's AI certifications side by side — who each is for, prerequisites, hours, exam format and price.",
    path: "/certifications",
    locale,
  });
}

// Distinguishes "the backend request failed" from "there are genuinely zero
// certifications" so a transient fetch failure isn't shown as an empty
// catalog. The list comes back from the API already ordered by sort_order,
// which is the order the grid uses; every field the comparison table shows
// is read from these same records (see compare-types.ts), so a newly
// published certification appears and can be compared automatically.
async function getCertifications(locale: string, currency?: string): Promise<{ items: ComparableCert[]; failed: boolean }> {
  try {
    const res = await fetch(`${API}/courses?lang=${locale}${currency ? `&currency=${encodeURIComponent(currency)}` : ""}`, { cache: "no-store" });
    if (!res.ok) return { items: [], failed: true };
    const json = await res.json();
    const raw: any[] = Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : [];
    const live = raw.filter((c: any) => c && c.status !== "archived" && c.slug);
    const stats = await Promise.all(live.map((c: any) => getCourseStats(API, String(c.id ?? ""))));
    const items = live.map((c: any, i: number) => toComparableCert(c, locale, stats[i]));
    return { items, failed: false };
  } catch {
    return { items: [], failed: true };
  }
}

export default async function CertificationsListPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = await getLocale();
  const t = await getTranslations("CertificationsPage");
  const tc = await getTranslations("Common");
  const currency = await getCurrencyCookie();
  const [{ items: certs, failed }, cms, query] = await Promise.all([
    getCertifications(locale, currency),
    getCmsPage(locale),
    searchParams,
  ]);
  const initialCompare = parseCompareParam(query[COMPARE_PARAM], certs.map((c) => c.slug));

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        {/* Hero — CMS-controlled if enabled, otherwise the original hardcoded copy */}
        {cms?.hero_enabled ? (
          <PageHero {...cms} />
        ) : (
          <section className="pb-20 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
            <div
              className="absolute inset-0 opacity-[0.05]"
              style={{
                backgroundImage: "radial-gradient(circle at 1px 1px, rgba(201,145,58,0.9) 1px, transparent 0)",
                backgroundSize: "48px 48px",
              }}
            />
            <div className="container-lg relative">
              <div className="flex items-center gap-2 text-white/60 text-xs font-semibold mb-5">
                <Link href="/" className="hover:text-white transition-colors">{tc("home")}</Link>
                <ChevronRight size={12} className="rtl:-scale-x-100" />
                <span className="text-white">{t("breadcrumb")}</span>
              </div>
              <span className="badge-dark mb-5">{t("heroBadge")}</span>
              <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5 leading-tight">
                {t("heroHeading")}
                <br />
                <span className="text-gradient">{t("heroHeadingHighlight")}</span>
              </h1>
              <p className="text-lg text-white/80 max-w-2xl">
                {t("heroBody")}
              </p>
            </div>
          </section>
        )}

        {/* One grid in the catalog's sort order, each card with a Compare
            checkbox; picking 2+ opens a side-by-side table above it. */}
        <section className="section-padding bg-white">
          <div className="container-lg">
            {failed && (
              <div className="text-center py-20 text-ink-500 text-sm">
                <p className="font-semibold text-ink-700 mb-1">{t("loadErrorHeading")}</p>
                <p>{t("loadErrorBody")}</p>
              </div>
            )}
            {!failed && certs.length === 0 && (
              <div className="text-center py-20 text-ink-500 text-sm">{t("noCertsPublished")}</div>
            )}
            {certs.length > 0 && <CertificationsBrowser certs={certs} initialCompare={initialCompare} />}
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
