"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, BookOpen, ArrowRight, ChevronDown } from "lucide-react";
import Link from "@/components/LocaleLink";
import type { PageTabsData } from "./cert-types";

type TFunc = (key: string, values?: Record<string, any>) => string;

type Stat     = { value: string; label: string };
type Step     = { title: string; description: string };
type Resource = { title: string; description: string };

type CurriculumModule = { title: string };
type CurriculumItem   = { title: string; description: string; modules?: CurriculumModule[] };
type FaqItem        = { question: string; answer: string };

type Props = {
  acronym: string;
  applyUrl: string;
  learningOutcomes: string[];
  targetAudience: string[];
  curriculum: CurriculumItem[];
  faqs: FaqItem[];
  totalCourses: number;
  totalModules: number;
  totalHours: number;
  pageTabs?: PageTabsData;
  minYearsExperience?: number | null;
  minTrainingHours?: number | null;
  industryFocus?: string[];
  requiredEducation?: string[];
  requiredDocuments?: string[];
  /** Optional first section ("Overview"), e.g. the certification's long
   *  description. When given it also gets the first tab. */
  overview?: ReactNode;
};

function buildEligibilityItems(opts: {
  minYearsExperience?: number | null; minTrainingHours?: number | null;
  industryFocus?: string[]; requiredEducation?: string[]; requiredDocuments?: string[];
}, t: TFunc): string[] {
  const items: string[] = [];
  // A minimum of 0 isn't a requirement, so it isn't listed ("0+ years" read
  // like a template placeholder on the live site).
  if (opts.minYearsExperience != null && opts.minYearsExperience > 0) {
    items.push(t("yearsExperienceItem", { count: opts.minYearsExperience }));
  }
  if (opts.minTrainingHours != null && opts.minTrainingHours > 0) {
    items.push(t("trainingHoursItem", { count: opts.minTrainingHours }));
  }
  if (opts.industryFocus?.length) {
    items.push(t("industryFocusItem", { list: opts.industryFocus.join(", ") }));
  }
  if (opts.requiredEducation?.length) {
    items.push(t("relevantEducationItem", { list: opts.requiredEducation.join(", ") }));
  }
  if (opts.requiredDocuments?.length) {
    items.push(t("requiredDocumentsItem", { list: opts.requiredDocuments.join(", ") }));
  }
  return items;
}

const SECTION_IDS = ["overview", "right_for_you", "path", "prepare", "faqs", "maintenance"] as const;

