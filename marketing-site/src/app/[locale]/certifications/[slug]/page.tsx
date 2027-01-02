import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import Link from "@/components/LocaleLink";
import Image from "next/image";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import StickyEnrollBar from "./StickyEnrollBar";
import CertTabs from "./CertTabs";
import type { PageTabsData } from "./cert-types";
import {
  CheckCircle2, ArrowRight, ChevronRight,
  Shield, Quote, Tag, Clock, Layers, ListChecks, Timer, Target,
  CalendarCheck, Monitor, RotateCcw,
} from "lucide-react";
import CertEmblem, { emblemPalette } from "@/components/CertEmblem";
import CertCTAButton from "@/components/CertCTAButton";
import ReadMore from "@/components/ReadMore";
import FormattedDescription from "@/components/FormattedDescription";
import InstructorCard from "@/components/InstructorCard";
import { getCurrencyCookie, type ResolvedPrice } from "@/lib/currency";
import { jsonLdScript, pageMetadata } from "@/lib/seo";
import { getCourseStats } from "../compare-types";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CurriculumModule = { title: string };
type CurriculumItem   = { title: string; description: string; modules?: CurriculumModule[] };
type FaqItem         = { question: string; answer: string };
type Testimonial     = { name: string; role: string; company: string; quote: string; avatar_initials: string };
type MarketingMeta   = {
  reviews_rating: string; reviews_count: string; social_proof: string;
  hero_badge_label: string; prerequisites: string; enrollment_includes: string[]; exam_delivery?: string;
  page_tabs?: PageTabsData;
};

type Cert = {
  id: string; slug: string; acronym: string; title: string;
  level: string; status: string; badge_icon: string; badge_image_url?: string;
  price: number; description: string; long_description: string;
  learning_outcomes: string[]; target_audience: string[];
  curriculum_overview: CurriculumItem[];
  faqs_json: FaqItem[];
  marketing_meta?: MarketingMeta;
  testimonials?: Testimonial[];
  skills?: string[];
  related_slugs?: string[];
  certificate_preview_url?: string;
  duration_weeks: number; total_lessons: number; total_hours: number;
  passing_score: number; exam_duration_minutes: number;
  exam_questions_count: number; validity_years: number;
  max_retakes_included: number; retake_fee: number;
  resolved_price?: ResolvedPrice;
  min_years_experience?: number | null;
  min_training_hours?: number | null;
  industry_focus?: string[];
  required_education?: string[];
  required_documents?: string[];
  modules?: { title: string; description?: string; _count?: { lessons: number } }[];
  instructors?: {
    is_lead: boolean;
    user: {
      profile?: {
        first_name?: string; last_name?: string; avatar_url?: string; bio?: string;
        job_title?: string; company?: string; years_experience?: number;
        education_entries?: any[]; experience_entries?: any[];
      };
    };
  }[];
};

type DiscountRule = { scope: string; certification_id?: string | null; discount_type: string; discount_value: string | number; applies_to?: string };

