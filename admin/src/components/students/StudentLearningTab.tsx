"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Award, BookOpen, Building2, CalendarClock, CheckCircle2, ChevronDown, ChevronRight,
  ClipboardList, Clock, GraduationCap, Layers, Settings2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EnrollmentActions } from "@/components/EnrollmentActions";
import { DeleteCourseEnrollmentButton } from "@/components/CourseEnrollmentActions";
import { RequiredCourseWaivers } from "@/components/RequiredCourseWaivers";
import { CertificationEligibility } from "@/components/CertificationEligibility";
import { ExamExemptionControl } from "@/components/ExamExemptionControl";
import { ModuleProgress, type LearningProgress } from "@/components/ModuleProgress";

// Admin › Student profile › Courses & Learning.
//
// Layout: a summary strip; one panel per certification (progress, the
// eligibility checklist, then Learning — modules and the prep courses that
// come with it — next to Exams & activity, with the admin controls folded
// into "Manage enrollment"); then any other prep courses as compact rows.

type Progress = { certifications: Record<string, LearningProgress>; courses: Record<string, LearningProgress> } | undefined;

const STATUS_STYLE: Record<string, string> = {
  active: "bg-blue-50 text-blue-700 border-blue-100",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-100",
  expired: "bg-amber-50 text-amber-700 border-amber-100",
  cancelled: "bg-red-50 text-red-600 border-red-100",
  suspended: "bg-red-50 text-red-600 border-red-100",
};

const EXAM_STATUS_STYLE: Record<string, string> = {
  passed: "text-emerald-600",
  failed: "text-red-500",
  in_progress: "text-blue-600",
  submitted: "text-blue-600",
  timed_out: "text-amber-600",
};

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });
}

function fmtMoney(v: number | string | null | undefined, currency = "USD") {
  if (v === null || v === undefined || v === "") return "—";
  return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(Number(v));
}

function clampPct(v: any) {
  const n = Math.round(Number(v) || 0);
  return Math.max(0, Math.min(100, n));
}

// ── Small building blocks ────────────────────────────────────────────────────

function ProgressRing({ pct, size = 56, done }: { pct: number; size?: number; done?: boolean }) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }} aria-label={`${pct}% complete`} role="img">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="fill-none stroke-slate-100" />
        <circle
          cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} strokeLinecap="round"
          className={cn("fill-none transition-all", done ? "stroke-emerald-500" : "stroke-teal-500")}
          strokeDasharray={c} strokeDashoffset={c - (pct / 100) * c}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-black text-navy-900">{pct}%</span>
    </div>
  );
}

function Bar({ pct, done, className }: { pct: number; done?: boolean; className?: string }) {
  return (
    <div className={cn("h-1.5 bg-slate-100 rounded-full overflow-hidden", className)}>
      <div className={cn("h-full rounded-full", done ? "bg-emerald-500" : "bg-teal-500")} style={{ width: `${pct}%` }} />
    </div>
  );
}

function SectionLabel({ icon: Icon, children, count }: { icon: any; children: React.ReactNode; count?: number }) {
  return (
    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5 mb-2">
      <Icon size={12} /> {children}
      {count !== undefined && <span className="text-slate-300 font-semibold">({count})</span>}
    </p>
  );
}

