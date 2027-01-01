"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, BookOpen, CheckCircle2, AlertCircle, RefreshCw, PlayCircle } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => (r as any).data ?? r);
}

type StatusKey = "completed" | "started" | "registered";

function statusOf(e: any): StatusKey {
  if (e.completed_at) return "completed";
  if ((e.progress_percentage ?? 0) > 0 || (e.lessons_done ?? 0) > 0) return "started";
  return "registered";
}

const TAB_KEYS: ("all" | StatusKey)[] = ["all", "registered", "started", "completed"];

// Where opening a course should land: the next lesson to do when there is
// one, otherwise the course's start. Bundled courses play inside their
// certification's player; direct enrollments have their own.
function courseHref(e: any): string {
  if (e.source === "certification") {
    const lesson = e.next_lesson_id ?? e.resume_lesson_id;
    return lesson
      ? `/learn/${e.cert_enrollment_id}/lesson/${lesson}`
      : `/learn/${e.cert_enrollment_id}`;
  }
  return e.next_lesson_id && !e.completed_at
    ? `/learn/course/${e.id}/lesson/${e.next_lesson_id}`
    : `/learn/course/${e.id}`;
}

// The certification enrollment a course belongs to on this page, if any.
function pathIdOf(e: any): string | null {
  return e.source === "certification" ? e.cert_enrollment_id : (e.included_with_enrollment_id ?? null);
}

function pctOf(e: any): number {
  if (e.completed_at) return 100;
  return Math.max(0, Math.min(100, e.progress_percentage ?? 0));
}

function time(e: any): number {
  return new Date(e.last_activity_at ?? e.enrolled_at ?? 0).getTime();
}

function useFormatters() {
  const t = useTranslations("MyCourses");
  const locale = useLocale();
  const date = (value: string | Date) =>
    new Date(value).toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
  const duration = (minutes: number) => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h > 0 && m > 0) return t("durationHM", { h, m });
    if (h > 0) return t("durationH", { h });
    return t("durationM", { m: Math.max(1, m) });
  };
  return { date, duration };
}

function Thumbnail({ e, className }: { e: any; className?: string }) {
  if (e.thumbnail_url) {
    return <img src={e.thumbnail_url} alt="" className={cn("object-cover bg-slate-100", className)} />;
  }
  const label = e.cert_acronym || (e.title ?? "").split(/\s+/).slice(0, 2).map((w: string) => w[0]).join("").toUpperCase();
  return (
    <div className={cn("relative overflow-hidden bg-gradient-to-br from-navy-900 to-navy-700 flex items-center justify-center", className)}>
      <span className="absolute -top-10 -end-10 w-40 h-40 rounded-full bg-gold-400/25 blur-2xl" aria-hidden />
      <span className="relative font-display font-black tracking-widest text-white/80 text-lg">{label}</span>
    </div>
  );
}

function ProgressBar({ pct, done }: { pct: number; done: boolean }) {
  return (
    <div
      className="h-1.5 bg-slate-100 rounded-full overflow-hidden"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn("h-full rounded-full transition-all", done ? "bg-gold-600" : "bg-gold-500")} style={{ width: `${pct}%` }} />
    </div>
  );
}

