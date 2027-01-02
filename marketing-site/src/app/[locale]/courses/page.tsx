import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { getLocale, getTranslations } from "next-intl/server";
import { ChevronDown } from "lucide-react";
import Link from "@/components/LocaleLink";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import { getCurrencyCookie } from "@/lib/currency";
import CoursesGrid from "./CoursesGrid";
import type { CertCourses, CourseListItem } from "./course-catalog";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { hero_enabled: boolean; title?: string; meta_description?: string };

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
  return pageMetadata({
    title: cms?.title || "Prep Courses | Professional Artificial Intelligence Institute",
    description: cms?.meta_description || "Self-paced online courses to build practical AI skills and prepare for certification exams.",
    path: "/courses",
    locale,
  });
}

// Which courses belong to each open certification, for the certification tabs
// and the label on each card. A certification with no linked courses is left
// out; it gets its tab as soon as an admin links one.
async function getCertCourses(locale: string): Promise<CertCourses[]> {
  const raw = await getJson(`/courses?lang=${locale}`);
  const certs: any[] = Array.isArray(raw) ? raw.filter((c) => c?.status === "active" && c.acronym) : [];
  const linked = await Promise.all(certs.map((c) => getJson(`/prep-courses/recommended-by-cert/${encodeURIComponent(c.id)}`)));
  return certs
    .map((c, i) => {
      const links: any[] = Array.isArray(linked[i]) ? linked[i].filter((l: any) => l?.slug) : [];
      return {
        acronym: c.acronym as string,
        required: links.filter((l) => l.is_required).map((l) => l.slug as string),
        recommended: links.filter((l) => !l.is_required).map((l) => l.slug as string),
      };
    })
    .filter((c) => c.required.length + c.recommended.length > 0);
}

export default async function CoursesListPage() {
  const locale = await getLocale();
  const t = await getTranslations("Courses");
  const tc = await getTranslations("Common");
  const currency = await getCurrencyCookie();
  const [cms, list, certs] = await Promise.all([
    getCmsPage(locale),
    getJson(`/prep-courses?lang=${locale}${currency ? `&currency=${encodeURIComponent(currency)}` : ""}`),
    getCertCourses(locale),
  ]);
  const courses: CourseListItem[] = Array.isArray(list) ? list : [];
  const steps = [1, 2, 3] as const;
  const questions = [1, 2, 3, 4, 5] as const;

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        {/* Hero: CMS-controlled if enabled, otherwise the built-in copy */}
        {cms?.hero_enabled ? (
          <PageHero {...cms} />
        ) : (
          <section className="relative overflow-hidden bg-hero-dark pb-20" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
            <div className="container-lg">
              <Breadcrumbs items={[{ label: tc("home"), href: "/" }, { label: t("breadcrumb") }]} />
              <span className="badge-dark mb-5">{t("prepCoursesBadge")}</span>
              <h1 className="mb-5 font-display text-4xl font-black leading-tight text-white sm:text-5xl">
                {t("heroHeading")}
                <br />
                <span className="text-gradient">{t("heroHeadingHighlight")}</span>
              </h1>
              <p className="max-w-2xl text-lg text-white/80">{t("heroBody")}</p>
            </div>
          </section>
        )}

        <section className="bg-sand-100 py-12 lg:py-16" aria-labelledby="catalog-title">
          <div className="container-lg">
            <h2 id="catalog-title" className="sr-only">{t("allCourses")}</h2>
            {courses.length === 0 ? (
              <p className="rounded-xl border border-sand-300 bg-white px-6 py-16 text-center text-ink-700">{t("noCoursesAvailable")}</p>
            ) : (
              <CoursesGrid courses={courses} certs={certs} />
            )}
          </div>
        </section>

        <section className="bg-white py-16 lg:py-20" aria-labelledby="how-title">
          <div className="container-lg">
            <h2 id="how-title" className="mb-10 font-display text-3xl font-bold text-ink-900">{t("howHeading")}</h2>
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

        <section className="bg-sand-100 py-16 lg:py-20" aria-labelledby="faq-title">
          <div className="container-lg grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 id="faq-title" className="mb-4 font-display text-3xl font-bold text-ink-900">{t("faqHeading")}</h2>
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
      </main>
      <Footer />
    </>
  );
}
