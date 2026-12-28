"use client";

import { useState, useId } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowLeft, GraduationCap, Award, BookOpen, CreditCard, Mail, Phone, MapPin,
  Briefcase, Calendar, Loader2, AlertCircle, RefreshCw, CheckCircle2, XCircle,
  Clock, RefreshCw as RenewIcon, ExternalLink, FileText, ShieldAlert, Building2,
  LayoutDashboard, User as UserIcon, ClipboardList, Activity, MessageSquare,
  History, Download, Bell, Info, Paperclip, Pencil, Save, X, Send, StickyNote, Plus, Crown,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { EnrollmentActions } from "@/components/EnrollmentActions";
import { DeleteCourseEnrollmentButton } from "@/components/CourseEnrollmentActions";
import { RequiredCourseWaivers } from "@/components/RequiredCourseWaivers";
import { CertificationEligibility } from "@/components/CertificationEligibility";
import { ExamExemptionControl } from "@/components/ExamExemptionControl";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModuleProgress, type LearningProgress } from "@/components/ModuleProgress";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}
/** "application_cv_requested" -> "Application cv requested" */
function emailTypeLabel(type: string | null | undefined) {
  if (!type) return "Email";
  const words = type.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });
}
function fmtMoney(v: number | string | null | undefined, currency = "USD") {
  const n = Number(v ?? 0);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(n);
}
function fullName(profile: any, email: string) {
  const n = `${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`.trim();
  return n || email;
}
function nd(v: any) {
  return v === null || v === undefined || v === "" ? <span className="text-slate-400 italic">Not provided</span> : v;
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">{label}</p>
      <p className="text-sm text-slate-700">{nd(value)}</p>
    </div>
  );
}

const ENROLLMENT_STATUS_COLOR: Record<string, string> = {
  active: "bg-blue-50 text-blue-700 border border-blue-100",
  completed: "bg-emerald-50 text-emerald-700 border border-emerald-100",
  suspended: "bg-red-50 text-red-700 border border-red-100",
  expired: "bg-slate-100 text-slate-500 border border-slate-200",
};

const CERT_STATUS_COLOR: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border border-emerald-100",
  expired: "bg-amber-50 text-amber-700 border border-amber-100",
  lapsed: "bg-red-50 text-red-700 border border-red-100",
  revoked: "bg-red-50 text-red-700 border border-red-100",
  suspended: "bg-slate-100 text-slate-500 border border-slate-200",
};

const EXAM_STATUS_COLOR: Record<string, string> = {
  passed: "text-emerald-600",
  failed: "text-red-500",
  in_progress: "text-blue-600",
  abandoned: "text-slate-400",
};

const PAYMENT_STATUS_COLOR: Record<string, string> = {
  succeeded: "bg-emerald-50 text-emerald-700 border border-emerald-100",
  pending: "bg-amber-50 text-amber-700 border border-amber-100",
  failed: "bg-red-50 text-red-700 border border-red-100",
  refunded: "bg-slate-100 text-slate-500 border border-slate-200",
  partially_refunded: "bg-amber-50 text-amber-700 border border-amber-100",
};

const PAYMENT_TYPE_LABEL: Record<string, string> = {
  enrollment: "Enrollment",
  retake_fee: "Retake Fee",
  renewal_fee: "Renewal Fee",
  corporate_bundle: "Corporate Bundle",
  event_registration: "Event Registration",
};

const APPLICATION_STATUS_COLOR: Record<string, string> = {
  approved: "bg-emerald-50 text-emerald-700 border border-emerald-100",
  rejected: "bg-red-50 text-red-700 border border-red-100",
  pending_payment: "bg-amber-50 text-amber-700 border border-amber-100",
  pending_review: "bg-blue-50 text-blue-700 border border-blue-100",
};

const ENGAGEMENT_COLOR: Record<string, string> = {
  "Highly Active": "bg-emerald-50 text-emerald-700 border border-emerald-100",
  "Active": "bg-blue-50 text-blue-700 border border-blue-100",
  "At Risk of Disengagement": "bg-amber-50 text-amber-700 border border-amber-100",
  "Inactive": "bg-slate-100 text-slate-500 border border-slate-200",
};

const TIMELINE_ICON: Record<string, any> = {
  enrollment_created: BookOpen,
  enrollment_completed: CheckCircle2,
  certificate_issued: Award,
  certificate_revoked: ShieldAlert,
  exam_attempt: ClipboardList,
  assignment_submitted: FileText,
  course_enrollment_created: BookOpen,
  course_completed: CheckCircle2,
  payment: CreditCard,
  payment_refunded: RefreshCw,
  notification: Bell,
};

// ── Tabs ──────────────────────────────────────────────────────────────────────

const TABS = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "personal", label: "Personal Information", icon: UserIcon },
  { key: "applications", label: "Applications", icon: ClipboardList },
  { key: "courses", label: "Courses & Learning", icon: BookOpen },
  { key: "behaviour", label: "Behaviour & Activity", icon: Activity },
  { key: "certificates", label: "Certificates", icon: Award },
  { key: "payments", label: "Payments", icon: CreditCard },
  { key: "membership", label: "Membership", icon: Building2 },
  { key: "paii_membership", label: "PAII Membership", icon: Crown },
  { key: "communications", label: "Communications", icon: MessageSquare },
  { key: "admin_history", label: "Admin History", icon: History },
] as const;
type TabKey = typeof TABS[number]["key"];

// ── Section: Certification + Certificate card ────────────────────────────────