// The best membership discount on this certification, worked out from the
// public membership plans with the same rules checkout applies (see the
// backend's MembershipsService.getDiscountForCertification): a plan rule
// for all certifications or for this one, for purchases. Nothing is shown
// unless an admin has set such a rule, so the page never promises a member
// price checkout wouldn't honour. Fixed amounts are stored in the base
// currency, so they're converted at the displayed price's rate.
async function getMemberOffer(certId: string, price: number, priceRate: number) {
  if (!(price > 0)) return null;
  try {
    const res = await fetch(`${API}/membership-plans`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const json = await res.json();
    const plans: any[] = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
    let best: { saving: number; percent: number | null } | null = null;
    for (const plan of plans) {
      for (const r of (plan?.discount_rules ?? []) as DiscountRule[]) {
        const forThisCert = r.scope === "all_certifications" || (r.scope === "specific_certification" && r.certification_id === certId);
        const forPurchase = !r.applies_to || r.applies_to === "both" || r.applies_to === "purchase";
        if (!forThisCert || !forPurchase) continue;
        const v = Number(r.discount_value) || 0;
        const isPct = r.discount_type === "percentage";
        const saving = isPct ? (price * v) / 100 : v * priceRate;
        if (saving > 0 && (!best || saving > best.saving)) best = { saving, percent: isPct ? v : null };
      }
    }
    if (!best) return null;
    const saving = Math.min(price, Math.round(best.saving * 100) / 100);
    return { price: Math.round((price - saving) * 100) / 100, saving, percent: best.percent };
  } catch {
    return null;
  }
}

async function getCert(slug: string, locale: string, currency?: string): Promise<Cert | null> {
  try {
    const res = await fetch(`${API}/courses/${slug}?lang=${locale}${currency ? `&currency=${currency}` : ""}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data ?? json ?? null;
  } catch { return null; }
}

async function getRelatedCerts(slugs: string[], locale: string, currency?: string): Promise<Cert[]> {
  if (!slugs.length) return [];
  const results = await Promise.all(
    slugs.map((s) =>
      fetch(`${API}/courses/${s}?lang=${locale}${currency ? `&currency=${currency}` : ""}`, { cache: "no-store" })
        .then((r) => r.ok ? r.json() : null)
        .then((j) => j?.data ?? j ?? null)
        .catch(() => null)
    )
  );
  return results.filter(Boolean) as Cert[];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const locale = await getLocale();
  const { slug } = await params;
  const cert = await getCert(slug, locale);
  if (!cert) return { title: "Not Found" };
  return pageMetadata({
    title: `${cert.title} (${cert.acronym})`,
    description: cert.description,
    image: cert.badge_image_url,
    path: `/certifications/${slug}`,
    locale,
  });
}

function safeArray<T>(val: unknown, fallback: T[] = []): T[] {
  return Array.isArray(val) ? (val as T[]) : fallback;
}

export default async function CertificationDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const locale = await getLocale();
  const { slug } = await params;
  const currency = await getCurrencyCookie();
  const cert = await getCert(slug, locale, currency);
  if (!cert || cert.status === "archived") notFound();

  const t  = await getTranslations("CertificationDetail");
  const tc = await getTranslations("Common");

  const resolved = cert.resolved_price;
  const certPrice = resolved ? resolved.price : Number(cert.price);
  const currencySymbol = resolved?.symbol ?? "$";
  const currencyCode = resolved?.currency_code ?? "USD";

  const lmsUrl = process.env.NEXT_PUBLIC_LMS_URL || "https://learn.paii.ca";
  const applyUrl = `${lmsUrl}/apply/${cert.slug}`;

  const learningOutcomes   = safeArray<string>(cert.learning_outcomes);
  const targetAudience     = safeArray<string>(cert.target_audience);
  const faqs               = safeArray<FaqItem>(cert.faqs_json);
  const testimonials       = safeArray<Testimonial>(cert.testimonials);
  const skills             = safeArray<string>(cert.skills);
  const relatedSlugsRaw    = safeArray<string>(cert.related_slugs);
  const instructors        = safeArray(cert.instructors);

  const curriculumRaw = safeArray<CurriculumItem>(cert.curriculum_overview);
  const modulesRaw    = safeArray(cert.modules);
  const curriculum: CurriculumItem[] = curriculumRaw.length > 0
    ? curriculumRaw
    : modulesRaw.map((m: any) => ({ title: m.title, description: m.description ?? "" }));

  // The certification's required courses and their modules (see
  // getCourseStats). Lesson totals aren't shown: courses and modules are how
  // the programme is structured for students.
  const courseStats = await getCourseStats(API, cert.id);
  const courseCount = courseStats?.courses ?? 0;
  const moduleCount = courseStats?.modules ?? 0;

  // Fees are stored in the same base currency as the price, so convert them
  // at the price's rate; showing the raw number beside a converted price's
  // symbol mislabelled it.
  const priceRate = resolved?.is_converted && Number(cert.price) > 0 ? certPrice / Number(cert.price) : 1;
  const retakeFee = Math.round(Number(cert.retake_fee) * priceRate * 100) / 100;

  const meta               = cert.marketing_meta;
  const socialProof        = meta?.social_proof        || "";
  const heroBadgeLabel     = meta?.hero_badge_label    || t("defaultHeroBadge");
  const prerequisites      = meta?.prerequisites        || "";
  const enrollmentIncludes = safeArray<string>(meta?.enrollment_includes, [
    t("defaultIncludePracticeExam"),
    t("defaultIncludeDigitalCert"),
    t("defaultIncludeLinkedin"),
  ]);

  const certPreviewUrl = cert.certificate_preview_url || "";
  const relatedCerts   = await getRelatedCerts(relatedSlugsRaw, locale, currency);
  const isComingSoon   = cert.status === "coming_soon";

  const ratingValue  = Number(meta?.reviews_rating);
  const reviewCount  = Number(meta?.reviews_count);
  const courseJsonLd = {
    "@context": "https://schema.org",
    "@type": "Course",
    name: `${cert.title} (${cert.acronym})`,
    description: cert.description,
    provider: { "@type": "Organization", name: "Professional Artificial Intelligence Institute", sameAs: "https://paii.ca" },
    ...(certPrice > 0 && { offers: { "@type": "Offer", price: certPrice, priceCurrency: currencyCode, availability: "https://schema.org/InStock", url: `https://paii.ca/certifications/${cert.slug}` } }),
    hasCourseInstance: { "@type": "CourseInstance", courseMode: "online" },
    ...(ratingValue > 0 && reviewCount > 0 && { aggregateRating: { "@type": "AggregateRating", ratingValue, reviewCount } }),
  };

  // ── Hero, key facts and policy panels ───────────────────────────────────
  const palette = emblemPalette(cert.level);
  const memberOffer = isComingSoon ? null : await getMemberOffer(cert.id, certPrice, priceRate);

  const examQuestions = cert.exam_questions_count > 0 ? cert.exam_questions_count : 75;
  const examMinutes   = cert.exam_duration_minutes > 0 ? cert.exam_duration_minutes : 90;
  const validityYears = cert.validity_years > 0 ? cert.validity_years : 2;
  const retakeFeeText = retakeFee > 0 ? `${currencySymbol}${retakeFee.toLocaleString()} ${currencyCode}` : "";

  const keyFacts: { icon: typeof Clock; label: string; value: string; note?: string | null }[] = [
    ...(Number(cert.total_hours) > 0 ? [{ icon: Clock, label: t("factLearning"), value: t("factLearningValue", { count: Number(cert.total_hours) }) }] : []),
    ...(courseCount > 0 ? [{
      icon: Layers, label: t("factProgram"),
      value: moduleCount > 0 ? t("coursesAcrossModules", { courses: courseCount, modules: moduleCount }) : t("coursesCount", { count: courseCount }),
    }] : []),
    { icon: ListChecks, label: t("factExam"), value: t("examFormatValue", { count: examQuestions }) },
    { icon: Timer, label: t("examDurationLabel"), value: t("minutesValue", { count: examMinutes }) },
    { icon: Target, label: t("passingScoreLabel"), value: `${cert.passing_score}%` },
    { icon: CalendarCheck, label: t("validityLabel"), value: t("yearsValue", { count: validityYears }) },
    { icon: Monitor, label: t("examDeliveryLabel"), value: meta?.exam_delivery?.trim() || t("examDeliveryValue") },
    {
      icon: RotateCcw, label: t("retakesLabel"),
      // max_retakes_included is how many retakes may be bought after the first
      // attempt; none of them is free, so the fee is always shown with it.
      value: cert.max_retakes_included > 0
        ? t("retakesIncluded", { count: cert.max_retakes_included })
        : retakeFeeText ? t("retakeFeeValue", { price: retakeFeeText }) : t("contactUs"),
      note: cert.max_retakes_included > 0 && retakeFeeText ? t("retakeFeeNote", { price: retakeFeeText }) : null,
    },
  ];

  // The CMS "includes" list (or its defaults), exactly as entered.
  const includedItems = enrollmentIncludes.filter(Boolean);

  const policies: { label: string; value: string }[] = [
    ...(certPrice > 0 ? [{ label: t("policyFee"), value: `${currencySymbol}${certPrice.toLocaleString()} ${currencyCode} · ${t("oneTimeFeeLifetime")}` }] : []),
    ...(memberOffer ? [{ label: t("memberPrice"), value: `${currencySymbol}${memberOffer.price.toLocaleString()} ${currencyCode}` }] : []),
    {
      label: t("policyRetakes"),
      value: [
        cert.max_retakes_included > 0 ? t("retakesIncluded", { count: cert.max_retakes_included }) : null,
        retakeFeeText ? (cert.max_retakes_included > 0 ? retakeFeeText : t("retakeFeeValue", { price: retakeFeeText })) : null,
      ].filter(Boolean).join(" · ") || t("contactUs"),
    },
    { label: t("policyValidity"), value: t("yearsValue", { count: validityYears }) },
    { label: t("policyRefund"), value: t("policyRefundValue") },
    { label: t("policyPayment"), value: t("securePayment") },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(courseJsonLd) }} />
      <Navbar />
      {!isComingSoon && <StickyEnrollBar certId={cert.id} slug={cert.slug} title={cert.title} acronym={cert.acronym} level={cert.level} price={certPrice} memberPrice={memberOffer?.price ?? null} currencySymbol={currencySymbol} />}

      <main id="main-content" tabIndex={-1}>
        {/* ── HERO ── */}
        {/* Two columns: the certification's emblem on the left, and everything
            needed to decide on the right (what it is, who it's for, the price
            and the button). All text comes from the certification's CMS
            fields; only the layout is set here. */}
        <section
          className="bg-hero-dark relative overflow-hidden"
          style={{ paddingTop: "calc(var(--header-height, 88px) + 40px)" }}
        >
          {/* Level-coloured light behind the emblem, plus a faint grid */}
          <div
            aria-hidden="true"
            className="absolute -top-24 start-[-10%] w-[70%] h-[130%] rounded-full blur-3xl opacity-40 pointer-events-none"
            style={{ background: `radial-gradient(circle, ${palette.glow} 0%, transparent 65%)` }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-[0.07] pointer-events-none"
            style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.5) 1px, transparent 1px)", backgroundSize: "64px 64px", maskImage: "radial-gradient(ellipse at 30% 40%, #000 0%, transparent 70%)", WebkitMaskImage: "radial-gradient(ellipse at 30% 40%, #000 0%, transparent 70%)" }}
          />

          <div className="container-lg relative">
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-white/60 text-xs font-semibold mb-8 lg:mb-10">
              <Link href="/" className="hover:text-white">{tc("home")}</Link>
              <ChevronRight size={12} className="rtl:-scale-x-100" />
              <Link href="/certifications" className="hover:text-white">{t("certificationsBreadcrumb")}</Link>
              <ChevronRight size={12} className="rtl:-scale-x-100" />
              <span className="text-white" aria-current="page">{cert.acronym}</span>
            </nav>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center pb-24 lg:pb-28">
              {/* Emblem */}
              <div className="lg:col-span-5 flex justify-center lg:justify-start">
                <CertEmblem
                  acronym={cert.acronym}
                  level={cert.level}
                  title={`${cert.acronym} — ${cert.title}`}
                  className="w-56 h-56 sm:w-72 sm:h-72 lg:w-[26rem] lg:h-[26rem] drop-shadow-2xl"
                />
              </div>

              {/* Decision column */}
              <div className="lg:col-span-7 max-w-2xl">
                <span className="inline-flex items-center rounded-full border border-white/40 px-3.5 py-1 text-xs font-semibold text-white mb-5">
                  {heroBadgeLabel}
                </span>

                <h1 className="text-4xl md:text-5xl font-display font-semibold text-white leading-[1.1] tracking-tight">
                  {cert.title} <span className="whitespace-nowrap">({cert.acronym})</span>
                </h1>

                {prerequisites && (
                  <p className="text-lg md:text-xl font-semibold text-white mt-5">{prerequisites}</p>
                )}

                {cert.description && (
                  <p className="text-base md:text-lg text-white/80 leading-relaxed mt-3">{cert.description}</p>
                )}

                <div className="h-px bg-white/15 my-7" />

                {isComingSoon ? (
                  <div>
                    <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/15 border border-amber-300/40 text-amber-200 font-semibold text-sm px-4 py-2">
                      <Clock size={15} /> {t("enrollmentOpeningSoon")}
                    </div>
                    <p className="text-white/60 text-sm mt-3">{t("comingSoonBody")}</p>
                    {certPrice > 0 && (
                      <p className="text-white/60 text-xs mt-2">
                        {currencySymbol}{certPrice.toLocaleString()} {currencyCode} · {t("priceSubjectToChange")}
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <div className="flex flex-wrap items-end gap-x-10 gap-y-5">
                      {memberOffer ? (
                        <>
                          <div>
                            <div className="text-sm font-bold text-white">{t("memberPrice")}</div>
                            <div className="text-3xl font-display font-bold text-white mt-0.5">{currencySymbol}{memberOffer.price.toLocaleString()}</div>
                          </div>
                          <div>
                            <div className="text-sm text-white/70">{t("fullPrice")}</div>
                            <div className="text-3xl font-display text-white/80 mt-0.5">{currencySymbol}{certPrice.toLocaleString()}</div>
                          </div>
                        </>
                      ) : (
                        <div>
                          <div className="text-sm text-white/70">{t("certificationFee")}</div>
                          <div className="text-3xl font-display font-bold text-white mt-0.5">
                            {certPrice > 0 ? `${currencySymbol}${certPrice.toLocaleString()}` : t("free")}
                          </div>
                        </div>
                      )}
                      <div className="sm:ms-auto w-full sm:w-auto">
                        <CertCTAButton
                          certId={cert.id}
                          certSlug={cert.slug}
                          title={cert.title}
                          price={certPrice}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white hover:bg-teal-50 text-ink-900 font-bold text-base px-8 py-3.5 rounded-full shadow-lg transition-colors"
                        />
                      </div>
                    </div>
                    <p className="text-xs text-white/60 mt-4">
                      {currencyCode}{resolved?.is_converted ? ` · ${t("approx")}` : ""} · {t("oneTimeFeeLifetime")}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mt-4 text-sm font-semibold">
                      <Link href="/membership" className="inline-flex items-center gap-1.5 text-white hover:text-teal-200">
                        {memberOffer
                          ? memberOffer.percent
                            ? t("saveWithMembershipPct", { pct: memberOffer.percent })
                            : t("saveWithMembershipAmount", { amount: `${currencySymbol}${memberOffer.saving.toLocaleString()}` })
                          : t("learnAboutMembership")}
                        <ChevronRight size={14} className="rtl:-scale-x-100" />
                      </Link>
                      <Link href="/corporate" className="inline-flex items-center gap-1.5 text-white/70 hover:text-white">
                        {t("corporateGroupPricing")} <ChevronRight size={14} className="rtl:-scale-x-100" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ── KEY FACTS ── */}
        {/* A white bar lifted over the hero's bottom edge. It merges the old
            exam strip with the facts from the old price card, so nothing
            that was shown before is lost. */}
        <section className="relative z-10 -mt-14 lg:-mt-16">
          <div className="container-lg">
            <dl className="bg-white rounded-2xl shadow-xl border border-sand-200 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-none lg:grid-flow-col lg:auto-cols-fr">
              {keyFacts.map(({ icon: Icon, label, value, note }) => (
                <div key={label} className="p-4 lg:p-5 border-sand-200 lg:border-e lg:last:border-e-0">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                    <Icon size={13} className="text-teal-600 flex-shrink-0" /> {label}
                  </dt>
                  <dd className="font-display font-bold text-ink-900 text-[15px] mt-1.5 leading-snug">{value}</dd>
                  {note && <dd className="text-[11px] text-ink-500 mt-0.5">{note}</dd>}
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ── TABBED CONTENT ── */}
        {/* The tab bar sits right under the key facts so the in-page
            navigation is reachable straight away. Its first stop,
            "Overview", is the CMS long description beside a column (kept in
            view while reading) with "What's included" and "Pricing &
            policies". */}
        <div className="h-10 lg:h-12" aria-hidden="true" />
        <CertTabs
          overview={
            (cert.long_description || skills.length > 0 || includedItems.length > 0) ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 lg:gap-12">
              <div className="lg:col-span-2 min-w-0">
                {/* The short description is already in the hero, so only the
                    long one is shown here. */}
                {(cert.long_description || skills.length > 0) && <span className="badge-teal">{t("aboutThisCertification")}</span>}
                {cert.long_description && (
                  <div className="mt-5">
                    <ReadMore more={t("readMore")} less={t("showLess")}>
                      <FormattedDescription text={cert.long_description} className="text-lg text-ink-900 leading-relaxed" />
                    </ReadMore>
                  </div>
                )}
                {skills.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-6">
                    {skills.map((s) => (
                      <span key={s} className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-100 px-3 py-1 rounded-full">
                        <Tag size={10} /> {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <aside className="space-y-6 lg:sticky lg:self-start" style={{ top: "calc(var(--header-height, 88px) + 136px)" }}>
                <div className="rounded-2xl border border-sand-200 bg-sand-50 p-6">
                  <h2 className="text-lg font-display font-bold text-ink-900 mb-4">{t("whatsIncluded")}</h2>
                  <ul className="space-y-3">
                    {includedItems.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-sm text-ink-900 leading-relaxed">
                        <CheckCircle2 size={16} className="text-teal-600 flex-shrink-0 mt-0.5" /> {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border border-sand-200 bg-white p-6 shadow-card">
                  <h2 className="text-lg font-display font-bold text-ink-900 mb-4">{t("pricingAndPolicies")}</h2>
                  <dl className="divide-y divide-sand-200 text-sm">
                    {policies.map(({ label, value }) => (
                      <div key={label} className="flex items-start justify-between gap-4 py-2.5 first:pt-0">
                        <dt className="text-ink-500 flex-shrink-0">{label}</dt>
                        <dd className="font-semibold text-ink-900 text-end">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex flex-wrap gap-x-4 gap-y-2 mt-5 pt-4 border-t border-sand-200 text-xs text-ink-500">
                    {[t("globallyVerifiable"), t("linkedinIntegration"), t("openBadgeStandard"), t("qrCodeVerification")].map((f) => (
                      <span key={f} className="inline-flex items-center gap-1.5"><Shield size={12} className="text-teal-600" /> {f}</span>
                    ))}
                  </div>
                  <Link href="/verify" className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800 mt-4">
                    {t("verifyACredential")} <ArrowRight size={14} className="rtl:-scale-x-100" />
                  </Link>
                </div>
              </aside>
            </div>
            ) : undefined
          }
          acronym={cert.acronym}
          applyUrl={applyUrl}
          learningOutcomes={learningOutcomes}
          targetAudience={targetAudience}
          curriculum={curriculum}
          faqs={faqs}
          totalCourses={courseCount}
          totalModules={moduleCount}
          totalHours={Number(cert.total_hours)}
          pageTabs={meta?.page_tabs}
          minYearsExperience={cert.min_years_experience}
          minTrainingHours={cert.min_training_hours}
          industryFocus={cert.industry_focus}
          requiredEducation={cert.required_education}
          requiredDocuments={cert.required_documents}
        />

        {/* ── TESTIMONIALS ── */}
        {testimonials.length > 0 && (
          <section className="section-padding bg-sand-50 border-t border-sand-200">
            <div className="container-lg">
              <h2 className="text-2xl font-display font-bold text-ink-900 mb-2 text-center">{t("whatCertifiedProfessionalsSay")}</h2>
              <p className="text-slate-500 text-sm text-center mb-10">{t("realFeedbackFrom", { acronym: cert.acronym })}</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {testimonials.map((t, i) => (
                  <div key={i} className="bg-white rounded-2xl p-6 border border-sand-200 shadow-card flex flex-col">
                    <Quote size={20} className="text-sand-300 mb-4 flex-shrink-0" />
                    <p className="text-ink-900 text-sm leading-relaxed flex-1 mb-5">"{t.quote}"</p>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-ink-800 text-white flex items-center justify-center text-sm font-bold flex-shrink-0">
                        {t.avatar_initials || t.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-semibold text-ink-900 text-sm">{t.name}</div>
                        <div className="text-xs text-slate-500">{t.role}{t.company ? ` · ${t.company}` : ""}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ── INSTRUCTORS ── */}
        {instructors.length > 0 && (
          <section className="section-padding bg-white border-t border-sand-200">
            <div className="container-lg">
              <h2 className="text-2xl font-display font-bold text-ink-900 mb-8">{t("yourInstructors")}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {instructors.map((ins: any, i: number) => {
                  const p = ins.user?.profile;
                  const name = `${p?.first_name ?? ""} ${p?.last_name ?? ""}`.trim();
                  if (!name) return null;
                  return (
                    <InstructorCard
                      key={i}
                      name={name}
                      avatarUrl={p?.avatar_url}
                      bio={p?.bio}
                      isLead={ins.is_lead}
                      jobTitle={p?.job_title}
                      company={p?.company}
                      yearsExperience={p?.years_experience}
                      educationEntries={p?.education_entries}
                      experienceEntries={p?.experience_entries}
                    />
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* ── CERTIFICATE PREVIEW ── */}
        {certPreviewUrl && (
          <section className="section-padding bg-ink-900">
            <div className="container-lg text-center">
              <h2 className="text-2xl font-display font-bold text-white mb-2">{t("yourCertificate")}</h2>
              <p className="text-white/60 text-sm mb-8">{t("issuedUponPassing", { acronym: cert.acronym })}</p>
              <div className="relative max-w-2xl mx-auto aspect-[1.414] rounded-2xl shadow-2xl border border-white/10 overflow-hidden">
                <Image src={certPreviewUrl} alt={`${cert.acronym} certificate preview`} fill sizes="(max-width: 768px) 100vw, 672px" className="object-contain" />
              </div>
              <div className="flex items-center justify-center gap-6 mt-8 text-sm text-white/60">
                {[t("globallyVerifiable"), t("linkedinIntegration"), t("openBadgeStandard"), t("qrCodeVerification")].map((f) => (
                  <div key={f} className="flex items-center gap-2">
                    <Shield size={13} className="text-teal-400" /> {f}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ── RELATED CERTIFICATIONS ── */}
        {relatedCerts.length > 0 && (
          <section className="section-padding bg-white border-t border-sand-200">
            <div className="container-lg">
              <h2 className="text-2xl font-display font-bold text-ink-900 mb-2">{t("whatsNext")}</h2>
              <p className="text-slate-500 text-sm mb-8">{t("continueYourJourney", { acronym: cert.acronym })}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {relatedCerts.map((r) => (
                  <div key={r.slug} className="bg-white rounded-2xl border border-sand-200 shadow-card hover:shadow-card-hover transition-all p-5 flex flex-col">
                    <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">{r.acronym}</div>
                    <h3 className="font-display font-bold text-ink-900 text-base mb-2 leading-snug">{r.title}</h3>
                    <p className="text-xs text-slate-500 leading-relaxed flex-1 mb-4">{r.description}</p>
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-display font-black text-ink-900">
                        {r.resolved_price?.symbol ?? "$"}{(r.resolved_price?.price ?? Number(r.price)).toLocaleString()}
                      </span>
                      <Link href={`/certifications/${r.slug}`} className="btn-dark !py-2 !px-4 !text-xs">
                        {t("learnMore")} <ArrowRight size={12} className="rtl:-scale-x-100" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ── BOTTOM CTA ── */}
        <section className="section-padding bg-ink-900">
          <div className="container-lg text-center">
            <div className="max-w-2xl mx-auto">
              <h2 className="text-3xl font-display font-black text-white mb-3">
                {isComingSoon ? t("acronymComingSoon", { acronym: cert.acronym }) : t("readyToEarn", { acronym: cert.acronym })}
              </h2>
              {(isComingSoon || socialProof) && (
                <p className="text-white/70 text-base mb-8">
                  {isComingSoon ? t("inDevelopmentStayTuned") : socialProof}
                </p>
              )}
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                {isComingSoon ? (
                  <span className="btn-primary !py-4 !px-8 !text-base justify-center opacity-60 cursor-default">
                    <Clock size={16} aria-hidden="true" /> {t("enrollmentOpeningSoon")}
                  </span>
                ) : (
                  <CertCTAButton
                    certId={cert.id}
                    certSlug={cert.slug}
                    title={cert.title}
                    price={certPrice}
                    className="btn-primary !py-4 !px-8 !text-base justify-center"
                  />
                )}
                <Link href="/certifications" className="btn-outline-white !py-4 !px-8 !text-base justify-center">
                  {t("viewAllCertifications")}
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