export default function CertTabs({
  acronym, applyUrl,
  learningOutcomes, targetAudience, curriculum, faqs,
  totalCourses, totalModules, totalHours,
  pageTabs,
  minYearsExperience, minTrainingHours, industryFocus, requiredEducation, requiredDocuments,
  overview,
}: Props) {
  const t = useTranslations("CertTabs");
  const [active, setActive] = useState<string>(overview ? "overview" : "right_for_you");
  const navRef = useRef<HTMLDivElement>(null);
  // The big tab row scrolls with the page; once it has gone up behind the
  // header and enroll bar, a compact copy pins in its place. Two bars rather
  // than one that shrinks, so the page never jumps when the size changes.
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    function onScroll() {
      const nav = navRef.current;
      if (!nav) return;
      const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) || 148;
      setPinned(nav.getBoundingClientRect().bottom < headerH + 56);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  // Scroll-spy: update active tab as sections enter viewport
  useEffect(() => {
    const observers: IntersectionObserver[] = [];

    SECTION_IDS.forEach((id) => {
      const el = document.getElementById(`cert-section-${id}`);
      if (!el) return;

      const obs = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) setActive(id);
        },
        { rootMargin: "-40% 0px -55% 0px", threshold: 0 }
      );
      obs.observe(el);
      observers.push(obs);
    });

    return () => observers.forEach((obs) => obs.disconnect());
  }, []);

  function scrollTo(id: string) {
    const el = document.getElementById(`cert-section-${id}`);
    if (!el) return;
    // Sections are read under the compact bar (about 52px), whichever bar
    // was clicked.
    const top = el.getBoundingClientRect().top + window.scrollY - 52 - 80;
    window.scrollTo({ top, behavior: "smooth" });
  }

  const tabs = [
    ...(overview ? [{ id: "overview", label: t("tabOverview") }] : []),
    { id: "right_for_you", label: t("tabRightForYou", { acronym }) },
    { id: "path",          label: t("tabPath") },
    { id: "prepare",       label: t("tabPrepare") },
    { id: "faqs",          label: t("tabFaqs") },
    { id: "maintenance",   label: t("tabMaintenance") },
  ];

  const rfy  = pageTabs?.right_for_you ?? {};
  const path = pageTabs?.path          ?? {};
  const prep = pageTabs?.prepare       ?? {};
  const mnt  = pageTabs?.maintenance   ?? {};

  return (
    <>
      {/* ── Big in-page tabs ── */}
      <div ref={navRef} className="border-b border-sand-200 bg-white">
        <div className="container-lg">
          <nav className="flex overflow-x-auto -mb-px lg:justify-center lg:gap-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => scrollTo(t.id)}
                aria-current={active === t.id ? "true" : undefined}
                className={`flex-shrink-0 px-4 py-4 text-base whitespace-nowrap border-b-4 transition-colors leading-snug
                  lg:whitespace-normal lg:max-w-[13rem] lg:px-6 lg:pt-8 lg:pb-6 lg:text-[1.375rem] lg:font-normal ${
                  active === t.id
                    ? "border-teal-600 text-ink-900 font-semibold lg:font-medium"
                    : "border-transparent text-slate-500 font-medium hover:text-ink-800 hover:border-slate-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* ── Compact copy, pinned once the big tabs have scrolled away ── */}
      <div
        aria-hidden={!pinned}
        className={`fixed left-0 right-0 z-30 border-b border-sand-200 bg-white/95 backdrop-blur shadow-sm transition-all duration-200 ${
          pinned ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-2 pointer-events-none invisible"
        }`}
        style={{ top: "calc(var(--header-height, 148px) + 56px)" }}
      >
        <div className="container-lg">
          <nav className="flex overflow-x-auto -mb-px lg:justify-center">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => scrollTo(t.id)}
                tabIndex={pinned ? 0 : -1}
                className={`flex-shrink-0 px-4 lg:px-5 py-3.5 text-[15px] font-semibold border-b-[3px] transition-colors whitespace-nowrap ${
                  active === t.id
                    ? "border-teal-600 text-ink-900"
                    : "border-transparent text-slate-500 hover:text-ink-800 hover:border-slate-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* ── All sections, always visible ── */}
      <div>
        {overview && (
          <section id="cert-section-overview" className="section-padding bg-white border-b border-sand-100">
            <div className="container-lg">{overview}</div>
          </section>
        )}

        {/* Section 1 — Is [CERT] Right for You? */}
        <section
          id="cert-section-right_for_you"
          className="section-padding bg-white border-b border-sand-100"
        >
          <div className="container-lg">
            <RightForYouTab
              t={t}
              acronym={acronym}
              applyUrl={applyUrl}
              headline={rfy.headline ?? t("defaultRightForYouHeadline", { acronym })}
              body={rfy.body ?? ""}
              stats={rfy.stats ?? []}
              requirements={targetAudience}
              eligibilityItems={buildEligibilityItems({ minYearsExperience, minTrainingHours, industryFocus, requiredEducation, requiredDocuments }, t)}
              notReadyText={rfy.not_ready_text ?? ""}
              notReadyHref={rfy.not_ready_href ?? "/certifications"}
            />
          </div>
        </section>

        {/* Section 2 — Path to Certification */}
        <section
          id="cert-section-path"
          className="section-padding bg-sand-50 border-b border-sand-100"
        >
          <div className="container-lg">
            <PathTab
              t={t}
              headline={path.headline ?? t("tabPath")}
              body={path.body ?? ""}
              steps={path.steps ?? []}
              learningOutcomes={learningOutcomes}
              notReadyText={rfy.not_ready_text ?? ""}
              notReadyHref={rfy.not_ready_href ?? "/certifications"}
            />
          </div>
        </section>

        {/* Section 3 — How to Prepare */}
        <section
          id="cert-section-prepare"
          className="section-padding bg-white border-b border-sand-100"
        >
          <div className="container-lg">
            <PrepareTab
              t={t}
              headline={prep.headline ?? t("tabPrepare")}
              body={prep.body ?? ""}
              resources={prep.resources ?? []}
              curriculum={curriculum}
              totalCourses={totalCourses}
              totalModules={totalModules}
              totalHours={totalHours}
            />
          </div>
        </section>

        {/* Section 4 — FAQs */}
        <section
          id="cert-section-faqs"
          className="section-padding bg-sand-50 border-b border-sand-100"
        >
          <div className="container-lg">
            <FaqsTab faqs={faqs} t={t} />
          </div>
        </section>

        {/* Section 5 — Maintenance */}
        <section
          id="cert-section-maintenance"
          className="section-padding bg-white"
        >
          <div className="container-lg">
            <MaintenanceTab
              t={t}
              acronym={acronym}
              headline={mnt.headline ?? t("defaultMaintenanceHeadline", { acronym })}
              body={mnt.body ?? ""}
              renewalItems={mnt.renewal_items ?? []}
            />
          </div>
        </section>
      </div>
    </>
  );
}

// ── Layout helpers ────────────────────────────────────────────────────────────

function TwoCol({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-start">
      <div>{left}</div>
      <div>{right}</div>
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="text-3xl font-display font-black text-ink-900 mb-4 leading-tight">{children}</h2>;
}

function Body({ children }: { children: React.ReactNode }) {
  return <p className="text-ink-900 leading-relaxed mb-6">{children}</p>;
}

function StatBlock({ stats }: { stats: Stat[] }) {
  if (!stats.length) return null;
  return (
    <div className="grid grid-cols-2 gap-8 mb-8">
      {stats.map((s, i) => (
        <div key={i} className="min-w-0">
          <div className="break-words text-xl sm:text-3xl font-display font-black leading-tight text-teal-700 mb-1">{s.value}</div>
          <div className="text-sm text-ink-900 leading-snug">{s.label}</div>
        </div>
      ))}
    </div>
  );
}

function BulletList({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-3">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3 text-sm text-ink-900 leading-relaxed">
          <CheckCircle2 size={16} className="text-teal-600 flex-shrink-0 mt-0.5" />
          {item}
        </li>
      ))}
    </ul>
  );
}

