"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import useSWR from "swr";
import { useLocale, useTranslations } from "next-intl";
import {
  BookOpen, ArrowRight, CheckCircle, GraduationCap, Check,
  ShoppingCart, Layers, ExternalLink, ChevronDown, Clock, Trophy, Sparkles,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { useCartStore } from "@/store/cart.store";
import { useCurrencyStore } from "@/store/currency.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatResolvedPrice, type ResolvedPrice } from "@/lib/currency";
import toast from "react-hot-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

function authFetcher(url: string, token: string) {
  return fetch(`${API_BASE}${url}`, { headers: { Authorization: `Bearer ${token}` } })
    .then(r => r.json()).then(r => r.data ?? r);
}

function publicFetcher(url: string) {
  return fetch(`${API_BASE}${url}`).then(r => r.json()).then(r => r.data ?? r);
}

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data);
}

const LEVEL_COLOR: Record<string, string> = {
  beginner:     "bg-emerald-50 text-emerald-700 border border-emerald-100",
  intermediate: "bg-blue-50 text-blue-700 border border-blue-100",
  advanced:     "bg-purple-50 text-purple-700 border border-purple-100",
};


// ─── Section label ────────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] font-black text-slate-400 uppercase tracking-[0.1em] mb-3">{children}</p>
  );
}

// ─── Cert accordion card ──────────────────────────────────────────────────────

type StepState = "done" | "current" | "locked";

function StepMarker({ state, n }: { state: StepState; n: number }) {
  return (
    <span
      className={cn(
        "relative z-10 w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 border-2 text-xs font-bold",
        state === "done" && "bg-gold-600 border-gold-600 text-white",
        state === "current" && "bg-white border-navy-900 text-navy-900 ring-4 ring-gold-100",
        state === "locked" && "bg-white border-slate-200 text-slate-400",
      )}
      aria-hidden
    >
      {state === "done" ? <Check size={14} strokeWidth={3} /> : n}
    </span>
  );
}

// The certification's formal mark: one restrained style for every program.
function CertSeal({ acronym }: { acronym?: string }) {
  const text = (acronym ?? "").replace(/\s+/g, " ").trim();
  return (
    <div className="w-16 h-16 rounded-full flex-shrink-0 bg-navy-900 ring-2 ring-offset-2 ring-gold-400 flex items-center justify-center" aria-hidden>
      <span className={cn("font-display font-black text-white tracking-widest text-center leading-tight px-1", text.length <= 4 ? "text-[13px]" : "text-[10px]")}>
        {text}
      </span>
    </div>
  );
}

