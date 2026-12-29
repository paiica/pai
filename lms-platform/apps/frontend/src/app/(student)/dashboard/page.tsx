"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { useTranslations } from "next-intl";
import {
  ArrowRight, Play, ChevronRight,
  Clock, CheckCircle2, GraduationCap, LayoutDashboard, Mail, Crown, AlertCircle, RefreshCw,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const CERT_ACCENTS = [
  { badge: "from-amber-400 via-orange-400 to-rose-400",    ring: "ring-amber-300/50"   },
  { badge: "from-blue-500 via-indigo-500 to-violet-500",   ring: "ring-blue-300/50"    },
  { badge: "from-violet-500 via-purple-500 to-fuchsia-500",ring: "ring-violet-300/50"  },
  { badge: "from-emerald-400 via-teal-500 to-cyan-500",    ring: "ring-emerald-300/50" },
  { badge: "from-rose-500 via-pink-500 to-fuchsia-400",    ring: "ring-rose-300/50"    },
];

function accentForAcronym(acronym: string) {
  const idx = (acronym ?? "").split("").reduce((s, c) => s + c.charCodeAt(0), 0) % CERT_ACCENTS.length;
  return CERT_ACCENTS[idx];
}

function AcronymBadge({ acronym, dark = false }: { acronym: string; dark?: boolean }) {
  const accent = accentForAcronym(acronym);
  const words = (acronym ?? "—").split(/\s+/);
  const charCount = (acronym ?? "").replace(/\s/g, "").length;
  const textSize = charCount <= 4 ? "text-[11px]" : "text-[9px]";

  if (dark) {
    return (
      <div className="flex-shrink-0 border-2 border-white/30 rounded-lg px-3 py-1.5">
        <span className="text-white font-display font-black text-sm tracking-wide">{acronym}</span>
      </div>
    );
  }

  return (
    <div className={cn(
      "w-14 h-14 rounded-xl flex-shrink-0 flex flex-col items-center justify-center ring-[3px] gap-0.5 relative overflow-hidden shadow-md",
      `bg-gradient-to-br ${accent.badge}`, accent.ring
    )}>
      <div className="absolute inset-0 bg-gradient-to-br from-white/30 via-white/5 to-transparent pointer-events-none" />
      <div className="absolute bottom-0 inset-x-0 h-1/3 bg-black/10 pointer-events-none" />
      {words.map((w, i) => (
        <span key={i} className={cn("relative font-black text-white tracking-widest leading-none uppercase drop-shadow", textSize)}>
          {w}
        </span>
      ))}
    </div>
  );
}

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data);
}