// ── Section components ────────────────────────────────────────────────────────

function RightForYouTab({
  t, acronym, applyUrl, headline, body, stats, requirements, eligibilityItems, notReadyText, notReadyHref,
}: {
  t: TFunc; acronym: string; applyUrl: string; headline: string; body: string;
  stats: Stat[]; requirements: string[]; eligibilityItems: string[]; notReadyText: string; notReadyHref: string;
}) {
  return (
    <TwoCol
      left={
        <>
          <Heading>{headline}</Heading>
          {body && <Body>{body}</Body>}
          <StatBlock stats={stats} />
          {requirements.length > 0 && (
            <div className="mb-8">
              <h3 className="text-base font-display font-bold text-ink-900 mb-4">{t("whoShouldPursue")}</h3>
              <BulletList items={requirements} />
            </div>
          )}
          {eligibilityItems.length > 0 && (
            <div className="mb-8">
              <h3 className="text-base font-display font-bold text-ink-900 mb-4">{t("eligibilityRequirements")}</h3>
              <BulletList items={eligibilityItems} />
            </div>
          )}
          <a href={applyUrl} className="btn-primary !py-3 !px-8 !text-sm inline-flex mt-2">
            {t("applyNow")} <ArrowRight size={16} className="rtl:-scale-x-100" />
          </a>
        </>
      }
      right={
        <div className="bg-sand-50 rounded-2xl border border-sand-200 p-8">
          {notReadyText ? (
            <>
              <h3 className="text-lg font-display font-bold text-ink-900 mb-3">{t("notReadyYet")}</h3>
              <p className="text-sm text-ink-900 leading-relaxed mb-6">{notReadyText}</p>
              <Link href={notReadyHref} className="btn-outline !py-2.5 !px-6 !text-sm inline-flex">
                {t("exploreOptions")} <ArrowRight size={14} className="rtl:-scale-x-100" />
              </Link>
            </>
          ) : (
            <>
              <h3 className="text-lg font-display font-bold text-ink-900 mb-3">{t("aboutTheAcronym", { acronym })}</h3>
              <p className="text-sm text-ink-900 leading-relaxed">
                {t("globallyRecognizedBody")}
              </p>
              <div className="mt-6">
                <a href={applyUrl} className="btn-outline !py-2.5 !px-6 !text-sm inline-flex">
                  {t("startYourApplication")} <ArrowRight size={14} className="rtl:-scale-x-100" />
                </a>
              </div>
            </>
          )}
        </div>
      }
    />
  );
}

