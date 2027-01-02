"use client";

import { useRef, useEffect, useState } from "react";
import Link from "@/components/LocaleLink";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, ChevronLeft, ChevronRight, Clock, Compass } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney, needsCurrencyCode } from "@/app/[locale]/courses/course-catalog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CourseCard = {
  title: string;
  slug: string;
  level: string;
  description: string;
  price: string;
  compare_at_price: string | null;
  resolved_price?: { currency_code: string; symbol: string; price: number; compare_at_price: number | null; is_converted: boolean };
  duration_hours: number;
  module_count: number;
  featured: string;
};

// Signature: a faint oversized module-count numeral behind the copy, plus a
// segmented "syllabus rail" — a distinct, quieter counterpart to the
// certification cards' colored credential-badge treatment.
function CourseCardItem({ course }: { course: CourseCard }) {
  const t = useTranslations("CoursesSection");
  const tCourses = useTranslations("Courses");
  const modules = Math.max(0, Math.round(course.module_count || 0));
  const railSegments = Math.min(Math.max(modules, 1), 8);
  const resolved = course.resolved_price;
  const coursePrice = resolved ? resolved.price : Number(course.price);
  const compareAtPrice = resolved ? resolved.compare_at_price : (course.compare_at_price != null ? Number(course.compare_at_price) : null);
  const isLaunchPricing = compareAtPrice != null && compareAtPrice > coursePrice;
  const currencySymbol = resolved?.symbol ?? "$";
  const currencyCode = resolved?.currency_code ?? "USD";

  return (
    <div className="relative flex-shrink-0 w-[85vw] max-w-[330px] h-full min-h-[400px] rounded-2xl overflow-hidden flex flex-col bg-white border border-sand-300 shadow-card hover:shadow-card-hover hover:-translate-y-1 transition-all duration-300">
      {modules > 0 && (
        <div
          className="absolute -top-6 -right-3 font-display font-black leading-none text-sand-100 select-none pointer-events-none"
          style={{ fontSize: "160px" }}
          aria-hidden="true"
        >
          {String(modules).padStart(2, "0")}
        </div>
      )}

      <div className="relative p-6 flex flex-col flex-1">
        <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-sand-300 bg-sand-50 text-ink-900">
              {t("courseBadge")}
            </span>
            <span className="inline-flex items-center gap-2 text-[11px] font-mono font-semibold text-teal-700 uppercase tracking-[0.15em] pl-3 border-l-2 border-teal-500">
              {course.level}
            </span>
          </div>
          {course.featured === "true" && (
            <span className="text-[10px] font-mono font-semibold text-sand-600 uppercase tracking-widest">{t("featured")}</span>
          )}
        </div>

        <h3 title={course.title} className="font-display font-black text-[21px] leading-snug mb-3 text-ink-900 line-clamp-3">{course.title}</h3>
        <p className="text-sm leading-relaxed flex-1 mb-4 text-ink-900/70 line-clamp-3">{course.description}</p>

        {/* Syllabus rail — one segment per module */}
        {modules > 0 && (
          <div className="flex items-center gap-1 mb-3">
            {Array.from({ length: railSegments }).map((_, i) => (
              <div key={i} className="h-1.5 flex-1 rounded-full bg-teal-500/70" />
            ))}
          </div>
        )}
        <div className="flex items-center gap-3 text-xs text-sand-600 mb-5">
          {modules > 0 && <span>{t("moduleCount", { count: modules })}</span>}
          {course.duration_hours > 0 && (
            <span className="flex items-center gap-1"><Clock size={11} /> {course.duration_hours}h</span>
          )}
        </div>

        <div className="pt-4 border-t border-sand-200">
          {isLaunchPricing && (
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-teal-700 text-white border-0">
                {t("launchPricing")}
              </span>
              <span className="text-[11px] text-sand-600">{t("limitedTime")}</span>
            </div>
          )}
          {/* The price keeps to one line, with any earlier price above it, so a
              long amount never pushes into the link. */}
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0 whitespace-nowrap">
              {isLaunchPricing && (
                <p className="mb-1 text-xs leading-none text-sand-600">
                  <span className="sr-only">{tCourses("regularPrice")} </span>
                  <bdi className="line-through">{formatMoney(compareAtPrice!, currencySymbol)}</bdi>
                </p>
              )}
              <p className="text-lg font-bold leading-6 text-ink-900">
                {coursePrice === 0 ? t("free") : <bdi>{formatMoney(coursePrice, currencySymbol)}</bdi>}
                {coursePrice > 0 && needsCurrencyCode(currencySymbol) && (
                  <span className="ms-1.5 text-xs font-semibold text-sand-600">{currencyCode}</span>
                )}
              </p>
            </div>
            <Link
              href={`/courses/${course.slug}`}
              className="inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-bold leading-6 text-ink-900 transition-colors hover:text-teal-700"
            >
              {t("viewCourse")} <ArrowRight size={14} className="rtl:-scale-x-100" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

// Certification level → CoursesSection.levelXxx translation key. c.level from
// the API is a raw enum ("beginner"/"intermediate"/"advanced"); it used to be
// capitalized client-side (English-only) instead of translated.
const LEVEL_LABEL_KEYS: Record<string, string> = {
  beginner: "levelBeginner", intermediate: "levelIntermediate", advanced: "levelAdvanced",
};

export default function CoursesSection({ cmsContent = {} }: { cmsContent?: Record<string, any> }) {
  const t = useTranslations("CoursesSection");
  const locale = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [apicourses, setApiCourses] = useState<CourseCard[] | null>(null);

  useEffect(() => {
    // The cookie is the source of truth read server-side by every other
    // priced page (see lib/currency.ts) — mirrored here the same way
    // TopBar reads it back, since this section fetches its own data
    // client-side rather than receiving it from a server component.
    const cookieMatch = document.cookie.match(/(?:^|; )paii_currency=([^;]+)/);
    const currency = cookieMatch ? decodeURIComponent(cookieMatch[1]) : undefined;
    fetch(`${API_BASE}/prep-courses/featured?lang=${locale}${currency ? `&currency=${currency}` : ""}`)
      .then((r) => r.json())
      .then((r) => {
        const items: any[] = Array.isArray(r.data) ? r.data : Array.isArray(r) ? r : [];
        setApiCourses(items.map((c: any) => ({
          title: c.title,
          slug: c.slug,
          level: c.level && LEVEL_LABEL_KEYS[c.level] ? t(LEVEL_LABEL_KEYS[c.level]) : t("allLevels"),
          description: c.subtitle || c.description || "",
          price: c.price != null ? String(Math.round(Number(c.price))) : "0",
          compare_at_price: c.compare_at_price != null ? String(Math.round(Number(c.compare_at_price))) : null,
          resolved_price: c.resolved_price,
          duration_hours: Number(c.duration_hours) || 0,
          module_count: Number(c.module_count) || 0,
          featured: "true",
        })));
      })
      .catch(() => { setApiCourses([]); });
  }, [locale, t]);

  const badge = cmsContent.badge ?? t("defaultBadge");
  const title = cmsContent.title ?? t("defaultTitle");
  const titleHighlight = cmsContent.title_highlight ?? t("defaultTitleHighlight");
  const description = cmsContent.description ?? t("defaultDescription");
  const ctaCardTitle = cmsContent.cta_card_title ?? t("defaultCtaCardTitle");
  const ctaCardDesc = cmsContent.cta_card_desc ?? t("defaultCtaCardDesc");
  const ctaCardLabel = cmsContent.cta_card_label ?? t("defaultCtaCardLabel");
  const ctaCardHref = cmsContent.cta_card_href ?? "/courses";

  // Only use API data — never fall back to hardcoded defaults
  const courses: CourseCard[] = apicourses ?? (cmsContent.courses as CourseCard[] | undefined) ?? [];

  // Hide section entirely while loading or when no courses exist
  if (apicourses === null) return null;
  if (courses.length === 0) return null;

  function scroll(dir: "left" | "right") {
    scrollRef.current?.scrollBy({ left: dir === "left" ? -350 : 350, behavior: "smooth" });
  }

  return (
    <section className="section-padding bg-sand-50">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div className="max-w-xl">
            <span className="badge-teal mb-4">{badge}</span>
            <h2 className="section-title">
              {title}
              <br />
              <span className="text-gradient-light">{titleHighlight}</span>
            </h2>
          </div>
          <div className="max-w-sm">
            <p className="text-ink-900/70 leading-relaxed mb-5">{description}</p>
            <Link href="/courses" className="inline-flex items-center gap-1.5 text-ink-900 font-bold text-sm hover:text-teal-600 transition-colors border-b border-sand-300 pb-0.5">
              {t("viewAllCourses")} <ArrowRight size={13} className="rtl:-scale-x-100" />
            </Link>
          </div>
        </div>

        <div ref={scrollRef} className="flex gap-5 overflow-x-auto pb-4 snap-x snap-mandatory scroll-smooth" style={{ scrollbarWidth: "none" }}>
          {courses.map((course, i) => (
            <div key={course.slug || i} className="snap-start">
              <CourseCardItem course={course} />
            </div>
          ))}

          {/* CTA card */}
          <div className="flex-shrink-0 w-[85vw] max-w-[330px] snap-start">
            <div className="h-full min-h-[400px] rounded-2xl bg-white border border-sand-300 flex flex-col items-center justify-center p-7 text-center">
              <div className="w-20 h-20 rounded-2xl bg-sand-100 flex items-center justify-center mb-5">
                <Compass size={34} className="text-ink-900" strokeWidth={1.5} />
              </div>
              <p className="font-display font-black text-ink-900 text-lg mb-2.5">{ctaCardTitle}</p>
              <p className="text-sm text-ink-900/70 mb-7">{ctaCardDesc}</p>
              <Link href={ctaCardHref} className="btn-primary !py-3 !px-6 !text-sm">
                {ctaCardLabel}
              </Link>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between mt-6">
          <div className="flex items-center gap-1.5">
            {courses.map((_, i) => (
              <div key={i} className={cn("h-1.5 rounded-full transition-all", i === 0 ? "w-5 bg-ink-700" : "w-1.5 bg-sand-300")} />
            ))}
          </div>
          {/* Physical left/right scroll buttons (scrollBy ±x): pinned to LTR so
              the left arrow stays on the left in Arabic too. */}
          <div className="flex items-center gap-2" dir="ltr">
            <button onClick={() => scroll("left")} aria-label={t("scrollLeft")} className="w-10 h-10 rounded-full border border-sand-300 flex items-center justify-center text-ink-900 hover:border-ink-300 transition-colors">
              <ChevronLeft size={18} />
            </button>
            <button onClick={() => scroll("right")} aria-label={t("scrollRight")} className="w-10 h-10 rounded-full border border-sand-300 flex items-center justify-center text-ink-900 hover:border-ink-300 transition-colors">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
