import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "@/components/LocaleLink";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import type { PageHeroProps } from "@/components/sections/PageHero";
import { getCurrencyCookie } from "@/lib/currency";
import CertPathPanel from "./CertPathPanel";
import CourseCover from "./CourseCover";
import CoursesGrid from "./CoursesGrid";
import { crediblePdus, formatMoney, formatNumber, needsCurrencyCode, num, type CertPath, type CourseListItem } from "./course-catalog";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { hero_enabled: boolean; title?: string; meta_description?: string };

// The hero text this page was set up with in the CMS. While the CMS still
// holds it, the page shows its own newer copy; once an admin writes something
// else there, their words win.
const ORIGINAL_CMS_HEADLINES = [
  "Learn at Your Own Pace. Pass with Confidence.",
  "Apprenez à votre rythme. Réussissez en toute confiance.",
  "تعلم في وقتك. اجتاز بثقة.",
];

async function getJson(path: string): Promise<any> {
  try {
    const res = await fetch(`${API}${path}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data ?? json ?? null;
  } catch {
    return null;
  }
}

const getCmsPage = (locale: string): Promise<CmsPage | null> => getJson(`/pages/public/courses?lang=${locale}`);

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return {
    title: cms?.title || "Prep Courses | Professional Artificial Intelligence Institute",
    description: cms?.meta_description || "Self-paced online courses to build practical AI skills and prepare for certification exams.",
  };
}

// Every open certification that has courses linked to it, flagship first.
async function getCertPaths(locale: string, currency: string | undefined, courses: CourseListItem[]): Promise<CertPath[]> {
  const raw = await getJson(`/courses?lang=${locale}${currency ? `&currency=${encodeURIComponent(currency)}` : ""}`);
  const certs: any[] = Array.isArray(raw) ? raw.filter((c) => c?.status === "active" && c.slug && c.acronym) : [];
  const linked = await Promise.all(certs.map((c) => getJson(`/prep-courses/recommended-by-cert/${encodeURIComponent(c.id)}`)));
  // The linked-courses endpoint is English only, so titles come from the
  // translated catalogue. Courses missing from it aren't public: leave them out.
  const bySlug = new Map(courses.map((c) => [c.slug, c]));

  return certs
    .map((c, i): CertPath => {
      const links: any[] = (Array.isArray(linked[i]) ? linked[i] : []).filter((l: any) => bySlug.has(l?.slug));
      const required = links.filter((l) => l.is_required);
      const amount = num(c.resolved_price?.price ?? c.price);
      const symbol = c.resolved_price?.symbol ?? "$";
      const money = formatMoney(amount, symbol);
      return {
        acronym: c.acronym,
        slug: c.slug,
        title: c.title,
        level: c.level ?? "",
        flagship: !!c.is_flagship,
        required: required.map((l) => {
          const course = bySlug.get(l.slug)!;
          const hours = num(course.duration_hours);
          return { slug: course.slug, title: course.title, hours, pdus: crediblePdus(hours, num(course.pdu_value)) };
        }),
        recommendedSlugs: links.filter((l) => !l.is_required).map((l) => l.slug),
        coursesIncluded: required.length > 0 && required.every((l) => l.is_free),
        examQuestions: num(c.exam_questions_count),
        passingScore: num(c.passing_score),
        price: amount > 0 ? (needsCurrencyCode(symbol) ? `${money} ${c.resolved_price?.currency_code ?? "USD"}` : money) : null,
      };
    })
    .filter((p) => p.required.length + p.recommendedSlugs.length > 0)
    .sort((a, b) => Number(b.flagship) - Number(a.flagship));
}

export default async function CoursesListPage() {
  const locale = await getLocale();
  const t = await getTranslations("Courses");
  const tc = await getTranslations("Common");
  const currency = await getCurrencyCookie();
  const [cms, list] = await Promise.all([
    getCmsPage(locale),
    getJson(`/prep-courses?lang=${locale}${currency ? `&currency=${encodeURIComponent(currency)}` : ""}`),
  ]);
  const courses: CourseListItem[] = Array.isArray(list) ? list : [];
  const paths = courses.length > 0 ? await getCertPaths(locale, currency, courses) : [];
  const path = paths.find((p) => p.required.length > 1);

  const cmsHeadline = cms?.hero_enabled ? cms.hero_headline?.trim() : "";
  const custom = cmsHeadline && !ORIGINAL_CMS_HEADLINES.includes(cmsHeadline) ? cms : null;

  const totalHours = Math.floor(courses.reduce((s, c) => s + num(c.duration_hours), 0));
  const pathPdus = path?.required.every((c) => c.pdus > 0) ? path.required.reduce((s, c) => s + c.pdus, 0) : 0;
  const facts = [
    courses.length > 0 && { value: formatNumber(courses.length, locale), label: t("factCourses") },
    totalHours > 0 && { value: `\u200e${formatNumber(totalHours, locale)}+\u200e`, label: t("factHours") },
    path && pathPdus > 0 && { value: formatNumber(pathPdus, locale), label: t("factPdus", { acronym: path.acronym }) },
    { value: t("factAccessValue"), label: t("factAccess") },
  ].filter((f): f is { value: string; label: string } => !!f);

  // One cover per motif, for the picture beside the headline.
  const heroCovers = ["foundations-of-ai", "python", "data-visualization", "governance"];
  const steps = [1, 2, 3] as const;
  const questions = [1, 2, 3, 4, 5] as const;

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        <section className="relative overflow-hidden bg-ink-900" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
          <div className="container-lg">
            <Breadcrumbs items={[{ label: tc("home"), href: "/" }, { label: t("breadcrumb") }]} />
            <div className="grid items-center gap-14 pb-16 pt-6 lg:grid-cols-12 lg:pb-20">
              <div className="lg:col-span-7">
                {custom?.hero_badge?.trim() && <p className="mb-4 text-sm font-semibold text-teal-300">{custom.hero_badge}</p>}
                <h1 className="font-display text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl lg:text-6xl">
                  {custom ? custom.hero_headline : <>{t("heroHeading")} <span className="text-teal-300">{t("heroHeadingHighlight")}</span></>}
                </h1>
                <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/80">{custom ? custom.hero_subheadline : t("heroBody")}</p>
                <div className="mt-9 flex flex-wrap gap-3">
                  {custom?.hero_cta_label?.trim() && custom.hero_cta_href?.trim() ? (
                    <Link href={custom.hero_cta_href} className="btn-primary">{custom.hero_cta_label}</Link>
                  ) : path && (
                    <a href="#path" className="btn-primary">{t("seePath", { acronym: path.acronym })}</a>
                  )}
                  {courses.length > 0 && <a href="#catalog" className="btn-outline-white">{t("browseAll")}</a>}
                </div>
              </div>
              <div aria-hidden="true" className="hidden grid-cols-2 gap-4 lg:col-span-5 lg:grid">
                {heroCovers.map((slug, i) => (
                  <CourseCover key={slug} slug={slug} className={`aspect-[4/3] w-full rounded-xl ring-1 ring-white/10 ${i % 2 ? "translate-y-8" : ""}`} />
                ))}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-7 border-t border-white/15 py-9 lg:grid-cols-4">
              {facts.map((f) => (
                <div key={f.label} className="flex flex-col-reverse justify-end">
                  <dt className="mt-1 text-sm text-white/70">{f.label}</dt>
                  <dd className="font-display text-2xl font-bold text-white sm:text-3xl"><bdi>{f.value}</bdi></dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {path && <CertPathPanel path={path} />}

        <section id="catalog" className="section-padding scroll-mt-24 bg-sand-100" aria-labelledby="catalog-title">
          <div className="container-lg">
            <h2 id="catalog-title" className="section-title mb-4">{t("catalogHeading")}</h2>
            <p className="section-subtitle mb-10 max-w-2xl">{t("catalogBody")}</p>
            {courses.length === 0 ? (
              <p className="rounded-xl border border-sand-300 bg-white px-6 py-16 text-center text-ink-700">{t("noCoursesAvailable")}</p>
            ) : (
              <CoursesGrid courses={courses} paths={paths} />
            )}
          </div>
        </section>

        <section className="section-padding bg-white" aria-labelledby="how-title">
          <div className="container-lg">
            <h2 id="how-title" className="section-title mb-12">{t("howHeading")}</h2>
            <ol className="grid gap-10 md:grid-cols-3 md:gap-12">
              {steps.map((i) => (
                <li key={i} className="border-t-2 border-teal-700 pt-6">
                  <h3 className="mb-3 font-display text-xl font-bold text-ink-900">{t(`how${i}Title`)}</h3>
                  <p className="leading-relaxed text-ink-600">{t(`how${i}Body`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section-padding bg-sand-100" aria-labelledby="faq-title">
          <div className="container-lg grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 id="faq-title" className="section-title mb-5">{t("faqHeading")}</h2>
              <Link href="/faq" className="font-semibold text-teal-700 underline-offset-4">{t("faqAll")}</Link>
            </div>
            <div className="border-t border-sand-400 lg:col-span-8">
              {questions.map((i) => (
                <details key={i} className="group border-b border-sand-400">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 font-semibold text-ink-900 hover:text-teal-700 [&::-webkit-details-marker]:hidden">
                    {t(`faq${i}Q`)}
                    <ChevronDown size={18} aria-hidden="true" className="flex-shrink-0 text-sand-600 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <p className="max-w-2xl pb-6 leading-relaxed text-ink-600">{t(`faq${i}A`)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-ink-900 py-20 lg:py-24" aria-labelledby="cta-title">
          <div className="container-lg flex flex-col gap-9 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h2 id="cta-title" className="font-display text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">{t("ctaHeading")}</h2>
              <p className="mt-4 text-lg leading-relaxed text-white/80">{t("ctaBody")}</p>
            </div>
            <div className="flex flex-shrink-0 flex-wrap gap-3">
              {path && (
                <Link href={`/certifications/${path.slug}`} className="btn-primary">
                  {t("viewCertification", { acronym: path.acronym })}
                  <ArrowRight size={16} aria-hidden="true" className="rtl:-scale-x-100" />
                </Link>
              )}
              <Link href="/certifications" className="btn-outline-white">{t("compareCertifications")}</Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