function PathTab({
  t, headline, body, steps, learningOutcomes, notReadyText, notReadyHref,
}: {
  t: TFunc; headline: string; body: string; steps: Step[]; learningOutcomes: string[];
  notReadyText: string; notReadyHref: string;
}) {
  const [activeStep, setActiveStep] = useState(0);

  // Fall back to learning outcomes as steps if no steps configured
  const displaySteps: Step[] = steps.length > 0
    ? steps
    : learningOutcomes.map((o) => ({ title: o, description: "" }));

  if (displaySteps.length === 0) {
    return (
      <div className="max-w-2xl">
        <Heading>{headline}</Heading>
        <p className="text-slate-400 text-sm">{t("pathDetailsComingSoon")}</p>
      </div>
    );
  }

  const current = displaySteps[activeStep];

  return (
    <div>
      <Heading>{headline}</Heading>
      {body && <Body>{body}</Body>}

      {/* ── Horizontal step bar ── */}
      <div className="flex border-b border-sand-200 mb-0 overflow-x-auto">
        {displaySteps.map((step, i) => {
          const isActive = i === activeStep;
          return (
            <button
              key={i}
              onClick={() => setActiveStep(i)}
              className={`flex-shrink-0 flex flex-col items-start gap-2 px-6 py-5 border-l border-sand-200 first:border-l-0 text-left transition-colors min-w-[160px] max-w-[220px] relative ${
                isActive ? "bg-white" : "bg-sand-50 hover:bg-sand-100"
              }`}
            >
              {/* Active left border accent */}
              {isActive && (
                <div className="absolute left-0 top-0 bottom-0 w-1 bg-ink-900 rounded-r" />
              )}
              {/* Step number */}
              <div className={`w-8 h-8 rounded-full border-2 flex items-center justify-center text-xs font-bold flex-shrink-0 transition-colors ${
                isActive
                  ? "bg-ink-900 border-ink-900 text-white"
                  : "border-slate-300 text-slate-400"
              }`}>
                {i + 1}
              </div>
              {/* Step title */}
              <span className={`text-sm leading-snug font-semibold ${
                isActive ? "text-ink-900" : "text-slate-400"
              }`}>
                {step.title}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── Step content panel ── */}
      <div className="bg-sand-50 border border-t-0 border-sand-200 rounded-b-2xl p-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
          {/* Left — step description */}
          <div>
            {current.description ? (
              <>
                <h3 className="text-lg font-display font-bold text-ink-900 mb-4">{current.title}</h3>
                <p className="text-sm text-ink-900 leading-relaxed">{current.description}</p>
              </>
            ) : (
              <p className="text-slate-400 text-sm italic">{t("stepContentComingSoon")}</p>
            )}
          </div>

          {/* Right — "not ready" card or placeholder */}
          {notReadyText && (
            <div className="border-l border-sand-200 pl-10">
              <h3 className="text-base font-display font-bold text-ink-900 mb-3">{t("notReadyForCerts")}</h3>
              <p className="text-sm text-ink-900 leading-relaxed mb-5">{notReadyText}</p>
              <Link
                href={notReadyHref || "/certifications"}
                className="inline-flex items-center gap-2 border-2 border-ink-900 text-ink-900 font-semibold text-sm px-5 py-2.5 rounded-full hover:bg-ink-900 hover:text-white transition-colors"
              >
                {t("exploreOptions")} <ArrowRight size={14} className="rtl:-scale-x-100" />
              </Link>
            </div>
          )}
        </div>

        {/* ── Footer: View FAQs + prev/next arrows ── */}
        <div className="flex items-center justify-between mt-8 pt-6 border-t border-sand-200">
          <button
            onClick={() => {
              const el = document.getElementById("cert-section-faqs");
              if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="flex items-center gap-1.5 text-sm font-semibold text-ink-900 hover:underline"
          >
            {t("viewFaqs")} <ChevronDown size={14} className="-rotate-90" />
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveStep((s) => Math.max(0, s - 1))}
              disabled={activeStep === 0}
              className="w-9 h-9 rounded-full border border-slate-300 flex items-center justify-center text-slate-500 hover:border-ink-900 hover:text-ink-900 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowRight size={16} className="rotate-180 rtl:rotate-0" />
            </button>
            <button
              onClick={() => setActiveStep((s) => Math.min(displaySteps.length - 1, s + 1))}
              disabled={activeStep === displaySteps.length - 1}
              className="w-9 h-9 rounded-full border border-slate-300 flex items-center justify-center text-slate-500 hover:border-ink-900 hover:text-ink-900 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowRight size={16} className="rtl:-scale-x-100" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PrepareTab({
  t, headline, body, resources, curriculum, totalCourses, totalModules, totalHours,
}: {
  t: TFunc; headline: string; body: string; resources: Resource[];
  curriculum: CurriculumItem[]; totalCourses: number; totalModules: number; totalHours: number;
}) {
  return (
    <TwoCol
      left={
        <>
          <Heading>{headline}</Heading>
          {body && <Body>{body}</Body>}
          {resources.length > 0 ? (
            <div className="space-y-4">
              {resources.map((r, i) => (
                <div key={i} className="bg-sand-50 rounded-xl border border-sand-200 p-5">
                  <h3 className="font-display font-bold text-ink-900 text-sm mb-1.5">{r.title}</h3>
                  {r.description && <p className="text-xs text-slate-600 leading-relaxed">{r.description}</p>}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-slate-400 text-sm">{t("studyResourcesComingSoon")}</p>
          )}
        </>
      }
      right={
        curriculum.length > 0 ? (
          <>
            <h3 className="text-base font-display font-bold text-ink-900 mb-1.5">{t("curriculumLabel")}</h3>
            <p className="text-xs text-slate-500 mb-5">
              {[
                totalCourses > 0 && t("courseCount", { count: totalCourses }),
                totalModules > 0 && t("moduleCount", { count: totalModules }),
                totalHours > 0 && t("hoursPlus", { count: totalHours }),
              ].filter(Boolean).join(" · ")}
            </p>
            <div className="space-y-2">
              {curriculum.map((course, i) => (
                <div key={i} className="border border-sand-200 rounded-xl overflow-hidden">
                  <div className="flex items-center gap-3 p-4 bg-white">
                    <div className="w-6 h-6 rounded-lg bg-ink-800 text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-display font-bold text-ink-900 text-sm">{course.title}</div>
                      {course.description && (
                        <div className="text-xs text-slate-500 mt-0.5 truncate">{course.description}</div>
                      )}
                    </div>
                  </div>
                  {course.modules && course.modules.length > 0 && (
                    <details className="group border-t border-sand-200 bg-sand-50/60">
                      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-teal-700 hover:text-teal-800 [&::-webkit-details-marker]:hidden">
                        {t("moduleListShow")} ({course.modules.length})
                        <ChevronDown size={16} aria-hidden="true" className="flex-shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                      </summary>
                      <ul className="space-y-1.5 px-4 pb-4">
                        {course.modules.map((mod, mi) => (
                          <li key={mi} className="text-sm text-slate-600 flex items-center gap-1.5">
                            <span className="w-1 h-1 rounded-full bg-slate-300 flex-shrink-0" />
                            {mod.title}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="bg-white rounded-2xl border border-sand-200 p-8 text-center">
            <BookOpen size={32} className="text-sand-300 mx-auto mb-3" />
            <p className="text-slate-500 text-sm">{t("curriculumDetailsComingSoon")}</p>
          </div>
        )
      }
    />
  );
}

function FaqsTab({ faqs, t }: { faqs: FaqItem[]; t: TFunc }) {
  const [open, setOpen] = useState<number | null>(null);

  if (!faqs.length) return (
    <div className="text-center py-16">
      <p className="text-slate-400 text-sm">{t("noFaqsYet")}</p>
    </div>
  );

  return (
    <div className="max-w-2xl">
      <Heading>{t("faqsHeading")}</Heading>
      <div className="space-y-3 mt-6">
        {faqs.map((faq, i) => (
          <div key={i} className="border border-sand-200 rounded-2xl overflow-hidden bg-white">
            <button
              onClick={() => setOpen(open === i ? null : i)}
              className="w-full flex items-center justify-between gap-4 p-5 text-left hover:bg-sand-50 transition-colors"
            >
              <span className="font-display font-bold text-ink-900 text-sm leading-snug">{faq.question}</span>
              <ChevronDown
                size={16}
                className={`text-slate-400 flex-shrink-0 transition-transform ${open === i ? "rotate-180" : ""}`}
              />
            </button>
            {open === i && (
              <div className="px-5 pb-5 text-sm text-slate-600 leading-relaxed border-t border-sand-100 pt-4">
                {faq.answer}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function MaintenanceTab({
  t, acronym, headline, body, renewalItems,
}: {
  t: TFunc; acronym: string; headline: string; body: string; renewalItems: string[];
}) {
  return (
    <div className="max-w-2xl">
      <Heading>{headline || t("defaultMaintenanceHeadline", { acronym })}</Heading>
      {body && <Body>{body}</Body>}
      {renewalItems.length > 0 ? (
        <BulletList items={renewalItems} />
      ) : (
        <p className="text-slate-400 text-sm">{t("maintenanceDetailsComingSoon")}</p>
      )}
    </div>
  );
}