function ContinuePanel({ e }: { e: any }) {
  const t = useTranslations("MyCourses");
  const { duration } = useFormatters();
  const started = statusOf(e) === "started";
  const pct = pctOf(e);
  return (
    <section aria-labelledby="continue-heading" className="mb-10">
      <h2 id="continue-heading" className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
        {started ? t("continueLearning") : t("startLearning")}
      </h2>
      <div className="relative rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col sm:flex-row shadow-[0_14px_36px_-16px_rgba(20,184,166,0.45)]">
        <span className="absolute top-0 inset-x-0 h-1 bg-gold-500 z-10" aria-hidden />
        <Thumbnail e={e} className="w-full sm:w-64 aspect-video sm:aspect-auto sm:min-h-[176px] flex-shrink-0" />
        <div className="flex-1 min-w-0 p-6 flex flex-col">
          {e.cert_acronym && (
            <p className="text-[11px] font-bold tracking-widest text-gold-700 uppercase mb-1">{e.cert_acronym}</p>
          )}
          <h3 className="font-display font-bold text-navy-900 text-xl leading-snug mb-2">{e.title}</h3>
          {e.next_lesson_title && (
            <p className="text-sm text-slate-600 mb-4 truncate">
              <span className="text-slate-400">{t("upNext")}</span> {e.next_lesson_title}
            </p>
          )}
          <div className="mt-auto">
            <ProgressBar pct={pct} done={false} />
            <div className="flex items-center justify-between gap-4 mt-2 flex-wrap">
              <p className="text-xs text-slate-500">
                {e.lessons_total > 0 && t("lessonsProgress", { done: e.lessons_done, total: e.lessons_total })}
                {e.minutes_left > 0 && <span className="text-slate-400"> · {t("timeLeft", { time: duration(e.minutes_left) })}</span>}
              </p>
              <Link
                href={courseHref(e)}
                className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2"
              >
                <PlayCircle size={16} aria-hidden /> {started ? t("resume") : t("start")}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function CourseCard({ e }: { e: any }) {
  const t = useTranslations("MyCourses");
  const { date, duration } = useFormatters();
  const status = statusOf(e);
  const pct = pctOf(e);
  const showIncluded = e.source === "direct" && e.included_with_acronym;
  const statusLabel = status === "completed" ? t("statusCompleted") : status === "started" ? t("statusInProgress") : t("statusNotStarted");
  const action = status === "completed" ? t("review") : status === "started" ? t("resume") : t("start");

  let detail: string;
  if (status === "completed" && e.completed_at) detail = t("completedOn", { date: date(e.completed_at) });
  else if (status === "started" && e.minutes_left > 0) detail = t("timeLeft", { time: duration(e.minutes_left) });
  else detail = t("enrolledOn", { date: date(e.enrolled_at) });

  return (
    <Link
      href={courseHref(e)}
      className="group flex flex-col rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden hover:shadow-md hover:border-slate-300 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2"
    >
      <div className="relative">
        <Thumbnail e={e} className="w-full aspect-video" />
        {status === "completed" && (
          <span className="absolute top-3 start-3 inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-full bg-white/95 text-gold-700 shadow-sm">
            <CheckCircle2 size={12} aria-hidden /> {statusLabel}
          </span>
        )}
      </div>
      <div className="flex-1 flex flex-col p-5">
        <div className="flex items-center gap-2 mb-2 flex-wrap min-h-[20px]">
          {status !== "completed" && (
            <span className={cn(
              "text-[11px] font-semibold px-2 py-0.5 rounded-full",
              status === "started" ? "bg-gold-50 text-gold-700" : "bg-slate-100 text-slate-500",
            )}>
              {statusLabel}
            </span>
          )}
          {e.level && <span className="text-[11px] text-slate-500 capitalize">{e.level}</span>}
          {showIncluded && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-50 text-slate-600 border border-slate-200">
              {t("includedWith", { acronym: e.included_with_acronym })}
            </span>
          )}
          {status === "completed" && e.new_lessons_since_completion > 0 && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-100">
              {t("courseUpdated", { count: e.new_lessons_since_completion })}
            </span>
          )}
        </div>
        {e.path_total > 1 && e.path_sequence && (
          <p className="text-[11px] font-semibold text-gold-700 mb-1">{t("courseOfTotal", { n: e.path_sequence, total: e.path_total })}</p>
        )}
        <h3 className="font-display font-bold text-navy-900 text-[15px] leading-snug line-clamp-2 mb-4">{e.title}</h3>
        <div className="mt-auto">
          <ProgressBar pct={pct} done={status === "completed"} />
          <div className="flex items-center justify-between gap-3 mt-2">
            <p className="text-xs text-slate-500 truncate">
              {e.lessons_total > 0 ? t("lessonsProgress", { done: e.lessons_done, total: e.lessons_total }) : `${pct}%`}
              <span className="text-slate-400"> · {detail}</span>
            </p>
            <span className="flex-shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-navy-900 group-hover:underline">
              {action} <ArrowRight size={13} className="rtl:rotate-180" aria-hidden />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

function CardGrid({ items }: { items: any[] }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {items.map((e) => <CourseCard key={e.id} e={e} />)}
    </div>
  );
}

function PathSection({ pathId, items, allInPath, cert }: { pathId: string; items: any[]; allInPath: any[]; cert: any }) {
  const t = useTranslations("MyCourses");
  const first = allInPath[0];
  const acronym = cert?.certification?.acronym ?? first?.cert_acronym ?? first?.included_with_acronym ?? "";
  const title = cert?.certification?.title ?? first?.cert_title ?? acronym;
  const done = allInPath.filter((e) => statusOf(e) === "completed").length;
  const certPct = typeof cert?.progress_percentage === "number" ? cert.progress_percentage : null;
  return (
    <section aria-labelledby={`path-${pathId}`} className="mb-10">
      <div className="flex items-end justify-between gap-4 mb-4 flex-wrap">
        <div className="min-w-0">
          <p className="text-[11px] font-bold tracking-widest text-slate-400 uppercase mb-1">
            {t("pathEyebrow")}{acronym ? ` · ${acronym}` : ""}
          </p>
          <h2 id={`path-${pathId}`} className="font-display font-bold text-navy-900 text-lg leading-snug">{title}</h2>
          <p className="text-xs text-slate-500 mt-1">
            {t("pathProgress", { done, total: allInPath.length })}
            {certPct !== null && <span className="text-slate-400"> · {t("certProgress", { pct: certPct })}</span>}
          </p>
        </div>
        <Link
          href={`/learn/${pathId}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-900 border border-slate-200 bg-white rounded-xl px-3.5 py-2 hover:border-slate-300 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2"
        >
          {t("openCertification")} <ArrowRight size={13} className="rtl:rotate-180" aria-hidden />
        </Link>
      </div>
      {/* In the certification's recommended order (set on its Prep Courses tab). */}
      <CardGrid items={[...items].sort((a, b) => (a.path_sequence ?? 999) - (b.path_sequence ?? 999))} />
    </section>
  );
}

export default function MyCoursesListPage() {
  const t = useTranslations("MyCourses");
  const token = useAuthStore((s) => s.accessToken)!;
  const [tab, setTab] = useState<"all" | StatusKey>("all");

  const TAB_LABELS: Record<"all" | StatusKey, string> = {
    all: t("tabAll"),
    registered: t("tabRegistered"),
    started: t("tabInProgress"),
    completed: t("tabCompleted"),
  };

  const { data, isLoading, error, mutate } = useSWR(
    token ? ["/prep-courses/my/all-courses", token] : null,
    ([url, tk]) => fetcher(url, tk),
  );
  // Certification enrollments, for each path's name and overall progress.
  const { data: certsRaw } = useSWR(
    token ? ["/enrollments/my", token] : null,
    ([url, tk]) => fetcher(url, tk),
  );
  const certById = new Map<string, any>((Array.isArray(certsRaw) ? certsRaw : []).map((c: any) => [c.id, c]));

  const all: any[] = Array.isArray(data) ? data : [];
  const counts: Record<StatusKey, number> = { completed: 0, started: 0, registered: 0 };
  for (const e of all) counts[statusOf(e)]++;

  // The course to put in front of the student: the one they worked on most
  // recently, or, if none is started, the newest one not yet started.
  const inProgress = all.filter((e) => statusOf(e) === "started").sort((a, b) => time(b) - time(a));
  const notStarted = all.filter((e) => statusOf(e) === "registered").sort((a, b) => time(b) - time(a));
  const featured = inProgress[0] ?? notStarted[0] ?? null;

  const shown = tab === "all" ? all : all.filter((e) => statusOf(e) === tab);

  // Group by certification path (in order of first appearance), then the
  // courses that stand on their own.
  const pathOrder: string[] = [];
  const pathAll = new Map<string, any[]>();
  for (const e of all) {
    const id = pathIdOf(e);
    if (!id) continue;
    if (!pathAll.has(id)) { pathAll.set(id, []); pathOrder.push(id); }
    pathAll.get(id)!.push(e);
  }
  const shownByPath = new Map<string, any[]>();
  const standalone: any[] = [];
  for (const e of shown) {
    const id = pathIdOf(e);
    if (!id) { standalone.push(e); continue; }
    if (!shownByPath.has(id)) shownByPath.set(id, []);
    shownByPath.get(id)!.push(e);
  }

  return (
    <div className="min-h-screen bg-[#f7f8fa]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">

        <div className="flex items-start justify-between gap-4 mb-8 flex-wrap">
          <div>
            <h1 className="text-3xl font-display font-black text-navy-900 tracking-tight">{t("myCourses")}</h1>
            <p className="text-sm text-slate-500 mt-1">{t("pageDescription")}</p>
          </div>
          <Link
            href="/learn"
            className="inline-flex items-center gap-2 bg-white border border-slate-200 text-navy-700 text-xs font-semibold px-4 py-2.5 rounded-xl hover:border-slate-300 transition-colors shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2"
          >
            <BookOpen size={13} aria-hidden /> {t("myLearning")}
          </Link>
        </div>

        {isLoading ? (
          <div aria-busy="true">
            <div className="h-[176px] rounded-2xl animate-pulse bg-slate-200 mb-10" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => <div key={i} className="h-[300px] rounded-2xl animate-pulse bg-slate-200" />)}
            </div>
          </div>
        ) : error ? (
          <div className="py-14 text-center border border-dashed border-slate-200 rounded-2xl bg-white">
            <AlertCircle size={32} className="mx-auto mb-3 text-red-300" aria-hidden />
            <p className="font-semibold text-slate-600 text-sm mb-1">{t("couldNotLoadCourses")}</p>
            <p className="text-xs text-slate-500 mb-4">{t("couldNotLoadBody")}</p>
            <button onClick={() => mutate()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-700 border border-slate-200 rounded-lg px-3 py-1.5 hover:border-slate-300 transition-colors">
              <RefreshCw size={12} aria-hidden /> {t("retry")}
            </button>
          </div>
        ) : all.length === 0 ? (
          <div className="py-16 text-center border border-dashed border-slate-200 rounded-2xl bg-white">
            <p className="font-display font-bold text-navy-900 text-lg mb-1">{t("noCoursesYet")}</p>
            <p className="text-sm text-slate-500 mb-5">{t("browseFromMyLearning")}</p>
            <Link href="/learn" className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors">
              {t("exploreCourses")} <ArrowRight size={14} className="rtl:rotate-180" aria-hidden />
            </Link>
          </div>
        ) : (
          <>
            {featured && <ContinuePanel e={featured} />}

            <div role="tablist" aria-label={t("myCourses")} className="flex gap-1 bg-white border border-slate-200 rounded-xl p-1 shadow-sm mb-8 w-fit max-w-full overflow-x-auto">
              {TAB_KEYS.map((key) => {
                const count = key === "all" ? all.length : counts[key];
                return (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={cn(
                      "px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500",
                      tab === key ? "bg-navy-900 text-white shadow-sm" : "text-slate-500 hover:text-slate-800",
                    )}
                  >
                    {TAB_LABELS[key]}{count > 0 && <span className="ms-1 opacity-70">({count})</span>}
                  </button>
                );
              })}
            </div>

            {shown.length === 0 ? (
              <div className="py-14 text-center border border-dashed border-slate-200 rounded-2xl bg-white">
                <p className="font-semibold text-slate-600 text-sm mb-1">{t("nothingInCategory")}</p>
                <p className="text-xs text-slate-500">{t("tryDifferentTab")}</p>
              </div>
            ) : (
              <>
                {pathOrder.filter((id) => shownByPath.has(id)).map((id) => (
                  <PathSection key={id} pathId={id} items={shownByPath.get(id)!} allInPath={pathAll.get(id)!} cert={certById.get(id)} />
                ))}
                {standalone.length > 0 && (
                  <section aria-labelledby={shownByPath.size > 0 ? "other-courses" : undefined} className="mb-10">
                    {shownByPath.size > 0 && (
                      <div className="mb-4">
                        <h2 id="other-courses" className="font-display font-bold text-navy-900 text-lg leading-snug">{t("otherCourses")}</h2>
                        <p className="text-xs text-slate-500 mt-1">{t("otherCoursesHint")}</p>
                      </div>
                    )}
                    <CardGrid items={standalone} />
                  </section>
                )}
              </>
            )}
          </>
        )}

      </div>
    </div>
  );
}