function StatTile({ icon: Icon, label, value, sub, tone }: { icon: any; label: string; value: React.ReactNode; sub?: React.ReactNode; tone: string }) {
  return (
    <div className="card p-4 flex items-start gap-3">
      <div className={cn("w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0", tone)}>
        <Icon size={17} />
      </div>
      <div className="min-w-0">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{label}</p>
        <p className="text-lg font-black text-navy-900 leading-tight">{value}</p>
        {sub && <p className="text-[11px] text-slate-400 mt-0.5 truncate">{sub}</p>}
      </div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-slate-400 py-2">{children}</p>;
}

// ── Assignments, exams ───────────────────────────────────────────────────────

function AssignmentRows({ submissions }: { submissions: any[] }) {
  return (
    <ul className="divide-y divide-slate-50">
      {submissions.map((s: any) => (
        <li key={s.id} className="flex items-center gap-2 text-xs py-1.5">
          <span className="text-slate-700 truncate flex-1 min-w-0">{s.lesson?.title ?? "Assignment"}</span>
          <span className="text-slate-400 flex-shrink-0">{fmtDate(s.submitted_at)}</span>
          <span className="text-slate-700 font-semibold w-12 text-right flex-shrink-0">{s.grade != null ? `${s.grade}%` : "—"}</span>
          <span className={cn(
            "font-semibold capitalize w-20 text-right flex-shrink-0",
            s.status === "graded" ? "text-emerald-600" : s.status === "submitted" ? "text-blue-600" : "text-slate-400",
          )}>
            {s.status?.replace(/_/g, " ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ExamRows({ attempts, bookings }: { attempts: any[]; bookings: any[] }) {
  if (!attempts.length && !bookings.length) return <Empty>No exam bookings or attempts yet.</Empty>;
  return (
    <ul className="divide-y divide-slate-50">
      {bookings.map((b: any) => (
        <li key={`b-${b.id}`} className="flex items-center gap-2 text-xs py-1.5">
          <CalendarClock size={12} className="text-slate-400 flex-shrink-0" />
          <span className="text-slate-700 truncate flex-1 min-w-0">{b.exam_session?.title ?? "Exam session"}</span>
          <span className="text-slate-400 flex-shrink-0">{fmtDateTime(b.exam_session?.scheduled_at)}</span>
          <span className={cn("font-semibold capitalize w-20 text-right flex-shrink-0", b.status === "cancelled" ? "text-red-500" : "text-emerald-600")}>
            {b.status}
          </span>
        </li>
      ))}
      {attempts.map((a: any) => (
        <li key={`a-${a.id}`} className="flex items-center gap-2 text-xs py-1.5">
          <ClipboardList size={12} className="text-slate-400 flex-shrink-0" />
          <span className="text-slate-700 flex-1 min-w-0">Attempt #{a.attempt_number}</span>
          <span className="text-slate-400 flex-shrink-0">{fmtDate(a.submitted_at ?? a.started_at)}</span>
          <span className="text-slate-700 font-semibold w-12 text-right flex-shrink-0">{a.score_percentage != null ? `${a.score_percentage}%` : "—"}</span>
          <span className={cn("font-semibold capitalize w-20 text-right flex-shrink-0", EXAM_STATUS_STYLE[a.status] ?? "text-slate-400")}>
            {a.status?.replace(/_/g, " ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

// ── Prep course row (compact, expandable) ────────────────────────────────────

function CourseRow({ enrollment, progress, progressLoading, token, studentName, onRefresh, nested }: {
  enrollment: any; progress?: LearningProgress | null; progressLoading?: boolean;
  token: string; studentName: string; onRefresh: () => void; nested?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const course = enrollment.course;
  const isBundled = enrollment.source === "certification";
  const includedAcronym: string | null = isBundled ? enrollment.cert_acronym : (enrollment.included_with_acronym ?? null);
  const pct = enrollment.completed_at ? 100 : clampPct(enrollment.progress_percentage);
  const done = !!enrollment.completed_at;
  const assignments: any[] = enrollment.assignment_submissions ?? [];

  return (
    <div className={cn("rounded-xl border", nested ? "border-slate-100 bg-slate-50/50" : "border-slate-200 bg-white")}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50/80 rounded-xl transition-colors"
      >
        {open ? <ChevronDown size={14} className="text-slate-400 flex-shrink-0" /> : <ChevronRight size={14} className="text-slate-400 flex-shrink-0" />}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-navy-900 truncate">{course?.title ?? "Course"}</span>
            {!nested && includedAcronym && (
              <span className="badge bg-violet-50 text-violet-600 border border-violet-100">Included with {includedAcronym}</span>
            )}
            {course?.status && course.status !== "active" && (
              <span
                className="badge bg-amber-50 text-amber-700 border border-amber-100 capitalize"
                title={course.status === "draft" ? "Not visible to students" : "Hidden from the catalogue; this student keeps access"}
              >
                {course.status}
              </span>
            )}
            {Number(course?.pdu_value) > 0 && (
              <span className="badge bg-teal-50 text-teal-700 border border-teal-100">{course.pdu_value} PDU</span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Enrolled {fmtDate(enrollment.enrolled_at)}
            {enrollment.completed_at && ` · Completed ${fmtDate(enrollment.completed_at)}`}
            {enrollment.new_lessons_since_completion > 0 &&
              ` · Course updated since: ${enrollment.new_lessons_since_completion} new lesson${enrollment.new_lessons_since_completion === 1 ? "" : "s"} not yet viewed`}
            {assignments.length > 0 && ` · ${assignments.length} assignment${assignments.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <Bar pct={pct} done={done} className="w-24 hidden sm:block flex-shrink-0" />
        <span className={cn("text-xs font-bold w-20 text-right flex-shrink-0", done ? "text-emerald-600" : "text-navy-900")}>
          {done ? "Completed" : `${pct}%`}
        </span>
      </button>

      {open && (
        <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-slate-100">
          {enrollment.amount_paid != null && Number(enrollment.amount_paid) > 0 && (
            <p className="text-xs text-slate-500 pt-2">Paid {fmtMoney(enrollment.amount_paid)}</p>
          )}
          <div className="pt-2">
            <ModuleProgress progress={progress} loading={progressLoading} />
          </div>
          {assignments.length > 0 && (
            <div>
              <SectionLabel icon={ClipboardList} count={assignments.length}>Assignments</SectionLabel>
              <AssignmentRows submissions={assignments} />
            </div>
          )}
          {/* Bundled courses have no enrollment row of their own; access comes
              from the certification, so there is nothing to delete here. */}
          {!isBundled && (
            <div className="flex justify-end pt-1">
              <DeleteCourseEnrollmentButton
                enrollmentId={enrollment.id}
                studentName={studentName}
                courseName={course?.title ?? "this course"}
                token={token}
                onRefresh={onRefresh}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Certification panel ──────────────────────────────────────────────────────

function CertificationPanel({
  enrollment, includedCourses, learning, progressLoading, token, studentName, onRefresh, canManageExemptions, isSuperAdmin,
}: {
  enrollment: any; includedCourses: any[]; learning: Progress; progressLoading?: boolean;
  token: string; studentName: string; onRefresh: () => void; canManageExemptions: boolean; isSuperAdmin: boolean;
}) {
  const [manageOpen, setManageOpen] = useState(false);
  const certification = enrollment.certification;
  const pct = clampPct(enrollment.progress_percentage);
  const done = enrollment.status === "completed" || !!enrollment.completed_at;
  const progress = learning?.certifications?.[enrollment.id];
  const attempts: any[] = enrollment.exam_attempts ?? [];
  const bookings: any[] = enrollment.exam_bookings ?? [];
  const assignments: any[] = enrollment.assignment_submissions ?? [];
  const app = enrollment.application;

  return (
    <section className="card p-0 overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-4 p-5 border-b border-slate-100 flex-wrap">
        <ProgressRing pct={pct} done={done} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-black tracking-wider px-2 py-0.5 rounded-md bg-navy-900 text-white">
              {certification?.acronym ?? "CERT"}
            </span>
            <h3 className="font-display font-black text-navy-900 text-base leading-tight">{certification?.title}</h3>
            <span className={cn("badge border capitalize", STATUS_STYLE[enrollment.status] ?? "bg-slate-100 text-slate-500 border-slate-200")}>
              {enrollment.status}
            </span>
            {enrollment.organization && (
              <Link
                href={`/organizations/${enrollment.organization.id}`}
                className="badge bg-indigo-50 text-indigo-700 border border-indigo-100 hover:bg-indigo-100 transition-colors flex items-center gap-1"
              >
                <Building2 size={10} /> {enrollment.organization.name}
              </Link>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Enrolled {fmtDate(enrollment.enrolled_at)}
            {enrollment.completed_at && ` · Completed ${fmtDate(enrollment.completed_at)}`}
            {progress && ` · ${progress.completed_lessons}/${progress.total_lessons} lessons`}
            {progress?.last_activity_at && ` · Last activity ${fmtDate(progress.last_activity_at)}`}
          </p>
        </div>
      </div>

      <div className="p-5 space-y-5">
        <CertificationEligibility enrollmentId={enrollment.id} token={token} />

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          {/* Learning */}
          <div className="lg:col-span-3 space-y-4 min-w-0">
            <div>
              <SectionLabel icon={Layers}>Modules</SectionLabel>
              <ModuleProgress progress={progress} loading={progressLoading} />
            </div>
            <div>
              <SectionLabel icon={BookOpen} count={includedCourses.length}>Included prep courses</SectionLabel>
              <p className="text-[11px] text-slate-400 -mt-1 mb-2">
                Required courses that come free with this certification. Paid required courses appear with the student&apos;s other courses. The full list, with each course&apos;s status, is under Manage enrollment.
              </p>
              {includedCourses.length === 0 ? (
                <Empty>No prep courses come with this certification.</Empty>
              ) : (
                <div className="space-y-2">
                  {includedCourses.map((ce) => (
                    <CourseRow
                      key={ce.id}
                      enrollment={ce}
                      progress={learning?.courses?.[ce.course?.id]}
                      progressLoading={progressLoading}
                      token={token}
                      studentName={studentName}
                      onRefresh={onRefresh}
                      nested
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Exams & activity */}
          <div className="lg:col-span-2 space-y-4 min-w-0">
            {app && (
              <div className="rounded-xl bg-slate-50 border border-slate-100 p-3.5">
                <SectionLabel icon={Award}>Application & payment</SectionLabel>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-slate-400">Application</p>
                    <p className="text-slate-800 font-semibold capitalize">{app.status?.replace(/_/g, " ") ?? "—"}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Amount paid</p>
                    <p className="text-slate-800 font-semibold">{app.amount_paid != null ? fmtMoney(app.amount_paid) : "—"}</p>
                  </div>
                </div>
                {app.rejection_reason && (
                  <p className="text-xs text-red-600 mt-2"><span className="font-semibold">Rejected:</span> {app.rejection_reason}</p>
                )}
              </div>
            )}
            <div>
              <SectionLabel icon={GraduationCap} count={attempts.length + bookings.length}>Exams</SectionLabel>
              <ExamRows attempts={attempts} bookings={bookings} />
            </div>
            <div>
              <SectionLabel icon={ClipboardList} count={assignments.length}>Assignments</SectionLabel>
              {assignments.length === 0 ? <Empty>No assignments submitted yet.</Empty> : <AssignmentRows submissions={assignments} />}
            </div>
          </div>
        </div>
      </div>

      {/* Admin controls, folded away */}
      <div className="border-t border-slate-100">
        <button
          type="button"
          onClick={() => setManageOpen((o) => !o)}
          aria-expanded={manageOpen}
          className="w-full flex items-center gap-2 px-5 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
        >
          <Settings2 size={13} className="text-slate-400" />
          Manage enrollment
          <span className="text-slate-400 font-normal">Course waivers, exam exemption, grant or fail</span>
          <span className="flex-1" />
          {manageOpen ? <ChevronDown size={14} className="text-slate-400" /> : <ChevronRight size={14} className="text-slate-400" />}
        </button>
        {manageOpen && (
          <div className="px-5 pb-5 space-y-4 bg-slate-50/40">
            <RequiredCourseWaivers enrollmentId={enrollment.id} token={token} />
            <ExamExemptionControl enrollmentId={enrollment.id} token={token} canManage={canManageExemptions} />
            <EnrollmentActions
              row={enrollment} token={token} studentName={studentName} onRefresh={onRefresh}
              canManageExemptions={canManageExemptions} isSuperAdmin={isSuperAdmin}
            />
          </div>
        )}
      </div>
    </section>
  );
}

// ── The tab ──────────────────────────────────────────────────────────────────

export function StudentLearningTab({
  enrollments, courseEnrollments, learning, progressLoading, token, studentName, onRefresh, canManageExemptions, isSuperAdmin,
}: {
  enrollments: any[]; courseEnrollments: any[]; learning: Progress; progressLoading?: boolean;
  token: string; studentName: string; onRefresh: () => void; canManageExemptions: boolean; isSuperAdmin: boolean;
}) {
  // Prep courses that come with (or are included in) one of the student's
  // certifications sit inside that certification's panel; the rest are
  // listed on their own below.
  const acronyms = new Set(enrollments.map((e) => e.certification?.acronym).filter(Boolean));
  const courseAcronym = (ce: any): string | null =>
    ce.source === "certification" ? (ce.cert_acronym ?? null) : (ce.included_with_acronym ?? null);
  const otherCourses = courseEnrollments.filter((ce) => {
    const a = courseAcronym(ce);
    return !a || !acronyms.has(a);
  });

  const allProgress = [
    ...Object.values(learning?.certifications ?? {}),
    ...Object.values(learning?.courses ?? {}),
  ];
  const lessonsDone = allProgress.reduce((n, p) => n + (p?.completed_lessons ?? 0), 0);
  const lessonsTotal = allProgress.reduce((n, p) => n + (p?.total_lessons ?? 0), 0);
  const lastActivity = allProgress
    .map((p) => p?.last_activity_at)
    .filter(Boolean)
    .sort()
    .slice(-1)[0] ?? null;

  const activeCerts = enrollments.filter((e) => e.status === "active").length;
  const completedCerts = enrollments.filter((e) => e.status === "completed").length;
  const completedCourses = courseEnrollments.filter((ce) => !!ce.completed_at).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          icon={GraduationCap} tone="bg-amber-50 text-amber-600" label="Certifications" value={enrollments.length}
          sub={enrollments.length ? `${activeCerts} active · ${completedCerts} completed` : "None yet"}
        />
        <StatTile
          icon={BookOpen} tone="bg-teal-50 text-teal-600" label="Prep courses" value={courseEnrollments.length}
          sub={courseEnrollments.length ? `${completedCourses} completed` : "None yet"}
        />
        <StatTile
          icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600" label="Lessons completed"
          value={progressLoading ? "…" : lessonsTotal ? `${lessonsDone}/${lessonsTotal}` : "—"}
          sub={!progressLoading && lessonsTotal ? `${Math.round((lessonsDone / lessonsTotal) * 100)}% of all lessons` : undefined}
        />
        <StatTile
          icon={Clock} tone="bg-navy-50 text-navy-700" label="Last activity"
          value={<span className="text-sm">{progressLoading ? "…" : fmtDate(lastActivity)}</span>}
          sub={lastActivity && !progressLoading ? fmtDateTime(lastActivity) : undefined}
        />
      </div>

      <div className="space-y-4">
        <h2 className="text-sm font-black text-navy-900 uppercase tracking-widest flex items-center gap-2">
          <GraduationCap size={16} className="text-amber-500" /> Certification programs
        </h2>
        {enrollments.length === 0 ? (
          <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
            No certification enrollments yet.
          </div>
        ) : (
          enrollments.map((e) => (
            <CertificationPanel
              key={e.id}
              enrollment={e}
              includedCourses={courseEnrollments.filter((ce) => courseAcronym(ce) === e.certification?.acronym)}
              learning={learning}
              progressLoading={progressLoading}
              token={token}
              studentName={studentName}
              onRefresh={onRefresh}
              canManageExemptions={canManageExemptions}
              isSuperAdmin={isSuperAdmin}
            />
          ))
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-black text-navy-900 uppercase tracking-widest flex items-center gap-2">
          <BookOpen size={16} className="text-teal-500" /> {enrollments.length ? "Other prep courses" : "Prep courses"}
        </h2>
        {otherCourses.length === 0 ? (
          <div className="border border-dashed border-slate-200 rounded-2xl py-8 text-center text-slate-400 text-sm">
            {courseEnrollments.length ? "All prep courses are listed under their certification above." : "No prep course enrollments yet."}
          </div>
        ) : (
          <div className="space-y-2">
            {otherCourses.map((ce) => (
              <CourseRow
                key={ce.id}
                enrollment={ce}
                progress={learning?.courses?.[ce.course?.id]}
                progressLoading={progressLoading}
                token={token}
                studentName={studentName}
                onRefresh={onRefresh}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
