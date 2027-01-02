"use client";

import { useRef, useEffect, useState } from "react";
import Link from "@/components/LocaleLink";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, ChevronLeft, ChevronRight, Compass } from "lucide-react";
import { cn } from "@/lib/utils";
import { CourseCard } from "@/app/[locale]/courses/CoursesGrid";
import { currencyFromCookie, type CourseListItem } from "@/app/[locale]/courses/course-catalog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

export default function CoursesSection({ cmsContent = {} }: { cmsContent?: Record<string, any> }) {
  const t = useTranslations("CoursesSection");
  const locale = useLocale();
  const scrollRef = useRef<HTMLUListElement>(null);
  const [apicourses, setApiCourses] = useState<CourseListItem[] | null>(null);

  useEffect(() => {
    const currency = currencyFromCookie();
    fetch(`${API_BASE}/prep-courses/featured?lang=${locale}${currency ? `&currency=${encodeURIComponent(currency)}` : ""}`)
      .then((r) => r.json())
      .then((r) => {
        setApiCourses(Array.isArray(r.data) ? r.data : Array.isArray(r) ? r : []);
      })
      .catch(() => { setApiCourses([]); });
  }, [locale]);

  const badge = cmsContent.badge ?? t("defaultBadge");
  const title = cmsContent.title ?? t("defaultTitle");
  const titleHighlight = cmsContent.title_highlight ?? t("defaultTitleHighlight");
  const description = cmsContent.description ?? t("defaultDescription");
  const ctaCardTitle = cmsContent.cta_card_title ?? t("defaultCtaCardTitle");
  const ctaCardDesc = cmsContent.cta_card_desc ?? t("defaultCtaCardDesc");
  const ctaCardLabel = cmsContent.cta_card_label ?? t("defaultCtaCardLabel");
  const ctaCardHref = cmsContent.cta_card_href ?? "/courses";

  // Only use API data — never fall back to hardcoded defaults
  const courses: CourseListItem[] = apicourses ?? [];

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

        <ul ref={scrollRef} className="flex gap-6 overflow-x-auto pb-4 snap-x snap-mandatory scroll-smooth" style={{ scrollbarWidth: "none" }}>
          {courses.map((course, i) => (
            <CourseCard key={course.slug || i} course={course} view="grid" className="w-[85vw] max-w-[360px] flex-shrink-0 snap-start" />
          ))}

          {/* CTA card */}
          <li className="flex-shrink-0 w-[85vw] max-w-[360px] snap-start">
            <div className="h-full min-h-[320px] rounded-xl bg-white border border-sand-300 flex flex-col items-center justify-center p-7 text-center">
              <div className="w-20 h-20 rounded-2xl bg-sand-100 flex items-center justify-center mb-5">
                <Compass size={34} className="text-ink-900" strokeWidth={1.5} />
              </div>
              <p className="font-display font-black text-ink-900 text-lg mb-2.5">{ctaCardTitle}</p>
              <p className="text-sm text-ink-900/70 mb-7">{ctaCardDesc}</p>
              <Link href={ctaCardHref} className="btn-primary !py-3 !px-6 !text-sm">
                {ctaCardLabel}
              </Link>
            </div>
          </li>
        </ul>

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