function CertProgramCard({
  enrollment, prepEnrollments, onAddToCart, hasItem, resumeLessonByCourse, certificate,
}: {
  enrollment: any; prepEnrollments: any[];
  onAddToCart: (course: any) => void; hasItem: (id: string) => boolean;
  resumeLessonByCourse: Map<string, string>;
  certificate: any | null;
}) {
  const t = useTranslations("MyLearning");
  const locale = useLocale();
  const cert = enrollment.certification;
  const certId = cert?.id;
  const currency = useCurrencyStore((s) => s.currency);
  const token = useAuthStore((s) => s.accessToken);
  const isSuspended = enrollment.status === "suspended";
  const live = !!token && !!enrollment.id && !isSuspended;

  const fmtDate = (v: string | Date) => new Date(v).toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
  const fmtDateTime = (v: string | Date) => new Date(v).toLocaleString(locale, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

  // Every course the admin selected on this cert's Prep Courses tab —
  // required or not. is_required (set via the "Required for exam" checkbox)
  // is the single source of truth for the Required/Recommended split.
  const [certCourses, setCertCourses] = useState<any[]>([]);
  useEffect(() => {
    if (!certId) return;
    fetch(`${API_BASE}/prep-courses/recommended-by-cert/${certId}?currency=${currency}`)
      .then(r => r.json())
      .then(r => setCertCourses(Array.isArray(r.data) ? r.data : []))
      .catch(() => {
        // A transient network blip shouldn't crash the page — just leave
        // the required/recommended course list empty for this render.
      });
  }, [certId, currency]);
  const requiredCourses = certCourses.filter((c) => c.is_required);
  const recommendedCourses = certCourses.filter((c) => !c.is_required);

  // Done/not-done for each required course comes from the same endpoint the
  // certification tracker and the exam gate use, so the screens always agree.
  const { data: requiredStatusRaw } = useSWR(
    live ? [`/certificates/${enrollment.id}/my-required-courses`, token] : null,
    ([url, tk]) => fetcher(url, tk as string),
    { revalidateOnFocus: true },
  );
  const requiredStatus = new Map<string, { completed: boolean; waived: boolean }>(
    (Array.isArray(requiredStatusRaw) ? requiredStatusRaw : []).map((s: any) => [s.course_id, s]),
  );
  // The same eligibility breakdown the issuing rules use: courses, exam, fee
  // and whether the credential is already issued.
  const { data: elig } = useSWR(
    live ? [`/certificates/${enrollment.id}/my-eligibility`, token] : null,
    ([url, tk]) => fetcher(url, tk as string),
  );
  const { data: booking } = useSWR(
    live && certId ? [`/exam-sessions/my-booking?certification_id=${certId}`, token] : null,
    ([url, tk]) => fetcher(url, tk as string),
  );
  const { data: attemptsRaw } = useSWR(
    live ? [`/exams/enrollments/${enrollment.id}/attempts`, token] : null,
    ([url, tk]) => fetcher(url, tk as string),
  );
  const { data: retake } = useSWR(
    live ? [`/exams/enrollments/${enrollment.id}/retake-status`, token] : null,
    ([url, tk]) => fetcher(url, tk as string),
  );
  const attempts: any[] = Array.isArray(attemptsRaw) ? attemptsRaw : [];

  const pct = enrollment.progress_percentage ?? 0;
  const requiredTotal = requiredStatus.size || requiredCourses.length;

  // Guided order: required courses arrive in the certification's order (set
  // on its Prep Courses tab). The first unfinished one is "Recommended next";
  // nothing is locked.
  const courseDone = (course: any) => {
    const status = requiredStatus.get(course.id);
    const pe = prepEnrollments.find((e: any) => e.course_id === course.id);
    return status ? status.completed || status.waived : (pe?.progress_percentage ?? 0) === 100;
  };
  const courseHref = (course: any) => {
    const pe = prepEnrollments.find((e: any) => e.course_id === course.id);
    if (course.is_free) return resumeLessonByCourse.has(course.id) ? `/learn/${enrollment.id}/lesson/${resumeLessonByCourse.get(course.id)}` : `/learn/${enrollment.id}`;
    if (pe) return `/learn/course/${pe.id}/continue`;
    return `/learn/${enrollment.id}`;
  };
  const guided = requiredCourses.length > 1;
  const nextCourseIdx = requiredCourses.findIndex((c) => !courseDone(c));
  const nextCourse = nextCourseIdx >= 0 ? requiredCourses[nextCourseIdx] : null;
  const guideFor = (idx: number): { kind: "next" } | { kind: "after"; title: string } | null => {
    if (!guided || courseDone(requiredCourses[idx])) return null;
    if (idx === nextCourseIdx) return { kind: "next" };
    if (idx > 0 && !courseDone(requiredCourses[idx - 1])) return { kind: "after", title: requiredCourses[idx - 1].title };
    return null;
  };
  const requiredDone = [...requiredStatus.values()].filter((s) => s.completed || s.waived).length;

  // ── The four steps of the path ──
  const coursesDone = !!elig?.course_completion;
  const institutionExempt = !!enrollment.institution_deal?.exam_exempt;
  const examExempt = !!elig?.exam_exempt || institutionExempt;
  const passed = attempts.filter((a) => a.passed).sort((a, b) => +new Date(b.submitted_at ?? 0) - +new Date(a.submitted_at ?? 0))[0];
  const examPassed = !!elig?.exam_passed || !!passed;
  const inProgress = attempts.find((a) => a.status === "in_progress");
  const upcoming = booking?.exam_session?.scheduled_at && new Date(booking.exam_session.scheduled_at).getTime() > Date.now() - 6 * 3600 * 1000 ? booking : null;
  const failedCount = attempts.filter((a) => a.status === "failed").length;
  const attemptsLeft = retake ? Math.max(0, (retake.max_attempts ?? 0) - (retake.attempts_used ?? 0)) : null;
  const examOk = examExempt || examPassed;
  const issued = !!certificate || !!elig?.certificate_issued;
  const feeDue = !!elig && !elig.fee_paid && !elig.fee_waived;

  const s1: StepState = coursesDone ? "done" : "current";
  const s2: StepState = coursesDone || examExempt ? "done" : "locked";
  const s3: StepState = examOk ? "done" : coursesDone ? "current" : "locked";
  const s4: StepState = issued ? "done" : examOk && coursesDone ? "current" : "locked";

  const step1Detail = coursesDone
    ? t("stepCoursesDone")
    : requiredTotal > 0
      ? t("stepCoursesProgress", { done: requiredDone, total: requiredTotal, pct })
      : t("stepContentProgress", { pct });
  const step2Detail = examExempt && !coursesDone ? t("stepEligibilityNotNeeded") : coursesDone ? t("stepEligible") : t("stepEligibilityLocked");
  let step3Detail: string;
  if (examExempt) step3Detail = institutionExempt && enrollment.institution_deal?.institution?.name
    ? t("stepExamExemptBy", { name: enrollment.institution_deal.institution.name })
    : t("stepExamExempt");
  else if (examPassed) step3Detail = passed?.score_percentage != null ? t("stepExamPassedScore", { score: Number(passed.score_percentage) }) : t("stepExamPassed");
  else if (inProgress) step3Detail = t("stepExamInProgress");
  else if (upcoming) step3Detail = t("stepExamBooked", { date: fmtDateTime(upcoming.exam_session.scheduled_at) });
  else if (retake?.exhausted) step3Detail = t("stepExamNoAttempts");
  else if (failedCount > 0 && retake?.needs_payment) step3Detail = t("stepExamRetakeFee");
  else if (failedCount > 0 && attemptsLeft !== null) step3Detail = t("stepExamAttemptsLeft", { count: attemptsLeft });
  else step3Detail = coursesDone ? t("stepExamBook") : t("stepExamLocked");
  let step4Detail: string;
  if (issued) step4Detail = certificate ? t("stepCredentialIssued", { date: fmtDate(certificate.issued_at), number: certificate.certificate_number }) : t("stepCredentialIssuedShort");
  else if (examOk && coursesDone && feeDue) step4Detail = t("stepCredentialFeeDue");
  else if (examOk && coursesDone) step4Detail = t("stepCredentialPending");
  else step4Detail = t("stepCredentialLocked");

  const steps = [
    { state: s1, title: t("stepCourses"), detail: step1Detail },
    { state: s2, title: t("stepEligibility"), detail: step2Detail },
    { state: s3, title: t("stepExam"), detail: step3Detail },
    { state: s4, title: t("stepCredential"), detail: step4Detail },
  ];

  // ── The one next thing to do ──
  let next: { label: string; href: string };
  if (isSuspended) next = { label: t("viewDetails"), href: `/certificates/${certId ?? ""}` };
  else if (issued) next = { label: t("actionViewCredential"), href: "/certificates" };
  else if (inProgress) next = { label: t("actionResumeExam"), href: `/learn/${enrollment.id}/exam` };
  else if (!coursesDone) next = {
    label: pct > 0 ? t("actionContinueLearning") : t("actionStartLearning"),
    // The next course in the recommended order, else wherever they stopped.
    href: nextCourse ? courseHref(nextCourse) : `/learn/${enrollment.id}/continue`,
  };
  else if (!examOk) next = {
    label: upcoming ? t("actionViewBooking") : retake?.needs_payment ? t("actionPayRetake") : t("actionBookExam"),
    href: `/learn/${enrollment.id}/exam`,
  };
  else if (feeDue) next = { label: t("actionPayFee"), href: `/certificates/${certId ?? ""}` };
  else next = { label: t("actionViewProgram"), href: `/learn/${enrollment.id}` };

  const statusText = isSuspended ? t("accessPaused") : issued ? t("statusCertified") : pct >= 100 && coursesDone ? t("statusExamStage") : pct > 0 ? t("pctComplete", { pct }) : t("notStarted");
  const [open, setOpen] = useState(!issued);

  return (
    <article className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden" aria-labelledby={`cert-${enrollment.id}`}>
      {/* Header */}
      <div className="p-6 flex flex-col sm:flex-row sm:items-center gap-5">
        <CertSeal acronym={cert?.acronym} />
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-slate-500 mb-1">
            {t("certificationProgram")}{cert?.acronym ? ` · ${cert.acronym}` : ""}
          </p>
          <h3 id={`cert-${enrollment.id}`} className="font-display font-bold text-navy-900 text-xl leading-snug">{cert?.title}</h3>
          <p className="text-sm text-slate-500 mt-1">
            <span className={cn("font-semibold", isSuspended ? "text-amber-700" : issued ? "text-gold-700" : "text-navy-800")}>{statusText}</span>
            <span className="text-slate-400"> · {t("enrolledOn", { date: fmtDate(enrollment.enrolled_at) })}</span>
            {upcoming && !examOk && <span className="text-slate-400"> · {t("examOn", { date: fmtDateTime(upcoming.exam_session.scheduled_at) })}</span>}
          </p>
          {!isSuspended && !coursesDone && guided && nextCourse && (
            <p className="text-sm text-slate-600 mt-1 truncate">
              <span className="text-gold-700 font-semibold">{t("recommendedNext")}</span>{" "}
              {t("courseOfTotal", { n: nextCourseIdx + 1, total: requiredCourses.length })} · {nextCourse.title}
            </p>
          )}
        </div>
        <Link
          href={next.href}
          className={cn(
            "inline-flex items-center justify-center gap-2 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-gold-500",
            isSuspended ? "bg-amber-600 hover:bg-amber-500" : "bg-navy-900 hover:bg-navy-800",
          )}
        >
          {next.label} <ArrowRight size={15} className="rtl:rotate-180" aria-hidden />
        </Link>
      </div>

      {/* Path to certification */}
      {!isSuspended && (
        <div className="px-6 pb-6">
          <h4 className="sr-only">{t("pathToCertification")}</h4>
          <ol className="grid grid-cols-1 md:grid-cols-4 gap-4 md:gap-0 border-t border-slate-100 pt-5">
            {steps.map((s, i) => (
              <li key={i} className="relative flex md:flex-col gap-3 md:pe-4" aria-current={s.state === "current" ? "step" : undefined}>
                {i < steps.length - 1 && (
                  <span
                    className={cn(
                      "hidden md:block absolute top-3.5 start-7 end-0 h-0.5",
                      s.state === "done" ? "bg-gold-500" : "bg-slate-200",
                    )}
                    aria-hidden
                  />
                )}
                <StepMarker state={s.state} n={i + 1} />
                <div className="min-w-0">
                  <p className={cn("text-sm font-semibold", s.state === "locked" ? "text-slate-400" : "text-navy-900")}>{s.title}</p>
                  <p className={cn("text-xs mt-0.5 leading-relaxed", s.state === "locked" ? "text-slate-400" : "text-slate-600")}>{s.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Requirements checklist */}
      {!isSuspended && (
        <div className="border-t border-slate-100">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="w-full flex items-center justify-between gap-3 px-6 py-4 text-start hover:bg-slate-50/70 transition-colors focus:outline-none focus-visible:bg-slate-50"
          >
            <span>
              <span className="block text-sm font-semibold text-navy-900">{t("requirementsTitle")}</span>
              <span className="block text-xs text-slate-500 mt-0.5">
                {requiredTotal > 0 ? t("requirementsSummary", { done: requiredDone, total: requiredTotal }) : t("mustBeCompleted")}
              </span>
            </span>
            <ChevronDown size={16} className={cn("text-slate-400 transition-transform flex-shrink-0", open && "rotate-180")} aria-hidden />
          </button>

          {open && (
            <div className="px-6 pb-6">
              {requiredCourses.length === 0 ? (
                <p className="text-sm text-slate-500 rounded-xl border border-slate-100 bg-slate-50/80 py-5 text-center">
                  {certCourses.length === 0 ? t("noCoursesLinkedYet") : t("noRequiredCourses")}
                </p>
              ) : (
                <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {requiredCourses.map((course: any, idx: number) => {
                    const prepEnrollment = prepEnrollments.find((e: any) => e.course_id === course.id);
                    const coursePct = prepEnrollment?.progress_percentage ?? 0;
                    const status = requiredStatus.get(course.id);
                    const isDone = status ? status.completed || status.waived : coursePct === 100;
                    const waived = !!status?.waived && !status?.completed;
                    const price = parseFloat(course.price) || 0;
                    const inCart = hasItem(course.id);
                    const actionClass = "flex-shrink-0 inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500";

                    return (
                      <li key={course.id} className="flex items-center gap-4 px-4 py-3.5">
                        <span
                          className={cn(
                            "w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-[11px] font-bold border-2",
                            isDone ? "bg-gold-600 border-gold-600 text-white" : "border-slate-300 text-slate-500",
                          )}
                          aria-hidden
                        >
                          {isDone ? <Check size={12} strokeWidth={3} /> : idx + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-navy-900 leading-snug truncate">{course.title}</p>
                          {(() => {
                            const g = guideFor(idx);
                            if (!g) return null;
                            return g.kind === "next" ? (
                              <span className="inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-gold-50 text-gold-700 border border-gold-200">{t("recommendedNext")}</span>
                            ) : (
                              <span className="block mt-0.5 text-[11px] text-slate-500">{t("bestAfter", { title: g.title })}</span>
                            );
                          })()}
                          <p className="text-xs text-slate-500 mt-0.5">
                            {isDone
                              ? (waived ? t("requirementWaived") : t("requirementDone"))
                              : course.is_free
                                ? t("requirementIncluded")
                                : prepEnrollment
                                  ? t("pctComplete", { pct: coursePct })
                                  : t("requirementNotEnrolled")}
                            {course.module_count > 0 && <span className="text-slate-400"> · {t("moduleCount", { count: course.module_count })}</span>}
                            {parseFloat(course.duration_hours) > 0 && <span className="text-slate-400"> · {t("hoursShort", { h: parseFloat(course.duration_hours) })}</span>}
                          </p>
                        </div>
                        {course.is_free ? (
                          <Link
                            href={resumeLessonByCourse.has(course.id) ? `/learn/${enrollment.id}/lesson/${resumeLessonByCourse.get(course.id)}` : `/learn/${enrollment.id}`}
                            className={cn(actionClass, "border border-slate-200 text-navy-900 hover:border-slate-300")}
                          >
                            {isDone ? t("review") : t("open")}
                          </Link>
                        ) : prepEnrollment ? (
                          <Link
                            href={isDone ? `/learn/course/${prepEnrollment.id}` : `/learn/course/${prepEnrollment.id}/continue`}
                            className={cn(actionClass, "border border-slate-200 text-navy-900 hover:border-slate-300")}
                          >
                            {isDone ? t("review") : coursePct > 0 ? t("continue") : t("start")}
                          </Link>
                        ) : waived ? null : inCart ? (
                          <Link href="/cart" className={cn(actionClass, "border border-navy-200 text-navy-700 hover:bg-navy-50")}>
                            {t("inCart")}
                          </Link>
                        ) : (
                          <button onClick={() => onAddToCart(course)} className={cn(actionClass, "bg-navy-900 hover:bg-navy-800 text-white")}>
                            {price === 0 ? t("enrollFree") : t("buyFor", { price: price.toFixed(0) })}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Optional courses: clearly secondary, never counted above. */}
              {recommendedCourses.length > 0 && (
                <div className="mt-6">
                  <p className="text-sm font-semibold text-navy-900">{t("recommendedCourses")}</p>
                  <p className="text-xs text-slate-500 mb-3">{t("optionalPairsWell")}</p>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                    {recommendedCourses.map((course: any) => {
                      const prepEnrollment = prepEnrollments.find((e: any) => e.course_id === course.id);
                      const price = course.resolved_price ? course.resolved_price.price : parseFloat(course.price) || 0;
                      const inCart = hasItem(course.id);
                      return (
                        <li key={course.id} className="flex items-center gap-4 px-4 py-3">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-navy-900 truncate">{course.title}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {t("optional")}
                              {!prepEnrollment && <span className="text-slate-400"> · {price === 0 ? t("free") : `${course.resolved_price?.symbol ?? "$"}${price.toFixed(0)}`}</span>}
                            </p>
                          </div>
                          {prepEnrollment ? (
                            <Link href={`/learn/course/${prepEnrollment.id}`} className="text-xs font-semibold text-navy-900 hover:underline">{t("open")}</Link>
                          ) : inCart ? (
                            <Link href="/cart" className="text-xs font-semibold text-navy-700 hover:underline">{t("inCart")}</Link>
                          ) : (
                            <button onClick={() => onAddToCart(course)} className="text-xs font-semibold text-navy-900 hover:underline">{t("addToCart")}</button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

// ─── Standalone prep course banner ───────────────────────────────────────────

function PrepCourseBanner({ enrollment }: { enrollment: any }) {
  const pct = enrollment.progress_percentage ?? 0;

  return (
    <Link
      href={pct >= 100 ? `/learn/course/${enrollment.id}` : `/learn/course/${enrollment.id}/continue`}
      className="flex items-center gap-4 px-5 py-4 rounded-2xl border border-slate-200 bg-white shadow-sm hover:shadow-md hover:border-slate-300 transition-all group"
    >
      <div className="w-12 h-12 rounded-xl flex-shrink-0 bg-gold-50 ring-4 ring-gold-100/60 flex items-center justify-center">
        <GraduationCap size={20} className="text-gold-700" />
      </div>
      <div className="flex-1 min-w-0">
        {enrollment.cert_acronym && (
          <p className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1">{enrollment.cert_acronym}</p>
        )}
        <p className="font-display font-bold text-navy-900 text-[15px] leading-snug truncate mb-2">{enrollment.title}</p>
        <div className="flex items-center gap-2">
          <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-gold-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-[10px] font-semibold text-slate-400 flex-shrink-0">{pct}%</span>
        </div>
      </div>
      <div className="flex-shrink-0 w-7 h-7 rounded-lg bg-slate-100 group-hover:bg-navy-900 flex items-center justify-center transition-all">
        <ArrowRight size={14} className="text-slate-400 group-hover:text-white transition-colors" />
      </div>
    </Link>
  );
}

// ─── Catalog course card ──────────────────────────────────────────────────────

const CATALOG_GRADIENTS = [
  { a: "#f0ebe8", b: "#e0d5cf" },
  { a: "#e8eef7", b: "#d0dcf0" },
  { a: "#f0ece8", b: "#e0d8cf" },
  { a: "#e8f3ee", b: "#d0e8da" },
  { a: "#f3e8ee", b: "#e8d0da" },
  { a: "#eae8f3", b: "#d8d0e8" },
];

function CatalogCourseCard({
  course, index, isEnrolled, enrollmentId, onAddToCart, inCart, memberDiscount,
}: {
  course: any; index: number; isEnrolled: boolean;
  enrollmentId?: string;
  onAddToCart: () => void; inCart: boolean;
  memberDiscount: { percentage: number; certification: { acronym: string } | null };
}) {
  const t = useTranslations("MyLearning");
  const resolved: ResolvedPrice | undefined = course.resolved_price;
  const price = resolved ? resolved.price : parseFloat(course.price) || 0;
  const currencySymbol = resolved?.symbol ?? "$";
  const pct = memberDiscount.percentage;
  const finalPrice = pct > 0 ? Math.max(0, Math.round(price * (1 - pct / 100) * 100) / 100) : price;
  const marketingUrl = process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca";
  const g = CATALOG_GRADIENTS[index % CATALOG_GRADIENTS.length];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col shadow-sm hover:shadow-md transition-all duration-200 group">
      <div
        className="relative h-28 flex flex-col justify-end p-4 overflow-hidden"
        style={{ background: `linear-gradient(140deg, ${g.a} 0%, ${g.b} 100%)` }}
      >
        {isEnrolled && (
          <div className="absolute top-3 right-3">
            <span className="bg-white/95 text-emerald-700 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
              <CheckCircle size={9} /> {t("enrolled")}
            </span>
          </div>
        )}
        {course.cert_acronym && (
          <p className="text-[9px] font-black tracking-widest text-slate-500/60 uppercase mb-0.5">{course.cert_acronym}</p>
        )}
        <p className="font-display font-black text-slate-700 text-lg leading-tight line-clamp-1">{course.title}</p>
      </div>

      <div className="p-4 flex flex-col flex-1">
        <div className="flex items-center gap-1.5 mb-2.5 flex-wrap">
          {course.level && (
            <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded-md capitalize", LEVEL_COLOR[course.level] ?? "bg-slate-100 text-slate-600")}>
              {course.level}
            </span>
          )}
          {course.module_count > 0 && (
            <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
              <Layers size={9} /> {course.module_count}
            </span>
          )}
          {parseFloat(course.duration_hours) > 0 && (
            <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
              <Clock size={9} /> {course.duration_hours}h
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 leading-relaxed flex-1 line-clamp-2 mb-3">
          {course.description || course.subtitle || ""}
        </p>
        {pct > 0 && (
          <span className="inline-flex items-center gap-1 mb-2 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full w-fit">
            <Sparkles size={9} /> {t("memberPriceOff", { pct })}
          </span>
        )}
        <div className="flex items-center justify-between pt-3 border-t border-slate-100">
          <span className="font-black text-navy-900 text-sm flex items-center gap-1.5">
            {pct > 0 && <span className="text-slate-400 font-semibold text-xs line-through">{currencySymbol}{price.toFixed(2)}</span>}
            {finalPrice === 0 ? t("free") : `${currencySymbol}${finalPrice.toFixed(2)}`}
          </span>
          {isEnrolled ? (
            <Link
              href={`/learn/course/${enrollmentId}/continue`}
              className="inline-flex items-center gap-1 text-xs text-emerald-600 font-semibold hover:text-emerald-700 transition-colors"
            >
              {t("continue")} <ArrowRight size={11} />
            </Link>
          ) : (
            <div className="flex items-center gap-1.5">
              {!inCart ? (
                <button onClick={onAddToCart}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:border-navy-300 hover:text-navy-700 transition-colors">
                  <ShoppingCart size={12} />
                </button>
              ) : (
                <Link href="/cart"
                  className="p-1.5 rounded-lg border border-navy-200 text-navy-600 hover:text-navy-800 transition-colors">
                  <ShoppingCart size={12} />
                </Link>
              )}
              <a
                href={course.slug ? `${marketingUrl}/courses/${course.slug}` : `${marketingUrl}/courses`}
                target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1 bg-navy-900 hover:bg-navy-700 text-white text-xs font-semibold px-3 py-1.5 rounded-xl transition-colors"
              >
                {t("view")} <ExternalLink size={10} />
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function MyCoursesPage() {
  const t = useTranslations("MyLearning");
  const token = useAuthStore((s) => s.accessToken)!;
  const { addItem, hasItem, items } = useCartStore();
  const [tab, setTab] = useState<"active" | "completed">("active");
  const [certFilter, setCertFilter] = useState<string | null>(null);
  const currency = useCurrencyStore((s) => s.currency);
  const initCurrencies = useCurrencyStore((s) => s.init);

  useEffect(() => { initCurrencies(); }, [initCurrencies]);

  const { data, isLoading } = useSWR(
    token ? ["/enrollments/my", token] : null,
    ([url, t]) => fetcher(url, t)
  );
  const { data: prepRaw, isLoading: loadingPrep } = useSWR(
    token ? ["/prep-courses/my/enrollments", token] : null,
    ([url, t]) => authFetcher(url, t)
  );
  const { data: allCoursesRaw } = useSWR(
    token ? ["/prep-courses/my/all-courses", token] : null,
    ([url, t]) => authFetcher(url, t)
  );
  const { data: catalogRaw, isLoading: loadingCatalog } = useSWR(
    `/prep-courses?currency=${currency}`,
    publicFetcher
  );
  const { data: myCertificatesRaw } = useSWR(
    token ? ["/certificates/my", token] : null,
    ([url, t]) => authFetcher(url, t)
  );
  const certificateByEnrollment = new Map<string, any>(
    (Array.isArray(myCertificatesRaw) ? myCertificatesRaw : [])
      .filter((c: any) => c.status !== "revoked")
      .map((c: any) => [c.enrollment_id, c]),
  );
  const { data: memberDiscountRaw } = useSWR(
    token ? ["/prep-courses/my/member-discount", token] : null,
    ([url, t]) => authFetcher(url, t)
  );
  const memberDiscount: { percentage: number; certification: { acronym: string } | null } =
    memberDiscountRaw ?? { percentage: 0, certification: null };

  const all: any[] = data?.data ?? data ?? [];
  // Suspended enrollments (e.g. an org removed this person mid-course) sit in
  // the "active" tab too — otherwise they'd just vanish with no explanation.
  // CertProgramCard renders them with a distinct "Access paused" state.
  const active = all.filter((e: any) => e.status === "active" || e.status === "suspended");
  const completed = all.filter((e: any) => e.status === "completed");
  const shown = tab === "active" ? active : completed;
  const prepEnrollments: any[] = Array.isArray(prepRaw) ? prepRaw : [];
  const prepPreview = prepEnrollments.slice(0, 3);
  const catalog: any[] = Array.isArray(catalogRaw) ? catalogRaw : [];

  // course_id -> lesson to resume at, for free required courses bundled into
  // a certification — lets "Included — Go to Course" open the course itself
  // instead of the certification's general overview page.
  const allCourses: any[] = Array.isArray(allCoursesRaw) ? allCoursesRaw : [];
  const resumeLessonByCourse = new Map<string, string>();
  for (const c of allCourses) {
    if (c.source === "certification" && c.resume_lesson_id) resumeLessonByCourse.set(c.course_id, c.resume_lesson_id);
  }

  const certFilters: { id: string; acronym: string; title: string }[] = [];
  const seenCertIds = new Set<string>();
  for (const c of catalog) {
    if (c.certification_id && !seenCertIds.has(c.certification_id)) {
      seenCertIds.add(c.certification_id);
      certFilters.push({ id: c.certification_id, acronym: c.cert_acronym ?? c.certification_id, title: c.cert_title ?? "" });
    }
  }

  const filteredCatalog = certFilter
    ? catalog.filter((c: any) => c.certification_id === certFilter)
    : catalog;

  async function handleAddToCart(course: any) {
    // Same price resolution as CourseCard's own display — otherwise the
    // card could show a member-discounted price while this added the raw
    // one to the cart's optimistic local state (the server always
    // recomputes the real charge independently, so this was a display
    // mismatch, not a wrong charge — but still confusing before the /cart
    // refetch overwrites it).
    const resolved = course.resolved_price;
    const basePrice = resolved ? resolved.price : parseFloat(course.price) || 0;
    const pct = memberDiscount.percentage;
    const price = pct > 0 ? Math.max(0, Math.round(basePrice * (1 - pct / 100) * 100) / 100) : basePrice;
    const ok = await addItem({
      id: course.id, type: "course", course_id: course.id,
      title: course.title, subtitle: course.subtitle, price,
      thumbnail_url: course.thumbnail_url ?? undefined,
      level: course.level, cert_acronym: course.cert_acronym ?? undefined,
    });
    if (ok) toast.success(price === 0
      ? t("addedGoToCartFree", { title: course.title })
      : t("addedToCart", { title: course.title })
    );
  }

  const activeSummary = [
    active.length > 0 && t("certificationCount", { count: active.length }),
    prepEnrollments.length > 0 && t("standaloneCourseCount", { count: prepEnrollments.length }),
  ].filter(Boolean).join(" · ");

  return (
    <div className="min-h-screen bg-[#f7f8fa]">
      <div className="max-w-4xl mx-auto px-6 py-10">

        {/* ── Header ── */}
        <div className="flex items-start justify-between mb-10">
          <div>
            <h1 className="text-3xl font-display font-black text-navy-900 tracking-tight">{t("myLearning")}</h1>
            <p className="text-sm text-slate-400 mt-1">
              {activeSummary || t("startJourneyBelow")}
            </p>
          </div>
          {items.length > 0 && (
            <Link
              href="/cart"
              className="inline-flex items-center gap-2 bg-navy-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl hover:bg-navy-700 transition-colors shadow-sm"
            >
              <ShoppingCart size={13} /> {t("cartCount", { count: items.length })}
            </Link>
          )}
        </div>

        {/* ── Certification Programs ── */}
        <section className="mb-12">
          <div className="flex items-center justify-between mb-4">
            <SectionLabel>{t("certificationPrograms")}</SectionLabel>
            <div role="tablist" aria-label={t("certificationPrograms")} className="flex gap-1 bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
              {(["active", "completed"] as const).map((key) => {
                const count = key === "active" ? active.length : completed.length;
                return (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={cn(
                      "px-3 py-1.5 text-xs font-semibold rounded-lg transition-all capitalize focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500",
                      tab === key
                        ? "bg-navy-900 text-white shadow-sm"
                        : "text-slate-400 hover:text-slate-700"
                    )}
                  >
                    {key === "active" ? t("tabActive") : t("tabCompleted")}{count > 0 && <span className="ms-1 opacity-70">({count})</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {isLoading ? (
            <div className="space-y-3">
              {[1, 2].map(i => (
                <div key={i} className="rounded-2xl bg-white border border-slate-200 p-6 flex items-center gap-5 animate-pulse h-[220px]">
                  <div className="w-16 h-16 rounded-full bg-slate-200 flex-shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 bg-slate-200 rounded w-24" />
                    <div className="h-4 bg-slate-200 rounded w-48" />
                    <div className="h-1.5 bg-slate-200 rounded-full w-full" />
                  </div>
                  <div className="flex-shrink-0 w-7 h-7 rounded-lg bg-slate-200" />
                </div>
              ))}
            </div>
          ) : shown.length === 0 ? (
            <div className="py-14 text-center border border-dashed border-slate-200 rounded-2xl bg-white">
              <Trophy size={32} className="mx-auto mb-3 text-slate-300" />
              <p className="font-semibold text-slate-500 text-sm mb-1">
                {tab === "active" ? t("noActivePrograms") : t("noCompletedCertifications")}
              </p>
              <p className="text-xs text-slate-400">
                {tab === "active"
                  ? t("enrollToGetStarted")
                  : t("completeToSeeHere")}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {shown.map((e: any) => (
                <CertProgramCard
                  key={e.id}
                  enrollment={e}
                  certificate={certificateByEnrollment.get(e.id) ?? null}
                  prepEnrollments={prepEnrollments}
                  onAddToCart={handleAddToCart}
                  hasItem={hasItem}
                  resumeLessonByCourse={resumeLessonByCourse}
                />
              ))}
            </div>
          )}
        </section>

        {/* ── Standalone Courses ── */}
        {(loadingPrep || prepEnrollments.length > 0) && (
          <section className="mb-10">
            <div className="flex items-center justify-between mb-4">
              <SectionLabel>{t("standaloneCourses")}</SectionLabel>
              {!loadingPrep && prepEnrollments.length > 0 && (
                <Link
                  href="/learn/my-courses"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-navy-700 hover:text-navy-900 transition-colors"
                >
                  {t("viewAllCount", { count: prepEnrollments.length })} <ArrowRight size={11} />
                </Link>
              )}
            </div>
            {loadingPrep ? (
              <div className="space-y-3">
                {[1, 2].map(i => <div key={i} className="h-[76px] rounded-2xl animate-pulse bg-slate-200" />)}
              </div>
            ) : (
              <div className="space-y-3">
                {prepPreview.map((e: any) => (
                  <PrepCourseBanner key={e.id} enrollment={e} />
                ))}
              </div>
            )}
          </section>
        )}

        {/* ── Browse Courses ── */}
        <section>
          <div className="mb-5">
            <SectionLabel>{t("browseCourses")}</SectionLabel>
            <p className="text-xs text-slate-400 -mt-2">{t("standalonePrepCourses")}</p>
          </div>

          {certFilters.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap mb-5">
              <button
                onClick={() => setCertFilter(null)}
                className={cn(
                  "px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors",
                  certFilter === null
                    ? "bg-navy-900 text-white border-navy-900"
                    : "bg-white text-slate-600 border-slate-200 hover:border-navy-300 hover:text-navy-700"
                )}
              >
                {t("all")}
              </button>
              {certFilters.map((cf) => (
                <button
                  key={cf.id}
                  onClick={() => setCertFilter(certFilter === cf.id ? null : cf.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors",
                    certFilter === cf.id
                      ? "bg-navy-900 text-white border-navy-900"
                      : "bg-white text-slate-600 border-slate-200 hover:border-navy-300 hover:text-navy-700"
                  )}
                >
                  {cf.acronym}
                  {cf.title && <span className="ml-1 opacity-60 font-normal hidden sm:inline">· {cf.title}</span>}
                </button>
              ))}
            </div>
          )}

          {loadingCatalog ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map(i => <div key={i} className="h-64 rounded-2xl animate-pulse bg-slate-200" />)}
            </div>
          ) : filteredCatalog.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-2xl bg-white">
              <BookOpen size={28} className="mx-auto mb-3 text-slate-300" />
              <p className="text-slate-500 font-semibold text-sm">
                {catalog.length === 0 ? t("noCoursesAvailable") : t("noCoursesMatchFilter")}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCatalog.map((course: any, i: number) => {
                const directEnrollment = prepEnrollments.find((e: any) => e.course_id === course.id);
                return (
                  <CatalogCourseCard
                    key={course.id}
                    course={course}
                    index={i}
                    isEnrolled={!!directEnrollment}
                    enrollmentId={directEnrollment?.id}
                    onAddToCart={() => handleAddToCart(course)}
                    inCart={hasItem(course.id)}
                    memberDiscount={memberDiscount}
                  />
                );
              })}
            </div>
          )}
        </section>

      </div>
    </div>
  );
}
