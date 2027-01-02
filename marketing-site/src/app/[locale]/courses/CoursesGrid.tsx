"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, LayoutGrid, List, Search, X } from "lucide-react";
import Link from "@/components/LocaleLink";
import CourseCover from "./CourseCover";
import {
  TOPICS, coursePrice, crediblePdus, formatMoney, formatNumber, needsCurrencyCode, num, topicOf,
  type CertCourses, type CourseListItem, type Topic,
} from "./course-catalog";

const LEVEL_LABEL_KEYS: Record<string, string> = {
  beginner: "levelBeginner", intermediate: "levelIntermediate", advanced: "levelAdvanced",
};
const TOPIC_LABEL_KEYS: Record<Topic, string> = {
  foundations: "topicFoundations", building: "topicBuilding", data: "topicData", governance: "topicGovernance",
};
const SORTS = ["recommended", "shortest", "price", "title"] as const;
type Sort = (typeof SORTS)[number];
const SORT_LABEL_KEYS: Record<Sort, string> = {
  recommended: "sortRecommended", shortest: "sortShortest", price: "sortPrice", title: "sortTitle",
};

type Role = { acronym: string; required: boolean };

type View = "grid" | "list";
const VIEW_KEY = "paii_courses_view";
const VIEWS = [
  { id: "grid", labelKey: "viewGrid", Icon: LayoutGrid },
  { id: "list", labelKey: "viewList", Icon: List },
] as const;

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] text-sm font-semibold px-4 rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
        active ? "border-teal-700 bg-teal-700 text-white" : "border-sand-400 bg-white text-ink-700 hover:border-teal-700 hover:text-teal-700"
      }`}
    >
      {children}
    </button>
  );
}

function Fact({ label, value, missing }: { label: string; value: string | null; missing: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-sand-600">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-ink-900">
        {value ?? <><span aria-hidden="true">–</span><span className="sr-only">{missing}</span></>}
      </dd>
    </div>
  );
}

export function CourseCard({ course, role, view, className = "" }: { course: CourseListItem; role?: Role; view: View; className?: string }) {
  const t = useTranslations("Courses");
  const locale = useLocale();
  const topic = topicOf(course.slug);
  const hours = num(course.duration_hours);
  const pdus = crediblePdus(hours, num(course.pdu_value));
  const price = coursePrice(course);
  const levelKey = course.level ? LEVEL_LABEL_KEYS[course.level] : undefined;
  const list = view === "list";
  const roleLabel = role && t(role.required ? "requiredFor" : "recommendedFor", { acronym: role.acronym });

  return (
    <li
      className={`group relative flex overflow-hidden rounded-xl border border-sand-300 bg-white transition-shadow duration-200 hover:shadow-card-hover focus-within:ring-2 focus-within:ring-teal-700 focus-within:ring-offset-2 ${
        list ? "flex-row" : "flex-col"
      } ${className}`}
    >
      <div className={`relative flex-shrink-0 overflow-hidden ${list ? "hidden w-44 sm:block lg:w-56" : "aspect-[2/1]"}`}>
        {course.thumbnail_url ? (
          <Image src={course.thumbnail_url} alt="" fill sizes={list ? "224px" : "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"} className="object-cover" />
        ) : (
          <CourseCover slug={course.slug} className="absolute inset-0 h-full w-full" />
        )}
        {roleLabel && !list && (
          <span className="absolute bottom-3 start-3 rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-ink-900">{roleLabel}</span>
        )}
      </div>

      <div className={`flex min-w-0 flex-1 flex-col ${list ? "gap-5 p-5 lg:flex-row lg:items-center lg:gap-8 lg:px-7" : "p-6"}`}>
        <div className={list ? "min-w-0 flex-1" : undefined}>
          {(topic || (list && roleLabel)) && (
            <p className={`flex flex-wrap gap-x-3 text-sm ${list ? "mb-1" : "mb-2"}`}>
              {topic && <span className="font-semibold text-teal-700">{t(TOPIC_LABEL_KEYS[topic])}</span>}
              {list && roleLabel && <span className="text-sand-600">{roleLabel}</span>}
            </p>
          )}
          <h3 className={`font-display font-bold leading-snug text-ink-900 ${list ? "text-lg" : "text-xl"}`}>
            {/* The link covers the whole card. */}
            <Link href={`/courses/${course.slug}`} className="!no-underline outline-none transition-colors after:absolute after:inset-0 group-hover:text-teal-700">
              {course.title}
            </Link>
          </h3>
          {course.institution_name && (
            <Link
              href={course.institution_slug ? `/institutions/${course.institution_slug}` : "/institutions"}
              className="relative z-10 mt-1.5 inline-block w-fit text-sm font-semibold text-teal-700"
            >
              {t("byInstitution", { name: course.institution_name })}
            </Link>
          )}
          {course.subtitle && <p className={`line-clamp-2 text-sm leading-relaxed text-ink-600 ${list ? "mt-1" : "mt-2.5"}`}>{course.subtitle}</p>}
        </div>

        <div className={list ? "flex flex-shrink-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between lg:gap-8" : "mt-auto pt-6"}>
          <dl className={`grid grid-cols-[1.5fr_1fr_1fr] gap-3 ${list ? "sm:w-72" : "border-t border-sand-300 pt-4"}`}>
            <Fact label={t("levelLabel")} value={levelKey ? t(levelKey) : course.level || null} missing={t("notListed")} />
            <Fact label={t("hoursLabel")} value={hours > 0 ? formatNumber(hours, locale) : null} missing={t("notListed")} />
            <Fact label={t("pdusLabel")} value={pdus > 0 ? formatNumber(pdus, locale) : null} missing={t("notListed")} />
          </dl>
          <div className={`flex items-center justify-between gap-3 ${list ? "sm:w-44" : "mt-5"}`}>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <bdi className="text-xl font-bold text-ink-900">
                {price.amount === 0 ? t("free") : formatMoney(price.amount, price.symbol)}
              </bdi>
              {price.amount > 0 && needsCurrencyCode(price.symbol) && <span className="text-xs text-sand-600">{price.code}</span>}
              {price.compareAt !== null && (
                <s className="text-sm text-sand-600">
                  <span className="sr-only">{t("regularPrice")} </span>
                  <bdi>{formatMoney(price.compareAt, price.symbol)}</bdi>
                </s>
              )}
            </p>
            <ArrowRight size={18} aria-hidden="true" className="flex-shrink-0 text-teal-700 transition-transform group-hover:translate-x-1 motion-reduce:transform-none rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
          </div>
        </div>
      </div>
    </li>
  );
}

export default function CoursesGrid({ courses, certs: allCerts }: { courses: CourseListItem[]; certs: CertCourses[] }) {
  const t = useTranslations("Courses");
  const locale = useLocale();
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState<Topic | null>(null);
  const [cert, setCert] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("recommended");
  const [view, setView] = useState<View>("grid");

  // Remember the visitor's choice. Read after mount so the first render
  // matches the server's; storage can be blocked, which just means no memory.
  useEffect(() => {
    try { if (localStorage.getItem(VIEW_KEY) === "list") setView("list"); } catch {}
  }, []);
  const chooseView = (v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };

  // Which certification each course serves, and the order "Recommended"
  // uses: required courses in admin order, then recommended ones, then the
  // rest as the API lists them. A course in two certifications keeps its
  // first role, unless one of their tabs is open.
  const { roles, rank } = useMemo(() => {
    const roles = new Map<string, Role>();
    for (const required of [true, false]) {
      for (const c of allCerts) {
        for (const slug of required ? c.required : c.recommended) {
          if (!roles.has(slug)) roles.set(slug, { acronym: c.acronym, required });
        }
      }
    }
    const order = [...roles.keys(), ...courses.map((c) => c.slug).filter((s) => !roles.has(s))];
    return { roles, rank: new Map(order.map((s, i) => [s, i])) };
  }, [courses, allCerts]);

  const topics = TOPICS.filter((x) => courses.some((c) => topicOf(c.slug) === x));
  const inCert = (c: CertCourses, slug: string) => c.required.includes(slug) || c.recommended.includes(slug);
  const certs = allCerts
    .map((c) => ({ ...c, count: courses.filter((x) => inCert(c, x.slug)).length }))
    .filter((c) => c.count > 0);

  const query = search.trim().toLowerCase();
  const activeCert = certs.find((c) => c.acronym === cert);
  const roleOf = (slug: string): Role | undefined =>
    activeCert && inCert(activeCert, slug) ? { acronym: activeCert.acronym, required: activeCert.required.includes(slug) } : roles.get(slug);
  const visible = courses
    .filter((c) => {
      if (topic && topicOf(c.slug) !== topic) return false;
      if (activeCert && !inCert(activeCert, c.slug)) return false;
      if (!query) return true;
      return [c.title, c.subtitle, roles.get(c.slug)?.acronym].filter(Boolean).join(" ").toLowerCase().includes(query);
    })
    .sort((a, b) => {
      if (sort === "shortest") return (num(a.duration_hours) || Infinity) - (num(b.duration_hours) || Infinity) || 0;
      if (sort === "price") return coursePrice(a).amount - coursePrice(b).amount;
      if (sort === "title") return a.title.localeCompare(b.title, locale);
      return rank.get(a.slug)! - rank.get(b.slug)!;
    });

  const filtered = !!(query || topic || cert);
  const clearAll = () => { setSearch(""); setTopic(null); setCert(null); };

  return (
    <div>
      {certs.length > 0 && (
        <div role="group" aria-label={t("certificationFilter")} className="mb-7 flex flex-wrap gap-x-7 border-b border-sand-400">
          {[{ acronym: null, label: t("allCourses"), count: courses.length }, ...certs.map((c) => ({ acronym: c.acronym, label: c.acronym, count: c.count }))].map((tab) => (
            <button
              key={tab.label}
              type="button"
              onClick={() => setCert(tab.acronym)}
              aria-pressed={cert === tab.acronym}
              className={`-mb-px min-h-[48px] flex-shrink-0 border-b-[3px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-700 ${
                cert === tab.acronym ? "border-teal-700 text-teal-700" : "border-transparent text-ink-700 hover:text-teal-700"
              }`}
            >
              {tab.label} <span className="ms-1 text-sm font-normal text-sand-700">{formatNumber(tab.count, locale)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-md">
          <Search size={17} aria-hidden="true" className="absolute start-4 top-1/2 -translate-y-1/2 text-sand-600" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="h-12 w-full rounded-lg border border-sand-400 bg-white pe-12 ps-11 text-sm text-ink-900 placeholder:text-sand-600 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
          />
          {search && (
            <button type="button" aria-label={t("clearSearch")} onClick={() => setSearch("")} className="absolute end-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-sand-600 hover:text-ink-900">
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        <label className="flex items-center gap-3 text-sm text-sand-600 sm:flex-shrink-0">
          <span className="flex-shrink-0">{t("sortLabel")}</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            className="h-12 min-w-[11rem] flex-1 rounded-lg sm:flex-none border border-sand-400 bg-white px-3 text-sm font-semibold text-ink-900 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
          >
            {SORTS.map((s) => <option key={s} value={s}>{t(SORT_LABEL_KEYS[s])}</option>)}
          </select>
        </label>
      </div>

      <div role="group" aria-label={t("filterLabel")} className="mt-5 flex flex-wrap items-center gap-2">
        {topics.length > 1 && (
          <>
            <FilterChip active={topic === null} onClick={() => setTopic(null)}>{t("allTopics")}</FilterChip>
            {topics.map((x) => (
              <FilterChip key={x} active={topic === x} onClick={() => setTopic(topic === x ? null : x)}>{t(TOPIC_LABEL_KEYS[x])}</FilterChip>
            ))}
          </>
        )}
      </div>

      <div className="mb-5 mt-7 flex min-h-[44px] items-center gap-4 text-sm">
        <p role="status" className="text-sand-700">{t("resultCount", { count: visible.length, n: formatNumber(visible.length, locale) })}</p>
        {filtered && (
          <button type="button" onClick={clearAll} className="font-semibold text-teal-700 underline-offset-4 hover:underline">{t("clearFilters")}</button>
        )}
        <div role="group" aria-label={t("viewLabel")} className="ms-auto flex overflow-hidden rounded-lg border border-sand-400 bg-white">
          {VIEWS.map(({ id, labelKey, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => chooseView(id)}
              aria-pressed={view === id}
              className={`flex h-11 items-center gap-2 px-4 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-700 ${
                view === id ? "bg-ink-900 text-white" : "text-ink-700 hover:text-teal-700"
              }`}
            >
              <Icon size={16} aria-hidden="true" /> {t(labelKey)}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-sand-300 bg-white px-6 py-16 text-center text-ink-700">{t("noMatches")}</p>
      ) : (
        <ul className={view === "list" ? "flex flex-col gap-4" : "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 lg:gap-8"}>
          {visible.map((c) => <CourseCard key={c.id} course={c} role={roleOf(c.slug)} view={view} />)}
        </ul>
      )}
    </div>
  );
}