function CertificationCard({ enrollment, token, studentName, onRefresh, canManageExemptions, isSuperAdmin, progress, progressLoading }: {
  enrollment: any; token: string; studentName: string; onRefresh: () => void;
  canManageExemptions: boolean; isSuperAdmin: boolean;
  progress?: LearningProgress | null; progressLoading?: boolean;
}) {
  const cert = enrollment.certificate;
  const certification = enrollment.certification;

  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden">
      <div className="flex items-start justify-between gap-4 p-5 bg-slate-50/60 border-b border-slate-100 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="font-display font-black text-navy-900 text-base">
              {certification?.acronym} — {certification?.title}
            </span>
            <span className={cn("badge", ENROLLMENT_STATUS_COLOR[enrollment.status] ?? "bg-slate-100 text-slate-500")}>
              {enrollment.status}
            </span>
            {enrollment.organization && (
              <Link
                href={`/organizations/${enrollment.organization.id}`}
                className="badge bg-indigo-100 text-indigo-700 hover:bg-indigo-200 transition-colors flex items-center gap-1"
              >
                <Building2 size={10} /> {enrollment.organization.name}
              </Link>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Enrolled {fmtDate(enrollment.enrolled_at)}
            {enrollment.completed_at && ` · Completed ${fmtDate(enrollment.completed_at)}`}
          </p>
        </div>
        <div className="text-right flex-shrink-0">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Progress</p>
          <p className="text-lg font-black text-navy-900">{enrollment.progress_percentage ?? 0}%</p>
        </div>
      </div>

      <div className="p-5 space-y-4">
        <div>
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Progress by module</p>
          <ModuleProgress progress={progress} loading={progressLoading} />
        </div>

        {/* Application / payment */}
        {enrollment.application && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-0.5">Application</p>
              <p className="text-slate-700 capitalize">{enrollment.application.status?.replace(/_/g, " ")}</p>
            </div>
            <div>
              <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-0.5">Amount Paid</p>
              <p className="text-slate-700">{enrollment.application.amount_paid != null ? fmtMoney(enrollment.application.amount_paid) : "—"}</p>
            </div>
            {enrollment.application.rejection_reason && (
              <div className="col-span-2 sm:col-span-3">
                <p className="font-bold text-red-400 uppercase tracking-widest text-[10px] mb-0.5">Rejection Reason</p>
                <p className="text-red-600">{enrollment.application.rejection_reason}</p>
              </div>
            )}
          </div>
        )}

        {/* Exam attempts */}
        {enrollment.exam_attempts?.length > 0 && (
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">Recent Exam Attempts</p>
            <div className="space-y-1">
              {enrollment.exam_attempts.map((a: any) => (
                <div key={a.id} className="flex items-center justify-between text-xs py-1 border-b border-slate-50 last:border-0">
                  <span className="text-slate-500">#{a.attempt_number} · {fmtDate(a.submitted_at ?? a.started_at)}</span>
                  <span className="text-slate-600">{a.score_percentage != null ? `${a.score_percentage}%` : "—"}</span>
                  <span className={cn("font-semibold", EXAM_STATUS_COLOR[a.status] ?? "text-slate-400")}>{a.status?.replace(/_/g, " ")}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Exam bookings */}
        {enrollment.exam_bookings?.length > 0 && (
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">Exam Bookings</p>
            <div className="space-y-1">
              {enrollment.exam_bookings.map((b: any) => (
                <div key={b.id} className="flex items-center justify-between text-xs py-1 border-b border-slate-50 last:border-0">
                  <span className="text-slate-600">{b.exam_session?.title ?? "Exam Session"}</span>
                  <span className="text-slate-400">{fmtDateTime(b.exam_session?.scheduled_at)}</span>
                  <span className={cn("font-semibold capitalize", b.status === "cancelled" ? "text-red-500" : "text-emerald-600")}>{b.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Assignments tied to this certification enrollment */}
        {enrollment.assignment_submissions?.length > 0 && (
          <AssignmentList submissions={enrollment.assignment_submissions} />
        )}

        <CertificationEligibility enrollmentId={enrollment.id} token={token} />

        <RequiredCourseWaivers enrollmentId={enrollment.id} token={token} />

        <ExamExemptionControl enrollmentId={enrollment.id} token={token} canManage={canManageExemptions} />

        <EnrollmentActions
          row={enrollment} token={token} studentName={studentName} onRefresh={onRefresh}
          canManageExemptions={canManageExemptions} isSuperAdmin={isSuperAdmin}
        />
      </div>
    </div>
  );
}

function AssignmentList({ submissions }: { submissions: any[] }) {
  return (
    <div>
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">Assignments</p>
      <div className="space-y-1">
        {submissions.map((s: any) => (
          <div key={s.id} className="flex items-center justify-between text-xs py-1 border-b border-slate-50 last:border-0">
            <span className="text-slate-600 truncate flex-1 min-w-0 mr-2">{s.lesson?.title ?? "Assignment"}</span>
            <span className="text-slate-400 flex-shrink-0">{fmtDate(s.submitted_at)}</span>
            <span className="text-slate-700 font-semibold w-16 text-right flex-shrink-0">{s.grade != null ? `${s.grade}%` : "—"}</span>
            <span className={cn(
              "font-semibold capitalize w-20 text-right flex-shrink-0",
              s.status === "graded" ? "text-emerald-600" : s.status === "submitted" ? "text-blue-600" : "text-slate-400",
            )}>
              {s.status?.replace(/_/g, " ")}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Section: Prep course card ────────────────────────────────────────────────

function CourseCard({ enrollment, token, studentName, onRefresh, progress, progressLoading }: {
  enrollment: any; token: string; studentName: string; onRefresh: () => void;
  progress?: LearningProgress | null; progressLoading?: boolean;
}) {
  const course = enrollment.course;
  const isBundled = enrollment.source === "certification";
  // A direct enrollment in a course a certification of theirs also includes
  // (e.g. bought before the certification) keeps its own card and Delete
  // button, but still shows which certification includes it.
  const includedAcronym: string | null = isBundled ? enrollment.cert_acronym : (enrollment.included_with_acronym ?? null);
  return (
    <div className="border border-slate-200 rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-display font-bold text-navy-900 text-sm">{course?.title}</p>
            {includedAcronym && (
              <span className="badge bg-violet-50 text-violet-600 border border-violet-100">
                Included with {includedAcronym}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Enrolled {fmtDate(enrollment.enrolled_at)}
            {enrollment.completed_at && ` · Completed ${fmtDate(enrollment.completed_at)}`}
          </p>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          {Number(course?.pdu_value) > 0 && (
            <span className="badge bg-teal-50 text-teal-700 border border-teal-100">{course.pdu_value} PDU</span>
          )}
          <span className={cn("badge", enrollment.completed_at ? "bg-emerald-50 text-emerald-700 border border-emerald-100" : "bg-blue-50 text-blue-700 border border-blue-100")}>
            {enrollment.completed_at ? "Completed" : `${enrollment.progress_percentage ?? 0}%`}
          </span>
        </div>
      </div>
      {enrollment.amount_paid != null && Number(enrollment.amount_paid) > 0 && (
        <p className="text-xs text-slate-400 mb-2">Paid {fmtMoney(enrollment.amount_paid)}</p>
      )}
      <div className="mb-2">
        <ModuleProgress progress={progress} loading={progressLoading} />
      </div>
      {enrollment.assignment_submissions?.length > 0 && (
        <AssignmentList submissions={enrollment.assignment_submissions} />
      )}
      {/* Bundled courses have no CourseEnrollment row of their own — access
          comes from the certification enrollment, so there's nothing here
          to individually delete. */}
      {!isBundled && (
        <div className="pt-3 mt-3 border-t border-slate-100 flex justify-end">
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
  );
}

// ── Section: Certificate-focused mini card (Certificates tab) ────────────────

function CertificateMiniCard({ enrollment }: { enrollment: any }) {
  const cert = enrollment.certificate;
  const certification = enrollment.certification;
  return (
    <div className="rounded-xl border border-slate-200 p-4 bg-white">
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <Award size={15} className="text-amber-500" />
          <span className="font-display font-bold text-navy-900 text-sm">{certification?.acronym} — {certification?.title}</span>
          <span className="text-sm font-mono text-slate-700">{cert.certificate_number}</span>
          <span className={cn("badge", CERT_STATUS_COLOR[cert.status] ?? "bg-slate-100 text-slate-500")}>{cert.status}</span>
        </div>
        <a href={cert.verification_url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-navy-600 hover:text-navy-800 flex items-center gap-1">
          Verify <ExternalLink size={11} />
        </a>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-3">
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-0.5">Issued</p>
          <p className="text-slate-700">{fmtDate(cert.issued_at)}</p>
        </div>
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-0.5">Expires</p>
          <p className={cn("font-semibold", cert.status === "expired" || cert.status === "lapsed" ? "text-red-600" : "text-slate-700")}>
            {fmtDate(cert.expires_at)}
          </p>
        </div>
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-0.5">Exam Score</p>
          <p className="text-slate-700">{cert.exam_score != null ? `${cert.exam_score}%` : "—"}</p>
        </div>
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-0.5">Renewed</p>
          <p className="text-slate-700">{cert.renewal_count > 0 ? `${cert.renewal_count}× — last ${fmtDate(cert.renewed_at)}` : "Never"}</p>
        </div>
      </div>

      {cert.status === "revoked" && cert.revocation_reason && (
        <div className="flex items-start gap-2 text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-3">
          <ShieldAlert size={13} className="flex-shrink-0 mt-0.5" />
          {cert.revocation_reason}
        </div>
      )}

      {certification?.renewal_pdu_required > 0 && cert.status !== "revoked" && (
        <div className="rounded-lg bg-slate-50 border border-slate-100 p-3">
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
              <RenewIcon size={11} /> Renewal Progress
            </p>
            <span className="text-xs font-semibold text-slate-600">{cert.pdu_earned} / {cert.pdu_required} PDUs</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mb-2">
            <div
              className={cn("h-full rounded-full", cert.renewal_eligible ? "bg-emerald-500" : "bg-teal-400")}
              style={{ width: `${Math.min(100, Math.round((cert.pdu_earned / Math.max(cert.pdu_required, 1)) * 100))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Window opens {fmtDate(cert.renewal_window_opens_at)}</span>
            <span>Hard deadline {fmtDate(cert.renewal_hard_deadline)}</span>
            <span className={cn("font-semibold", cert.renewal_eligible ? "text-emerald-600" : "text-slate-400")}>
              {cert.status === "lapsed" ? "Window closed" : cert.renewal_eligible ? "Eligible now" : "Not yet eligible"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Section: Application card (Applications tab) ─────────────────────────────

function ApplicationCard({ application }: { application: any }) {
  return (
    <div className="border border-slate-200 rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-3">
        <div className="min-w-0">
          <p className="font-display font-bold text-navy-900 text-sm">
            {application.certification?.acronym} — {application.certification?.title}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">Submitted {fmtDate(application.created_at)}</p>
        </div>
        <span className={cn("badge", APPLICATION_STATUS_COLOR[application.status] ?? "bg-slate-100 text-slate-500")}>
          {application.status?.replace(/_/g, " ")}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-3">
        <Field label="Payment Status" value={application.payment_status?.replace(/_/g, " ")} />
        <Field label="Amount Paid" value={application.amount_paid != null ? fmtMoney(application.amount_paid) : null} />
        <Field label="Reviewed" value={application.reviewed_at ? fmtDate(application.reviewed_at) : null} />
        <Field label="Eligibility" value={application.eligibility_flagged ? <span className="text-amber-600">Flagged — {application.eligibility_flag_reason ?? "see reviewer notes"}</span> : "OK"} />
      </div>

      {application.rejection_reason && (
        <div className="flex items-start gap-2 text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-3">
          <ShieldAlert size={13} className="flex-shrink-0 mt-0.5" /> {application.rejection_reason}
        </div>
      )}

      {application.documents?.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">Documents</p>
          <div className="space-y-1">
            {application.documents.map((doc: any) => (
              <a key={doc.id} href={doc.file_url} target="_blank" rel="noreferrer"
                className="flex items-center gap-2 text-xs text-navy-600 hover:text-navy-800 py-1">
                <Paperclip size={12} /> {doc.file_name}
                <span className="text-slate-400">· {fmtDate(doc.uploaded_at)}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Section: Personal Information — editable fields ───────────────────────────

const EDITABLE_PERSONAL_FIELDS: { key: string; label: string; type?: "text" | "date" }[] = [
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "display_name", label: "Display Name" },
  { key: "phone", label: "Phone" },
  { key: "date_of_birth", label: "Date of Birth", type: "date" },
  { key: "gender", label: "Gender" },
  { key: "nationality", label: "Nationality" },
  { key: "country", label: "Country" },
  { key: "timezone", label: "Timezone" },
  { key: "language", label: "Language" },
];
const EDITABLE_PROFESSIONAL_FIELDS: { key: string; label: string; type?: "number" }[] = [
  { key: "career_status", label: "Career Status" },
  { key: "job_title", label: "Job Title" },
  { key: "company", label: "Company" },
  { key: "industry", label: "Industry" },
  { key: "years_experience", label: "Years of Experience", type: "number" },
  { key: "linkedin_url", label: "LinkedIn" },
];
const EDITABLE_EDUCATION_FIELDS: { key: string; label: string; type?: "number" }[] = [
  { key: "university", label: "University" },
  { key: "degree_program", label: "Degree Program" },
  { key: "graduation_year", label: "Graduation Year", type: "number" },
];

function toDateInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function PersonalInfoSection({ userId, profile, email, token, onSaved }: { userId: string; profile: any; email: string; token: string; onSaved: () => void }) {
  const fieldId = useId();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});

  function startEdit() {
    const all = [...EDITABLE_PERSONAL_FIELDS, ...EDITABLE_PROFESSIONAL_FIELDS, ...EDITABLE_EDUCATION_FIELDS];
    const draft: Record<string, any> = {};
    for (const f of all) {
      draft[f.key] = f.type === "date" ? toDateInput(profile?.[f.key]) : profile?.[f.key] ?? "";
    }
    setForm(draft);
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/users/${userId}/profile`, form, token);
      toast.success("Profile updated");
      setEditing(false);
      onSaved();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update profile");
    } finally {
      setSaving(false);
    }
  }

  function renderGroup(fields: { key: string; label: string; type?: string }[]) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
        {fields.map((f) => editing ? (
          <div key={f.key}>
            <label htmlFor={`${fieldId}-${f.key}`} className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{f.label}</label>
            <input
              id={`${fieldId}-${f.key}`}
              className="input-base !py-1.5 !text-sm"
              type={f.type === "date" ? "date" : f.type === "number" ? "number" : "text"}
              value={form[f.key] ?? ""}
              onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
            />
          </div>
        ) : (
          <Field key={f.key} label={f.label} value={f.key === "date_of_birth" ? (profile?.date_of_birth ? fmtDate(profile.date_of_birth) : null) : f.key === "career_status" ? profile?.career_status?.replace(/_/g, " ") : f.key === "linkedin_url" ? (profile?.linkedin_url ? <a href={profile.linkedin_url} target="_blank" rel="noreferrer" className="text-navy-600 hover:underline">{profile.linkedin_url}</a> : null) : profile?.[f.key]} />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Personal</p>
        {!editing ? (
          <button type="button" onClick={startEdit} className="btn-outline !py-1 !px-2.5 !text-xs">
            <Pencil size={12} /> Edit
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setEditing(false)} disabled={saving} className="btn-outline !py-1 !px-2.5 !text-xs">
              <X size={12} /> Cancel
            </button>
            <button type="button" onClick={save} disabled={saving} className="btn-primary !py-1 !px-2.5 !text-xs">
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
        <Field label="Email" value={email} />
        <Field label="PAI ID" value={profile?.pai_id} />
      </div>

      {renderGroup(EDITABLE_PERSONAL_FIELDS)}

      <div>
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Professional</p>
        {renderGroup(EDITABLE_PROFESSIONAL_FIELDS)}
      </div>

      <div>
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Education</p>
        {renderGroup(EDITABLE_EDUCATION_FIELDS)}
      </div>
    </div>
  );
}

// ── Section: Admin notes (own lazy fetch) ─────────────────────────────────────

function AdminNotesSection({ userId, token }: { userId: string; token: string }) {
  const { data, isLoading, mutate } = useSWR(
    [`/users/${userId}/notes`, token],
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r),
  );
  const notes: any[] = Array.isArray(data) ? data : [];
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function addNote() {
    const body = draft.trim();
    if (!body) return;
    setSubmitting(true);
    try {
      await api.post(`/users/${userId}/notes`, { body }, token);
      setDraft("");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to add note");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
        <StickyNote size={12} /> Admin Notes
      </p>
      <div className="flex items-start gap-2 mb-3">
        <textarea
          className="input-base flex-1 h-16 resize-none !text-sm"
          placeholder="Add a note about this student — visible to other admins…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="button" onClick={addNote} disabled={submitting || !draft.trim()} className="btn-primary !py-2 !px-3 !text-xs self-stretch">
          {submitting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
        </button>
      </div>
      {isLoading ? (
        <Loader2 size={16} className="animate-spin text-slate-300" />
      ) : notes.length === 0 ? (
        <p className="text-xs text-slate-400 italic">No notes yet.</p>
      ) : (
        <div className="card overflow-hidden p-0">
          {notes.map((n: any) => (
            <div key={n.id} className="px-4 py-3 border-b border-slate-50 last:border-0">
              <p className="text-sm text-slate-700 whitespace-pre-wrap">{n.body}</p>
              <p className="text-[11px] text-slate-400 mt-1">
                {n.author?.profile ? fullName(n.author.profile, n.author.email) : (n.author?.email ?? "—")} · {fmtDateTime(n.created_at)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Section: Membership allocation (own lazy fetches) ─────────────────────────

function MembershipAllocationControls({ userId, email, firstName, lastName, token, onSaved }: {
  userId: string; email: string; firstName?: string; lastName?: string; token: string; onSaved: () => void;
}) {
  const { data: institutionsData } = useSWR(["/admin/institutions", token], ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r));
  const { data: orgsData } = useSWR(["/admin/organizations", token], ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r));
  const { data: certsData } = useSWR(["/admin/certifications", token], ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r));
  const { data: programsData } = useSWR(["/admin/programs?limit=200", token], ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r));

  const institutions: any[] = Array.isArray(institutionsData) ? institutionsData : [];
  const organizations: any[] = Array.isArray(orgsData) ? orgsData : [];
  const certifications: any[] = Array.isArray(certsData) ? certsData : [];
  const programs: any[] = Array.isArray(programsData?.items) ? programsData.items : Array.isArray(programsData) ? programsData : [];

  const [instId, setInstId] = useState("");
  const [addingInst, setAddingInst] = useState(false);

  const [orgId, setOrgId] = useState("");
  const [selectedCertIds, setSelectedCertIds] = useState<string[]>([]);
  const [selectedProgramIds, setSelectedProgramIds] = useState<string[]>([]);
  const [addingOrg, setAddingOrg] = useState(false);

  async function addToInstitution() {
    if (!instId) return;
    setAddingInst(true);
    try {
      await api.post(`/admin/institutions/${instId}/students`, { email, first_name: firstName, last_name: lastName }, token);
      toast.success("Added to institution");
      setInstId("");
      onSaved();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to add to institution");
    } finally {
      setAddingInst(false);
    }
  }

  async function addToOrganization() {
    if (!orgId || (selectedCertIds.length === 0 && selectedProgramIds.length === 0)) {
      toast.error("Pick an organization and at least one certification or program");
      return;
    }
    setAddingOrg(true);
    try {
      await api.post(`/admin/organizations/${orgId}/invite-employees`, { emails: [email], certification_ids: selectedCertIds, program_ids: selectedProgramIds }, token);
      toast.success("Enrolled under organization");
      setOrgId(""); setSelectedCertIds([]); setSelectedProgramIds([]);
      onSaved();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to enroll under organization");
    } finally {
      setAddingOrg(false);
    }
  }

  function toggleCert(certId: string) {
    setSelectedCertIds((p) => p.includes(certId) ? p.filter((x) => x !== certId) : [...p, certId]);
  }
  function toggleProgram(programId: string) {
    setSelectedProgramIds((p) => p.includes(programId) ? p.filter((x) => x !== programId) : [...p, programId]);
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="card p-5">
        <p className="text-sm font-display font-bold text-navy-900 mb-3">Add to Institution</p>
        <div className="space-y-2">
          <select className="input-base !py-1.5 !text-sm" value={instId} onChange={(e) => setInstId(e.target.value)}>
            <option value="">Select institution…</option>
            {institutions.map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <button type="button" onClick={addToInstitution} disabled={!instId || addingInst} className="btn-primary !py-1.5 !px-3 !text-xs w-full">
            {addingInst ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add
          </button>
        </div>
      </div>

      <div className="card p-5">
        <p className="text-sm font-display font-bold text-navy-900 mb-3">Add to Organization</p>
        <div className="space-y-2">
          <select className="input-base !py-1.5 !text-sm" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            <option value="">Select organization…</option>
            {organizations.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {orgId && (
            <>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-2">Enroll in (uses org seats)</p>
              <div className="max-h-32 overflow-y-auto space-y-1 border border-slate-100 rounded-lg p-2">
                {certifications.map((c: any) => (
                  <label key={c.id} className="flex items-center gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={selectedCertIds.includes(c.id)} onChange={() => toggleCert(c.id)} />
                    {c.acronym} — {c.title}
                  </label>
                ))}
                {programs.map((p: any) => (
                  <label key={p.id} className="flex items-center gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={selectedProgramIds.includes(p.id)} onChange={() => toggleProgram(p.id)} />
                    {p.title} <span className="text-slate-400">(program)</span>
                  </label>
                ))}
              </div>
            </>
          )}
          <button type="button" onClick={addToOrganization} disabled={!orgId || addingOrg} className="btn-primary !py-1.5 !px-3 !text-xs w-full">
            {addingOrg ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Section: Support ticket row — status toggle ───────────────────────────────

function SupportTicketRow({ ticket, token, onUpdated }: { ticket: any; token: string; onUpdated: () => void }) {
  const [updating, setUpdating] = useState(false);
  const resolved = ticket.status === "resolved";

  async function toggleStatus() {
    setUpdating(true);
    try {
      await api.patch(`/admin/support-tickets/${ticket.id}`, { status: resolved ? "open" : "resolved" }, token);
      onUpdated();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update ticket");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div className="px-5 py-3 border-b border-slate-50 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-700">{ticket.subject}</p>
          <p className="text-xs text-slate-500 mt-0.5 whitespace-pre-wrap">{ticket.message}</p>
          <p className="text-[11px] text-slate-400 mt-1">{fmtDateTime(ticket.created_at)}</p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className={cn("badge", resolved ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200")}>
            {resolved ? "Resolved" : "Open"}
          </span>
          <button type="button" onClick={toggleStatus} disabled={updating} className="btn-outline !py-1 !px-2 !text-[11px]">
            {updating ? <Loader2 size={11} className="animate-spin" /> : resolved ? <RefreshCw size={11} /> : <CheckCircle2 size={11} />}
            {resolved ? "Reopen" : "Resolve"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Section: PAII Membership tab (own lazy fetch) ──────────────────────────────

function PaiiMembershipTab({ userId, token }: { userId: string; token: string }) {
  const fieldId = useId();
  const { data: membership, isLoading, mutate } = useSWR(
    [`/admin/users/${userId}/membership`, token],
    // Every backend response is wrapped as { success, data } by
    // TransformInterceptor, even when data is legitimately null (no
    // membership) — `r.data ?? r` falls through to the wrapper itself in
    // that case since `??` treats null as nullish, making an empty result
    // look like a truthy membership object. Check for the wrapper shape
    // explicitly instead of relying on data's own truthiness.
    ([url, t]) => api.get<any>(url, t).then((r) => (r && typeof r === "object" && "data" in r ? r.data : r)),
  );
  const { data: plansData } = useSWR(["/admin/membership-plans", token], ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r));
  const plans: any[] = (plansData ?? []).filter((p: any) => p.status === "active");

  const [planId, setPlanId] = useState("");
  const [complimentary, setComplimentary] = useState(true);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function grant() {
    if (!planId) { toast.error("Select a plan"); return; }
    if (complimentary && !reason.trim()) { toast.error("A reason is required for a complimentary grant"); return; }
    setBusy(true);
    try {
      await api.post(`/admin/users/${userId}/membership`, { plan_id: planId, complimentary, reason }, token);
      toast.success("Membership granted");
      setReason(""); setPlanId("");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to grant membership");
    } finally {
      setBusy(false);
    }
  }

  async function action(endpoint: string, body: any, successMsg: string) {
    setBusy(true);
    try {
      await api.patch(`/admin/memberships/${membership.id}/${endpoint}`, body, token);
      toast.success(successMsg);
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Action failed");
    } finally {
      setBusy(false);
    }
  }

  if (isLoading) return <Loader2 size={16} className="animate-spin text-slate-300" />;

  if (!membership) {
    return (
      <div className="card p-6 space-y-4 max-w-md">
        <p className="text-sm font-display font-bold text-navy-900">Grant a PAII Membership</p>
        <div>
          <label htmlFor={`${fieldId}-plan`} className="block text-xs font-semibold text-slate-700 mb-1.5">Plan</label>
          <select id={`${fieldId}-plan`} className="input-base" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">Select a plan…</option>
            {plans.map((p: any) => <option key={p.id} value={p.id}>{p.name} — ${Number(p.price).toFixed(2)}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={complimentary} onChange={(e) => setComplimentary(e.target.checked)} /> Complimentary (no payment)
        </label>
        {complimentary && (
          <div>
            <label htmlFor={`${fieldId}-reason`} className="block text-xs font-semibold text-slate-700 mb-1.5">Reason *</label>
            <input id={`${fieldId}-reason`} className="input-base" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Scholarship recipient" />
          </div>
        )}
        <button onClick={grant} disabled={busy} className="btn-primary !py-2 !px-4 !text-xs">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Crown size={12} />} Grant Membership
        </button>
      </div>
    );
  }

  return (
    <div className="card p-6 space-y-4 max-w-md">
      <div className="flex items-center justify-between">
        <p className="text-sm font-display font-bold text-navy-900 flex items-center gap-1.5"><Crown size={14} className="text-amber-400" /> {membership.plan?.name ?? "Unknown plan"}</p>
        <span className={cn("badge", membership.status === "active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : membership.status === "suspended" ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-slate-100 text-slate-500")}>
          {membership.status}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <Field label="Membership ID" value={membership.membership_number} />
        <Field label="Payment Status" value={membership.payment_status} />
        <Field label="Started" value={membership.started_at ? fmtDate(membership.started_at) : "—"} />
        <Field label="Expires" value={membership.expires_at ? fmtDate(membership.expires_at) : "Never"} />
      </div>
      {membership.grant_reason && <Field label="Grant Reason" value={membership.grant_reason} />}

      <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
        {membership.status === "active" && (
          <>
            <button onClick={() => {
              const days = prompt("Extend by how many days?", "30");
              if (!days) return;
              const newDate = new Date(Date.now() + parseInt(days) * 86400000).toISOString();
              action("extend", { expires_at: newDate }, "Membership extended");
            }} className="btn-outline !py-1.5 !px-3 !text-xs">Extend</button>
            <button onClick={() => {
              const r = prompt("Reason for suspending?");
              if (!r) return;
              action("suspend", { reason: r }, "Membership suspended");
            }} className="btn-outline !py-1.5 !px-3 !text-xs">Suspend</button>
            <button onClick={() => {
              const r = prompt("Reason for revoking?");
              if (!r) return;
              action("revoke", { reason: r }, "Membership revoked");
            }} className="btn-outline !py-1.5 !px-3 !text-xs text-red-500 hover:border-red-300">Revoke</button>
          </>
        )}
        {membership.status === "suspended" && (
          <button onClick={() => action("reactivate", {}, "Membership reactivated")} className="btn-outline !py-1.5 !px-3 !text-xs">Reactivate</button>
        )}
      </div>
    </div>
  );
}

// ── Section: Admin History tab (own lazy fetch) ──────────────────────────────

function AdminHistoryTab({ userId, token }: { userId: string; token: string }) {
  const { data, isLoading } = useSWR(
    [`/admin/audit-log?userId=${userId}&limit=100`, token],
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r),
  );
  const items: any[] = data?.items ?? [];

  if (isLoading) {
    return <div className="py-10 text-center"><Loader2 size={20} className="animate-spin text-slate-300 mx-auto" /></div>;
  }
  if (items.length === 0) {
    return <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">No administrative actions recorded for this user yet.</div>;
  }
  return (
    <div className="card overflow-hidden p-0">
      {items.map((it: any) => (
        <div key={it.id} className="flex items-start gap-4 px-5 py-3 border-b border-slate-50 last:border-0 text-xs">
          <History size={14} className="text-slate-400 mt-0.5 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-slate-700 font-semibold">{it.action?.replace(/_/g, " ")}</p>
            <p className="text-slate-400 mt-0.5">
              by {it.user?.profile ? fullName(it.user.profile, it.user.email) : (it.user?.email ?? "System")}
            </p>
          </div>
          <div className="text-slate-400 flex-shrink-0">{fmtDateTime(it.created_at)}</div>
        </div>
      ))}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function StudentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { accessToken, user: currentUser } = useAuthStore();
  const confirm = useConfirm();
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [downloadingReport, setDownloadingReport] = useState(false);

  const isSuperAdmin = currentUser?.role === "super_admin";
  const canManageExemptions = isSuperAdmin || (currentUser?.admin_tabs ?? []).includes("certification_exemptions");

  const { data, isLoading, error, mutate } = useSWR(
    accessToken ? [`/users/${id}/full`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token),
    { revalidateOnFocus: false },
  );

  const student = data?.data ?? data;

  // Module-by-module progress, fetched only once the Courses & Learning tab
  // is open (it reads every lesson of every course the student has).
  const { data: learningProgressRes, isLoading: learningProgressLoading } = useSWR(
    accessToken && activeTab === "courses" ? [`/users/${id}/learning-progress`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token),
    { revalidateOnFocus: false },
  );
  const learningProgress: { certifications: Record<string, LearningProgress>; courses: Record<string, LearningProgress> } | undefined =
    learningProgressRes?.data ?? learningProgressRes;

  async function toggleActive() {
    if (!student) return;
    const next = student.is_active ? "deactivate" : "activate";
    if (next === "deactivate" && !(await confirm({ description: `Disable access for ${fullName(student.profile, student.email)}? They won't be able to log in until re-enabled.`, danger: true }))) return;
    try {
      await api.patch(`/users/${id}/${next}`, {}, accessToken!);
      toast.success(student.is_active ? "Access disabled" : "Access enabled");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed");
    }
  }

  async function downloadReport() {
    setDownloadingReport(true);
    try {
      const res = await fetch(`${API_BASE}/admin/users/${id}/report`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Report generation failed");
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match?.[1] || `paii-user-report-${id}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Report downloaded");
    } catch {
      toast.error("Report generation failed");
    } finally {
      setDownloadingReport(false);
    }
  }

  if (isLoading) {
    return (
      <div className="p-10 text-center">
        <Loader2 size={24} className="animate-spin text-slate-300 mx-auto" />
        <p className="text-slate-400 text-sm mt-3">Loading student…</p>
      </div>
    );
  }
  if (error || !student) {
    return (
      <div className="p-10 text-center">
        <AlertCircle size={28} className="text-red-300 mx-auto mb-3" />
        <p className="text-slate-600 text-sm font-semibold">Could not load student</p>
        <button onClick={() => mutate()} className="btn-outline !py-1.5 !px-4 !text-xs mx-auto mt-4">
          <RefreshCw size={12} /> Retry
        </button>
      </div>
    );
  }

  const profile = student.profile;
  const enrollments: any[] = student.enrollments ?? [];
  const courseEnrollments: any[] = student.course_enrollments ?? [];
  const payments: any[] = student.payments ?? [];
  const applications: any[] = student.applications ?? [];
  const notifications: any[] = student.notifications ?? [];
  const supportTickets: any[] = student.support_tickets ?? [];
  const emails: any[] = student.emails ?? [];
  const timeline: any[] = student.activity_timeline ?? [];
  const engagement = student.engagement ?? { label: "Unknown", rule: "" };
  const trackingGaps: string[] = student.activity_tracking_gaps ?? [];
  const certifiedEnrollments = enrollments.filter((e) => e.certificate);

  const certsIssued = enrollments.filter((e) => e.certificate).length;
  const certsActive = enrollments.filter((e) => e.certificate?.status === "active").length;
  const lifetimeSpend = payments
    .filter((p) => p.status === "succeeded")
    .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

  // Enrollments are already ordered enrolled_at desc, so the first org-linked
  // one is the most recent — mirrors the list pages' enrolled_via_organization
  // badge, but here we know the specific org row (id + name), not just a name.
  const primaryOrg = enrollments.find((e) => e.organization)?.organization ?? null;
  // last_organization is set on join and deliberately never cleared when an
  // org admin removes the enrollment — this is the only trace left once a
  // student has no live org-linked enrollment at all.
  const previouslyOrg = !primaryOrg ? (student.last_organization ?? null) : null;

  const summarySentence = `${fullName(profile, student.email)} joined on ${fmtDate(student.created_at)}. `
    + `They have ${enrollments.length} certification enrollment${enrollments.length === 1 ? "" : "s"} `
    + `(${certsActive} active certificate${certsActive === 1 ? "" : "s"}), `
    + `${courseEnrollments.length} prep course enrollment${courseEnrollments.length === 1 ? "" : "s"}, `
    + `and ${applications.length} application${applications.length === 1 ? "" : "s"} on file. `
    + `Lifetime payments total ${fmtMoney(lifetimeSpend)}. `
    + `Last login: ${fmtDate(student.last_login_at)}.`;

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <Link href="/students" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-700 transition-colors">
          <ArrowLeft size={13} /> Back to Students
        </Link>
        <button onClick={downloadReport} disabled={downloadingReport} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60">
          {downloadingReport ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          {downloadingReport ? "Generating report…" : "Download Complete User Report"}
        </button>
      </div>

      {/* Header card */}
      <div className="card p-6">
        <div className="flex items-start gap-5 flex-wrap">
          <div className="w-16 h-16 rounded-2xl bg-navy-100 text-navy-700 flex items-center justify-center text-2xl font-black flex-shrink-0">
            {fullName(profile, student.email).charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <h1 className="text-xl font-display font-black text-navy-900">{fullName(profile, student.email)}</h1>
              <span className={cn("badge", student.is_active ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700")}>
                {student.is_active ? "Active" : "Disabled"}
              </span>
              <button
                onClick={toggleActive}
                className="text-xs font-semibold text-slate-500 hover:text-navy-700 underline underline-offset-2"
              >
                {student.is_active ? "Disable access" : "Enable access"}
              </button>
              {!student.email_verified && <span className="badge bg-amber-50 text-amber-700">Email unverified</span>}
              {primaryOrg && (
                <Link
                  href={`/organizations/${primaryOrg.id}`}
                  className="badge bg-indigo-100 text-indigo-700 hover:bg-indigo-200 transition-colors flex items-center gap-1"
                >
                  <Building2 size={10} /> {primaryOrg.name}
                </Link>
              )}
              {previouslyOrg && (
                <Link
                  href={`/organizations/${previouslyOrg.id}`}
                  className="badge bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors flex items-center gap-1"
                  title={`No longer enrolled — was previously with ${previouslyOrg.name}`}
                >
                  <Building2 size={10} /> Previously: {previouslyOrg.name}
                </Link>
              )}
            </div>
            <div className="flex items-center gap-4 flex-wrap text-xs text-slate-500">
              <span className="flex items-center gap-1"><Mail size={11} /> {student.email}</span>
              {profile?.phone && <span className="flex items-center gap-1"><Phone size={11} /> {profile.phone}</span>}
              {profile?.country && <span className="flex items-center gap-1"><MapPin size={11} /> {profile.country}</span>}
              {profile?.pai_id && <span className="font-mono">PAI ID: {profile.pai_id}</span>}
            </div>
            {(profile?.job_title || profile?.company) && (
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                <Briefcase size={11} /> {[profile?.job_title, profile?.company].filter(Boolean).join(" at ")}
              </p>
            )}
            {(profile?.university || profile?.degree_program) && (
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                <Building2 size={11} /> {[profile?.degree_program, profile?.university].filter(Boolean).join(", ")}
              </p>
            )}
            <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
              <Calendar size={11} /> Joined {fmtDate(student.created_at)} · Last login {fmtDate(student.last_login_at)}
            </p>
          </div>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 pb-px">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors",
                active ? "border-teal-600 text-teal-700" : "border-transparent text-slate-500 hover:text-slate-700",
              )}
            >
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      {/* Overview */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="card p-5">
            <p className="text-sm text-slate-700 leading-relaxed">{summarySentence}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="text-center px-4 py-3 rounded-xl bg-slate-50 border border-slate-100">
              <p className="text-lg font-black text-navy-900">{enrollments.length}</p>
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Certifications</p>
            </div>
            <div className="text-center px-4 py-3 rounded-xl bg-slate-50 border border-slate-100">
              <p className="text-lg font-black text-navy-900">{certsActive}/{certsIssued}</p>
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Active Certs</p>
            </div>
            <div className="text-center px-4 py-3 rounded-xl bg-slate-50 border border-slate-100">
              <p className="text-lg font-black text-navy-900">{courseEnrollments.length}</p>
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Prep Courses</p>
            </div>
            <div className="text-center px-4 py-3 rounded-xl bg-slate-50 border border-slate-100">
              <p className="text-lg font-black text-navy-900">{applications.length}</p>
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Applications</p>
            </div>
            <div className="text-center px-4 py-3 rounded-xl bg-slate-50 border border-slate-100">
              <p className="text-lg font-black text-navy-900">{fmtMoney(lifetimeSpend)}</p>
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Lifetime Spend</p>
            </div>
          </div>

          <div className="card p-5">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Engagement</p>
            <div className="flex items-center gap-2 mb-2">
              <span className={cn("badge", ENGAGEMENT_COLOR[engagement.label] ?? "bg-slate-100 text-slate-500")}>{engagement.label}</span>
            </div>
            <p className="text-xs text-slate-500">{engagement.rule}</p>
          </div>
        </div>
      )}

      {/* Personal Information */}
      {activeTab === "personal" && (
        <div className="card p-6 space-y-6">
          <PersonalInfoSection userId={id as string} profile={profile} email={student.email} token={accessToken!} onSaved={mutate} />

          {Array.isArray(profile?.education_entries) && profile.education_entries.length > 0 && (
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Education History</p>
              <ul className="space-y-1.5">
                {profile.education_entries.map((ed: any, i: number) => (
                  <li key={i} className="text-sm text-slate-700">
                    <span className="font-semibold">{ed.degree || "—"}</span>{ed.field && ` in ${ed.field}`}{ed.institution && ` · ${ed.institution}`}
                    {(ed.start_year || ed.end_year) && <span className="text-slate-400"> ({ed.start_year ?? "?"}–{ed.end_year ?? "present"})</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Work History</p>
            {Array.isArray(profile?.experience_entries) && profile.experience_entries.length > 0 ? (
              <ul className="space-y-1.5">
                {profile.experience_entries.map((exp: any, i: number) => (
                  <li key={i} className="text-sm text-slate-700">
                    <span className="font-semibold">{exp.title || "—"}</span>{exp.company && ` · ${exp.company}`}
                    {exp.location && ` · ${exp.location}`}
                  </li>
                ))}
              </ul>
            ) : nd(null)}
          </div>

          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Addresses</p>
            {Array.isArray(profile?.addresses) && profile.addresses.length > 0 ? (
              <ul className="space-y-1.5">
                {profile.addresses.map((a: any, i: number) => (
                  <li key={i} className="text-sm text-slate-700">
                    {a.label && <span className="font-semibold">{a.label}: </span>}
                    {[a.line1, a.line2, a.city, a.state, a.zip, a.country].filter(Boolean).join(", ")}
                  </li>
                ))}
              </ul>
            ) : nd(null)}
          </div>

          <AdminNotesSection userId={id as string} token={accessToken!} />
        </div>
      )}

      {/* Applications */}
      {activeTab === "applications" && (
        applications.length === 0 ? (
          <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
            No applications on file.
          </div>
        ) : (
          <div className="space-y-4">
            {applications.map((a) => <ApplicationCard key={a.id} application={a} />)}
          </div>
        )
      )}

      {/* Courses & Learning */}
      {activeTab === "courses" && (
        <div className="space-y-6">
          <div>
            <h2 className="text-sm font-black text-navy-900 uppercase tracking-widest flex items-center gap-2 mb-3">
              <GraduationCap size={16} className="text-amber-500" /> Certification Programs
            </h2>
            {enrollments.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
                No certification enrollments yet.
              </div>
            ) : (
              <div className="space-y-4">
                {enrollments.map((e) => (
                  <CertificationCard
                    key={e.id}
                    enrollment={e}
                    token={accessToken!}
                    studentName={fullName(profile, student.email)}
                    onRefresh={() => mutate()}
                    canManageExemptions={canManageExemptions}
                    isSuperAdmin={isSuperAdmin}
                    progress={learningProgress?.certifications?.[e.id]}
                    progressLoading={learningProgressLoading}
                  />
                ))}
              </div>
            )}
          </div>

          <div>
            <h2 className="text-sm font-black text-navy-900 uppercase tracking-widest flex items-center gap-2 mb-3">
              <BookOpen size={16} className="text-teal-500" /> Prep Courses
            </h2>
            {courseEnrollments.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
                No prep course enrollments yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {courseEnrollments.map((ce) => (
                  <CourseCard
                    key={ce.id}
                    enrollment={ce}
                    token={accessToken!}
                    studentName={fullName(profile, student.email)}
                    onRefresh={() => mutate()}
                    progress={learningProgress?.courses?.[ce.course?.id]}
                    progressLoading={learningProgressLoading}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Behaviour & Activity */}
      {activeTab === "behaviour" && (
        <div className="space-y-5">
          <div className="card p-5">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Engagement</p>
            <div className="flex items-center gap-2 mb-2">
              <span className={cn("badge", ENGAGEMENT_COLOR[engagement.label] ?? "bg-slate-100 text-slate-500")}>{engagement.label}</span>
            </div>
            <p className="text-xs text-slate-500">{engagement.rule}</p>
          </div>

          <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
            <Info size={14} className="flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold mb-1">Not currently tracked</p>
              <ul className="list-disc list-inside space-y-0.5">
                {trackingGaps.map((g, i) => <li key={i}>{g}</li>)}
              </ul>
            </div>
          </div>

          <div>
            <h2 className="text-sm font-black text-navy-900 uppercase tracking-widest flex items-center gap-2 mb-3">
              <Activity size={16} className="text-teal-500" /> Activity Timeline
            </h2>
            {timeline.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
                No recorded activity yet.
              </div>
            ) : (
              <div className="card overflow-hidden p-0">
                {timeline.map((ev: any, i: number) => {
                  const Icon = TIMELINE_ICON[ev.type] ?? Clock;
                  return (
                    <div key={i} className="flex items-start gap-3 px-5 py-3 border-b border-slate-50 last:border-0 text-xs">
                      <Icon size={14} className="text-slate-400 mt-0.5 flex-shrink-0" />
                      <div className="flex-1 min-w-0 text-slate-700">{ev.description}</div>
                      <div className="text-slate-400 flex-shrink-0">{fmtDateTime(ev.at)}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Certificates */}
      {activeTab === "certificates" && (
        certifiedEnrollments.length === 0 ? (
          <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
            No certificates issued yet.
          </div>
        ) : (
          <div className="space-y-4">
            {certifiedEnrollments.map((e) => <CertificateMiniCard key={e.id} enrollment={e} />)}
          </div>
        )
      )}

      {/* Payments */}
      {activeTab === "payments" && (
        payments.length === 0 ? (
          <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
            No payments on record.
          </div>
        ) : (
          <div className="card overflow-hidden p-0">
            <div className="flex items-center gap-4 px-5 py-2.5 border-b border-slate-100 bg-slate-50/80">
              <div className="flex-1 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Description</div>
              <div className="hidden sm:block text-[10px] font-bold text-slate-400 uppercase tracking-widest w-28">Type</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest w-20 text-right">Amount</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest w-24 text-right">Status</div>
              <div className="hidden md:block text-[10px] font-bold text-slate-400 uppercase tracking-widest w-24 text-right">Date</div>
              <div className="w-8" />
            </div>
            {payments.map((p) => (
              <div key={p.id} className="flex items-center gap-4 px-5 py-3 border-b border-slate-50 last:border-0 text-xs">
                <div className="flex-1 min-w-0">
                  <p className="text-slate-700 truncate">{p.description ?? "—"}</p>
                  {p.failure_reason && <p className="text-red-500 text-[11px] mt-0.5">{p.failure_reason}</p>}
                  {p.refund_amount != null && Number(p.refund_amount) > 0 && (
                    <p className="text-slate-400 text-[11px] mt-0.5">Refunded {fmtMoney(p.refund_amount, p.currency)} on {fmtDate(p.refunded_at)}</p>
                  )}
                </div>
                <div className="hidden sm:block text-slate-500 w-28 flex-shrink-0">{PAYMENT_TYPE_LABEL[p.type] ?? p.type}</div>
                <div className="text-slate-800 font-semibold w-20 text-right flex-shrink-0">{fmtMoney(p.amount, p.currency)}</div>
                <div className="w-24 text-right flex-shrink-0">
                  <span className={cn("badge", PAYMENT_STATUS_COLOR[p.status] ?? "bg-slate-100 text-slate-500")}>{p.status?.replace(/_/g, " ")}</span>
                </div>
                <div className="hidden md:block text-slate-400 w-24 text-right flex-shrink-0">{fmtDate(p.created_at)}</div>
                <div className="w-8 text-right flex-shrink-0">
                  {p.stripe_payment_intent_id && (
                    <a href={`https://dashboard.stripe.com/payments/${p.stripe_payment_intent_id}`} target="_blank" rel="noreferrer" title="View in Stripe" className="text-slate-300 hover:text-navy-600">
                      <ExternalLink size={13} />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Membership */}
      {activeTab === "membership" && (
        <div className="space-y-4">
          <MembershipAllocationControls
            userId={id as string}
            email={student.email}
            firstName={profile?.first_name}
            lastName={profile?.last_name}
            token={accessToken!}
            onSaved={mutate}
          />
          {student.lab_sandbox_access && (
            <div className="card p-5">
              <p className="text-sm font-display font-bold text-navy-900 mb-3">Lab Sandbox Access</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <Field label="Status" value={<span className="capitalize">{student.lab_sandbox_access.status}</span>} />
                <Field label="Expires" value={fmtDate(student.lab_sandbox_access.expires_at)} />
                <Field label="Renews Automatically" value={student.lab_sandbox_access.cancel_at_period_end ? "No — will not renew" : "Yes"} />
              </div>
            </div>
          )}
          {(student.affiliation?.organization_name || student.affiliation?.institution_name) && (
            <div className="card p-5">
              <p className="text-sm font-display font-bold text-navy-900 mb-3">Organization / Institution</p>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Organization" value={student.affiliation?.organization_name} />
                <Field label="Institution" value={student.affiliation?.institution_name} />
              </div>
            </div>
          )}
          {!student.lab_sandbox_access && !student.affiliation?.organization_name && !student.affiliation?.institution_name && (
            <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
              No membership — independent student.
            </div>
          )}
        </div>
      )}

      {/* PAII Membership */}
      {activeTab === "paii_membership" && (
        <PaiiMembershipTab userId={id as string} token={accessToken!} />
      )}

      {/* Communications */}
      {activeTab === "communications" && (
        <div className="space-y-4">
          <div className="flex items-start gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-xl px-4 py-3">
            <Info size={14} className="flex-shrink-0 mt-0.5" />
            Emails are recorded from December 28, 2026 onward (subject and delivery only, not the message itself). Earlier emails were sent but not recorded.
          </div>

          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Emails Sent ({emails.length})</p>
            {emails.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
                No emails recorded yet.
              </div>
            ) : (
              <div className="card overflow-hidden p-0">
                {emails.map((e: any) => (
                  <div key={e.id} className="flex items-start gap-3 px-5 py-3 border-b border-slate-50 last:border-0 text-xs">
                    <Mail size={14} className={cn("mt-0.5 flex-shrink-0", e.status === "sent" ? "text-teal-500" : "text-red-400")} />
                    <div className="flex-1 min-w-0">
                      <p className="text-slate-700 font-semibold truncate">{e.subject}</p>
                      <p className="text-slate-400 mt-0.5 truncate">
                        {emailTypeLabel(e.template)} · to {e.to_email}
                      </p>
                      {e.status !== "sent" && e.error && (
                        <p className="text-red-500 mt-0.5 break-words">{e.error}</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      <span className={cn(
                        "text-[10px] font-semibold px-2 py-0.5 rounded-full",
                        e.status === "sent" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600",
                      )}>
                        {e.status === "sent" ? "Delivered to provider" : "Failed"}
                      </span>
                      <span className="text-slate-400">{fmtDateTime(e.created_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Support Tickets</p>
            {supportTickets.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
                No support tickets on record.
              </div>
            ) : (
              <div className="card overflow-hidden p-0">
                {supportTickets.map((ticket: any) => (
                  <SupportTicketRow key={ticket.id} ticket={ticket} token={accessToken!} onUpdated={mutate} />
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">In-App Notifications</p>
            {notifications.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-2xl py-10 text-center text-slate-400 text-sm">
                No in-app notifications on record.
              </div>
            ) : (
              <div className="card overflow-hidden p-0">
                {notifications.map((n: any) => (
                  <div key={n.id} className="flex items-start gap-3 px-5 py-3 border-b border-slate-50 last:border-0 text-xs">
                    <Bell size={14} className={cn("mt-0.5 flex-shrink-0", n.read ? "text-slate-300" : "text-teal-500")} />
                    <div className="flex-1 min-w-0">
                      <p className="text-slate-700 font-semibold">{n.title}</p>
                      <p className="text-slate-500 mt-0.5">{n.body}</p>
                    </div>
                    <div className="text-slate-400 flex-shrink-0">{fmtDateTime(n.created_at)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin History */}
      {activeTab === "admin_history" && (
        <AdminHistoryTab userId={id as string} token={accessToken!} />
      )}
    </div>
  );
}
