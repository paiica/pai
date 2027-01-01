"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Search, X } from "lucide-react";
import Link from "@/components/LocaleLink";
import CourseCover from "./CourseCover";
import {
  TOPICS, coursePrice, crediblePdus, formatMoney, formatNumber, needsCurrencyCode, num, topicOf,
  type CertPath, type CourseListItem, type Topic,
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

function CourseCard({ course, role }: { course: CourseListItem; role?: Role }) {
  const t = useTranslations("Courses");
  const locale = useLocale();
  const topic = topicOf(course.slug);
  const hours = num(course.duration_hours);
  const pdus = crediblePdus(hours, num(course.pdu_value));
  const price = coursePrice(course);
  const levelKey = course.level ? LEVEL_LABEL_KEYS[course.level] : undefined;

  return (
    <li className="group relative flex flex-col overflow-hidden rounded-xl border border-sand-300 bg-white transition-shadow duration-200 hover:shadow-card-hover focus-within:ring-2 focus-within:ring-teal-700 focus-within:ring-offset-2">
      <div className="relative aspect-[2/1] overflow-hidden">
        {course.thumbnail_url ? (
          <Image src={course.thumbnail_url} alt="" fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" className="object-cover" />
        ) : (
          <CourseCover slug={course.slug} className="absolute inset-0 h-full w-full" />
        )}
        {role && (
          <span className="absolute bottom-3 start-3 rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-ink-900">
            {t(role.required ? "requiredFor" : "recommendedFor", { acronym: role.acronym })}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-6">
        {topic && <p className="mb-2 text-sm font-semibold text-teal-700">{t(TOPIC_LABEL_KEYS[topic])}</p>}
        <h3 className="font-display text-xl font-bold leading-snug text-ink-900">
          {/* The link covers the whole card. */}
          <Link href={`/courses/${course.slug}`} className="!no-underline outline-none transition-colors after:absolute after:inset-0 group-hover:text-teal-700">
            {course.title}
          </Link>
        </h3>
        {course.institution_name && (
          <Link
            href={course.institution_slug ? `/institutions/${course.institution_slug}` : "/institutions"}
            className="relative z-10 mt-1.5 w-fit text-sm font-semibold text-teal-700"
          >
            {t("byInstitution", { name: course.institution_name })}
          </Link>
        )}
        {course.subtitle && <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-ink-600">{course.subtitle}</p>}

        <div className="mt-auto pt-6">
          <dl className="grid grid-cols-3 gap-3 border-t border-sand-300 pt-4">
            <Fact label={t("levelLabel")} value={levelKey ? t(levelKey) : course.level || null} missing={t("notListed")} />
            <Fact label={t("hoursLabel")} value={hours > 0 ? formatNumber(hours, locale) : null} missing={t("notListed")} />
            <Fact label={t("pdusLabel")} value={pdus > 0 ? formatNumber(pdus, locale) : null} missing={t("notListed")} />
          </dl>
          <div className="mt-5 flex items-center justify-between gap-3">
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

export default function CoursesGrid({ courses, paths }: { courses: CourseListItem[]; paths: CertPath[] }) {
  const t = useTranslations("Courses");
  const locale = useLocale();
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState<Topic | null>(null);
  const [cert, setCert] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("recommended");

  // Which certification each course serves, and the order "Recommended"
  // uses: required courses in path order, then recommended ones, then the
  // rest as the API lists them. A course in two paths keeps its first role.
  const { roles, rank } = useMemo(() => {
    const roles = new Map<string, Role>();
    for (const required of [true, false]) {
      for (const p of paths) {
        for (const slug of required ? p.required.map((c) => c.slug) : p.recommendedSlugs) {
          if (!roles.has(slug)) roles.set(slug, { acronym: p.acronym, required });
        }
      }
    }
    const order = [...roles.keys(), ...courses.map((c) => c.slug).filter((s) => !roles.has(s))];
    return { roles, rank: new Map(order.map((s, i) => [s, i])) };
  }, [courses, paths]);

  const topics = TOPICS.filter((x) => courses.some((c) => topicOf(c.slug) === x));
  const certCourses = (p: CertPath) => [...p.required.map((c) => c.slug), ...p.recommendedSlugs];
  const certs = paths.filter((p) => courses.some((c) => certCourses(p).includes(c.slug)));

  const query = search.trim().toLowerCase();
  const activePath = certs.find((p) => p.acronym === cert);
  const visible = courses
    .filter((c) => {
      if (topic && topicOf(c.slug) !== topic) return false;
      if (activePath && !certCourses(activePath).includes(c.slug)) return false;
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
        <label className="flex items-center gap-3 text-sm text-sand-600">
          <span className="flex-shrink-0">{t("sortLabel")}</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            className="h-12 min-w-[11rem] flex-1 rounded-lg border border-sand-400 bg-white px-3 text-sm font-semibold text-ink-900 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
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
        {topics.length > 1 && certs.length > 0 && <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-sand-400 sm:block" />}
        {certs.map((p) => (
          <FilterChip key={p.acronym} active={cert === p.acronym} onClick={() => setCert(cert === p.acronym ? null : p.acronym)}>
            {t("forCertification", { acronym: p.acronym })}
          </FilterChip>
        ))}
      </div>

      <div className="mb-6 mt-8 flex min-h-[28px] items-center gap-4 text-sm">
        <p role="status" className="text-sand-700">{t("resultCount", { count: visible.length, n: formatNumber(visible.length, locale) })}</p>
        {filtered && (
          <button type="button" onClick={clearAll} className="font-semibold text-teal-700 underline-offset-4 hover:underline">{t("clearFilters")}</button>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-sand-300 bg-white px-6 py-16 text-center text-ink-700">{t("noMatches")}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 lg:gap-8">
          {visible.map((c) => <CourseCard key={c.id} course={c} role={roles.get(c.slug)} />)}
        </ul>
      )}
    </div>
  );
}