function getInitials(first: string, last: string) {
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

// ─── Cert status card (dark) ──────────────────────────────────────────────────

function CertCard({ enrollment, certificate }: { enrollment: any; certificate: any }) {
  const t = useTranslations("Dashboard");
  const cert = enrollment.certification;
  const pct = enrollment.progress_percentage ?? 0;
  const isCompleted = pct === 100;
  const hasCert = !!certificate;

  let statusLabel = t("percentComplete", { pct });
  let statusColor = "bg-white/10 text-white/70";
  let body = t("throughCourseMaterial", { pct });
  let ctaLabel = pct > 0 ? t("continueLearning") : t("startLearning");
  // Straight into the lesson they stopped at (the course overview once
  // every lesson is done); see app/(player)/learn/[enrollmentId]/continue.
  let ctaHref = `/learn/${enrollment.id}/continue`;

  if (hasCert) {
    statusLabel = t("certifiedCheck");
    statusColor = "bg-gold-500/20 text-gold-300";
    body = t("certificateExpiresAt", {
      number: certificate.certificate_number,
      date: new Date(certificate.expires_at).toLocaleDateString("en-CA", { year: "numeric", month: "short" }),
    });
    ctaLabel = t("viewCertificate");
    ctaHref = "/certificates";
  } else if (enrollment.status === "suspended") {
    // Most commonly: an organization removed this person from its roster
    // mid-course. Nothing was deleted — route to the cert detail page,
    // which has the full "paused" explanation + pay-to-reactivate flow.
    statusLabel = t("accessPaused");
    statusColor = "bg-amber-500/20 text-amber-300";
    body = t("pausedAtPct", { pct });
    ctaLabel = t("viewDetails");
    ctaHref = `/certificates/${cert?.id ?? ""}`;
  } else if (isCompleted) {
    statusLabel = t("courseComplete");
    statusColor = "bg-emerald-500/20 text-emerald-300";
    body = t("allLessonsComplete");
    ctaLabel = t("takeExam");
  }

  return (
    <div className="rounded-2xl bg-navy-900 p-5 flex items-center justify-between gap-4 group hover:bg-navy-800 transition-colors">
      <div className="flex items-center gap-4 flex-1 min-w-0">
        <AcronymBadge acronym={cert?.acronym ?? "—"} dark />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className={cn("text-[11px] font-semibold px-2.5 py-0.5 rounded-full flex items-center gap-1", statusColor)}>
              {hasCert || isCompleted ? <CheckCircle2 size={10} /> : <Clock size={10} />}
              {statusLabel}
            </span>
            {!hasCert && enrollment.exam_exempt && (
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300">
                Exam Exempt
              </span>
            )}
            {!hasCert && enrollment.certification_fee_waived && (
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300">
                Fee Waived
              </span>
            )}
          </div>
          <p className="text-white/50 text-xs truncate">{body}</p>
          {/* Progress bar */}
          {!hasCert && (
            <div className="mt-2.5 h-1 bg-white/10 rounded-full overflow-hidden w-48 max-w-full">
              <div
                className={cn("h-full rounded-full transition-all", isCompleted ? "bg-emerald-400" : "bg-gold-400")}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>
      </div>

      <Link
        href={ctaHref}
        className="flex-shrink-0 w-9 h-9 rounded-full bg-white/10 hover:bg-gold-500 flex items-center justify-center transition-colors"
      >
        <ChevronRight size={16} className="text-white" />
      </Link>
    </div>
  );
}

// ─── Learning card ────────────────────────────────────────────────────────────

function LearningCard({ enrollment }: { enrollment: any }) {
  const t = useTranslations("Dashboard");
  const cert = enrollment.certification;
  const pct = enrollment.progress_percentage ?? 0;

  return (
    <Link
      href={`/learn/${enrollment.id}/continue`}
      target="_blank"
      rel="noopener noreferrer"
      className="card p-5 flex gap-4 hover:shadow-md transition-shadow group"
    >
      <AcronymBadge acronym={cert?.acronym ?? "—"} />

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className={cn(
            "text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide",
            pct === 0 ? "bg-slate-100 text-slate-500" :
            pct === 100 ? "bg-emerald-100 text-emerald-700" :
            "bg-gold-50 text-gold-700"
          )}>
            {pct === 0 ? t("notStarted") : pct === 100 ? t("complete") : t("inProgress")}
          </span>
        </div>
        <p className="font-semibold text-navy-900 text-sm truncate">{cert?.title}</p>
        <p className="text-xs text-slate-400 mt-0.5">{t("weekProgram", { acronym: cert?.acronym, weeks: cert?.duration_weeks })}</p>

        <div className="flex items-center gap-2 mt-2">
          <div className="flex-1 h-1 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-navy-500 rounded-full" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-[10px] text-slate-400 flex-shrink-0">{pct}%</span>
        </div>
      </div>

      <div className="flex-shrink-0 self-center">
        <div className="flex items-center gap-1.5 bg-navy-900 text-white text-xs font-semibold px-3 py-1.5 rounded-lg group-hover:bg-navy-700 transition-colors">
          {pct > 0 ? <><Play size={11} className="fill-white" /> {t("continue")}</> : <><Play size={11} className="fill-white" /> {t("start")}</>}
        </div>
      </div>
    </Link>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export default function StudentDashboard() {
  const t = useTranslations("Dashboard");
  const router = useRouter();
  const { user, accessToken, _hasHydrated } = useAuthStore();

  useEffect(() => {
    if (!_hasHydrated) return;
    if (!accessToken) router.push("/login");
  }, [_hasHydrated, accessToken, router]);

  const { data: enrollments, isLoading, error: enrollmentsError, mutate: mutateEnrollments } = useSWR(
    accessToken ? ["/enrollments/my", accessToken] : null,
    ([url, t]) => fetcher(url, t)
  );
  const { data: certificates } = useSWR(
    accessToken ? ["/certificates/my", accessToken] : null,
    ([url, t]) => fetcher(url, t)
  );

  const allEnrollments: any[] = enrollments?.data ?? enrollments ?? [];
  const allCerts: any[] = certificates?.data ?? certificates ?? [];

  const certByEnrollmentId = allCerts.reduce((acc: Record<string, any>, c: any) => {
    if (c.status !== "revoked") acc[c.enrollment_id] = c;
    return acc;
  }, {});

  const { data: profileData } = useSWR(
    accessToken ? ["/users/me/profile", accessToken] : null,
    ([url, t]) => fetcher(url, t),
  );
  const { data: invitations } = useSWR(
    accessToken ? ["/me/course-invitations", accessToken] : null,
    ([url, t]) => fetcher(url, t),
  );
  const pendingInvitations: any[] = (invitations ?? []).filter((i: any) => i.status === "pending");

  // Same list as My Courses (standalone + bundled with a certification),
  // for the Courses half of the stats strip.
  const { data: myCourses } = useSWR(
    accessToken ? ["/prep-courses/my/all-courses", accessToken] : null,
    ([url, t]) => fetcher(url, t),
  );
  const allCourses: any[] = Array.isArray(myCourses) ? myCourses : [];

  const { data: membership } = useSWR(
    accessToken ? ["/memberships/me", accessToken] : null,
    ([url, t]) => fetcher(url, t),
  );
  const hasActiveMembership = membership && membership.is_effectively_active;

  const profile = profileData?.profile ?? profileData;
  const paiId   = profile?.pai_id ?? null;

  const firstName = profile?.first_name || user?.profile?.first_name || "";
  const lastName  = profile?.last_name  || user?.profile?.last_name  || "";
  const initials  = getInitials(firstName, lastName) || "U";
  const displayName = `${firstName} ${lastName}`.trim() || user?.email || "";

  // Profile completeness
  const profileFields = [
    firstName, lastName, user?.email,
    profile?.phone, profile?.country, profile?.date_of_birth,
    profile?.career_status, profile?.job_title,
    ...(Array.isArray(profile?.education_entries) && profile.education_entries.length > 0 ? ["edu"] : []),
    profile?.resume_url,
  ];
  const profilePct = Math.round((profileFields.filter(Boolean).length / profileFields.length) * 100);

  // SVG ring for avatar
  const ringR = 32;
  const ringCircumference = 2 * Math.PI * ringR;
  const ringOffset = ringCircumference - (profilePct / 100) * ringCircumference;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t("goodMorning") : hour < 17 ? t("goodAfternoon") : t("goodEvening");

  return (
    <div className="min-h-screen bg-[#f7f8fa]">

      {/* ── Hero banner ─────────────────────────────────────────────────────── */}
      <div className="bg-gradient-to-br from-navy-900 via-navy-800 to-[#2d1b69] px-6 lg:px-12 pt-10 pb-0">
        <h2 className="text-white font-display font-black text-3xl mb-8">
          {greeting}, {firstName || t("there")}!
        </h2>

        <div className="flex items-end justify-between flex-wrap gap-6 pb-8" data-tour="dash-profile">
          {/* Avatar + info */}
          <div className="flex items-center gap-6">
            {/* Avatar with ring */}
            <div className="relative flex-shrink-0">
              <svg width="80" height="80" className="-rotate-90">
                <circle cx="40" cy="40" r={ringR} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="4" />
                <circle
                  cx="40" cy="40" r={ringR}
                  fill="none" stroke="#F5A623" strokeWidth="4"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-14 h-14 rounded-full bg-navy-700 flex items-center justify-center overflow-hidden">
                  {user?.profile?.avatar_url || profile?.avatar_url ? (
                    <img src={user?.profile?.avatar_url || profile?.avatar_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-lg font-black text-white">{initials}</span>
                  )}
                </div>
              </div>
              <Link
                href="/profile"
                className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[9px] font-bold bg-white text-navy-700 px-2 py-0.5 rounded-full shadow whitespace-nowrap"
              >
                {t("edit")}
              </Link>
            </div>

            <div>
              <h1 className="text-white font-display font-black text-xl leading-tight">{displayName}</h1>
              <p className="text-white/50 text-xs mt-0.5">{t("percentComplete", { pct: profilePct })}</p>
            </div>

            {/* Account details */}
            {paiId && (
              <div className="hidden md:block border-l border-white/10 pl-6 ml-2">
                <p className="text-white/40 text-[10px] font-semibold uppercase tracking-widest mb-0.5">{t("accountDetails")}</p>
                <p className="text-white/80 text-sm font-medium">{t("paiId")}: <span className="font-bold text-white">{paiId}</span></p>
              </div>
            )}
          </div>

          {/* CTA */}
          <Link
            href="/profile"
            className="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors border border-white/20 mb-8"
          >
            {t("completeAccount")} <ArrowRight size={14} />
          </Link>
        </div>

        {/* Stats strip — two labelled groups so each number says what it
            counts: certifications (enrolled → studying → lessons finished →
            certified) and courses. Each number also has a hover hint. */}
        <div className="flex flex-wrap items-start gap-x-10 gap-y-5 pt-5 pb-5 border-t border-white/10">
          {[
            {
              heading: t("statsCertifications"),
              href: "/certificates",
              items: [
                { key: "enrolled", label: t("statEnrolled"), hint: t("statEnrolledHint"), value: allEnrollments.length },
                { key: "studying", label: t("statStudying"), hint: t("statStudyingHint"), value: allEnrollments.filter((e: any) => e.status === "active").length },
                { key: "finished", label: t("statLessonsFinished"), hint: t("statLessonsFinishedHint"), value: allEnrollments.filter((e: any) => e.status === "completed").length },
                { key: "certified", label: t("statCertified"), hint: t("statCertifiedHint"), value: allCerts.filter((c: any) => c.status !== "revoked").length },
              ],
            },
            {
              heading: t("statsCourses"),
              href: "/learn/my-courses",
              items: [
                { key: "courses", label: t("statCourses"), hint: t("statCoursesHint"), value: allCourses.length },
                { key: "coursesDone", label: t("statCoursesCompleted"), hint: t("statCoursesCompletedHint"), value: allCourses.filter((c: any) => !!c.completed_at).length },
              ],
            },
          ].map((group) => (
            <div key={group.heading}>
              <Link href={group.href} className="block text-white/50 hover:text-white/80 text-[10px] font-bold uppercase tracking-widest mb-2 transition-colors">
                {group.heading}
              </Link>
              <div className="flex items-start gap-6 sm:gap-8">
                {group.items.map(({ key, label, hint, value }) => (
                  <div key={key} title={hint} className="cursor-help">
                    <div className="text-white font-black text-2xl">{value}</div>
                    <div className="text-white/60 text-xs">{label}</div>
                    <span className="sr-only">{hint}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Content ─────────────────────────────────────────────────────────── */}
      <div className="max-w-3xl mx-auto px-6 py-10 space-y-10">

        {/* Pending course invitations */}
        {pendingInvitations.length > 0 && (
          <Link
            href="/invitations"
            className="flex items-center gap-4 rounded-2xl bg-gold-50 border border-gold-200 p-5 hover:bg-gold-100 transition-colors"
          >
            <div className="w-11 h-11 rounded-xl bg-gold-500 text-white flex items-center justify-center flex-shrink-0">
              <Mail size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-navy-900">
                {t("pendingInvitations", { count: pendingInvitations.length })}
              </p>
              <p className="text-sm text-slate-500">{t("tapToReview")}</p>
            </div>
            <ChevronRight size={18} className="text-navy-400 flex-shrink-0" />
          </Link>
        )}

        {/* Your Certifications */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-black text-navy-900 text-lg">{t("yourCertifications")}</h2>
            <Link href="/learn" className="text-xs font-semibold text-navy-600 hover:text-navy-800 flex items-center gap-1">
              {t("viewAll")} <ChevronRight size={13} />
            </Link>
          </div>

          {isLoading ? (
            <div className="space-y-3">
              {[1, 2].map(i => <div key={i} className="h-20 rounded-2xl animate-pulse bg-slate-200" />)}
            </div>
          ) : enrollmentsError ? (
            <div className="rounded-2xl bg-navy-900 p-8 text-center">
              <AlertCircle size={36} className="mx-auto mb-3 text-red-400" />
              <p className="text-white font-semibold mb-1">{t("couldNotLoadCertifications")}</p>
              <p className="text-white/40 text-sm mb-5">{t("couldNotLoadBody")}</p>
              <button
                onClick={() => mutateEnrollments()}
                className="inline-flex items-center gap-2 bg-gold-500 hover:bg-gold-400 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors"
              >
                <RefreshCw size={14} /> {t("retry")}
              </button>
            </div>
          ) : allEnrollments.length === 0 ? (
            <div className="rounded-2xl bg-navy-900 p-8 text-center">
              <GraduationCap size={36} className="mx-auto mb-3 text-white/30" />
              <p className="text-white font-semibold mb-1">{t("noCertificationsYet")}</p>
              <p className="text-white/40 text-sm mb-5">{t("applyToGetStarted")}</p>
              <a
                href={`${process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca"}/certifications`}
                className="inline-flex items-center gap-2 bg-gold-500 hover:bg-gold-400 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors"
              >
                {t("browseCertifications")} <ArrowRight size={14} />
              </a>
            </div>
          ) : (
            <div className="space-y-3">
              {allEnrollments.map((e: any) => (
                <CertCard key={e.id} enrollment={e} certificate={certByEnrollmentId[e.id] ?? null} />
              ))}
            </div>
          )}
        </section>

        {/* Your Learning */}
        {allEnrollments.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display font-black text-navy-900 text-lg">{t("yourLearning")}</h2>
              <Link href="/learn" className="text-xs font-semibold text-navy-600 hover:text-navy-800 flex items-center gap-1">
                {t("viewAll")} <ChevronRight size={13} />
              </Link>
            </div>
            <div className="space-y-3">
              {allEnrollments.map((e: any) => (
                <LearningCard key={e.id} enrollment={e} />
              ))}
            </div>
          </section>
        )}

        {/* PAII Membership */}
        <section>
          {hasActiveMembership ? (
            <Link href="/membership" className="block card p-5 border-teal-200 bg-teal-50/40 hover:bg-teal-50 transition-colors">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Crown size={20} className="text-amber-400 flex-shrink-0" />
                  <div>
                    <p className="font-display font-bold text-navy-900 text-sm">My PAII Membership — {membership.plan.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">View your benefits, discounts, and digital credential</p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-slate-400" />
              </div>
            </Link>
          ) : (
            <Link href="/membership" className="block card p-6 bg-gradient-to-br from-navy-900 via-navy-800 to-[#2d1b69] text-white hover:opacity-95 transition-opacity">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <p className="font-display font-black text-lg flex items-center gap-2"><Crown size={18} className="text-amber-300" /> Become a PAII Member</p>
                  <p className="text-sm text-white/70 mt-1 max-w-lg">Take your AI journey further — unlock exclusive learning opportunities, professional benefits, special discounts, and a growing community of AI professionals.</p>
                </div>
                <span className="btn-primary !bg-white !text-navy-900 flex-shrink-0">Explore Membership <ArrowRight size={14} /></span>
              </div>
            </Link>
          )}
        </section>

        {/* Quick links */}
        {allEnrollments.length > 0 && (
          <section>
            <h2 className="font-display font-black text-navy-900 text-lg mb-4">{t("quickAccess")}</h2>
            <div className="grid grid-cols-2 gap-3">
              {[
                { href: "/student/grades", label: t("grades"), icon: CheckCircle2, desc: t("quizAssignmentScores") },
                { href: "/certificates", label: t("certificatesLabel"), icon: LayoutDashboard, desc: t("earnedCredentials") },
                { href: "/profile", label: t("myProfile"), icon: GraduationCap, desc: t("accountSettings") },
              ].map(({ href, label, icon: Icon, desc }) => (
                <Link
                  key={href}
                  href={href}
                  className="card p-4 flex items-center gap-3 hover:shadow-md transition-shadow group"
                >
                  <div className="w-9 h-9 rounded-xl bg-navy-50 flex items-center justify-center flex-shrink-0">
                    <Icon size={16} className="text-navy-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-navy-900">{label}</p>
                    <p className="text-[11px] text-slate-400 truncate">{desc}</p>
                  </div>
                  <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-navy-400 flex-shrink-0" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
