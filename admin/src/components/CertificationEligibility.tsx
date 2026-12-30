"use client";

import useSWR from "swr";
import { Loader2, AlertCircle } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data ?? r);
}

const EXAM_STATUS_LABEL: Record<string, string> = {
  required: "Required", passed: "Passed", failed: "Failed", exempt: "Exempt",
};
const EXAM_STATUS_COLOR: Record<string, string> = {
  required: "bg-slate-100 text-slate-500 border border-slate-200",
  passed: "bg-emerald-50 text-emerald-700 border border-emerald-100",
  failed: "bg-red-50 text-red-600 border border-red-100",
  exempt: "bg-violet-50 text-violet-600 border border-violet-100",
};
const FEE_STATUS_COLOR: Record<string, string> = {
  waived: "bg-violet-50 text-violet-600 border border-violet-100",
  paid: "bg-emerald-50 text-emerald-700 border border-emerald-100",
  unpaid: "bg-amber-50 text-amber-700 border border-amber-100",
  failed: "bg-red-50 text-red-600 border border-red-100",
};

// Read-only view of the four independent, never-interchangeable statuses
// the centralized eligibility engine tracks: exam status, fee status,
// course completion, and certificate issuance — surfaced exactly as the
// backend computes them, never re-derived client-side.
// Names what is behind "Required course(s) not yet completed": each required
// course still blocking, with why the student can't simply finish it, plus
// the certification's own content if that is what's short of 100%.
function requiredCourseNote(c: any): string {
  if (c.course_status === "archived") return c.is_free || c.purchased ? "archived; the student keeps access" : "archived and can no longer be bought; restore it or exempt the student";
  if (c.course_status === "draft") return "draft, not visible to students; publish it or exempt the student";
  if (!c.purchased) return "paid course, not purchased yet";
  return c.is_free ? "included free, in progress" : "purchased, in progress";
}

function CourseBlockers({ data }: { data: any }) {
  const courses: any[] = data.incomplete_required_courses ?? [];
  const contentShort = typeof data.content_progress === "number" && data.content_progress < 100;
  if (!courses.length && !contentShort) return null;
  return (
    <ul className="list-[circle] list-inside ml-4 mt-0.5 space-y-0.5">
      {courses.map((c) => (
        <li key={c.course_id}>
          <span className="font-medium">{c.course_title}</span> ({requiredCourseNote(c)})
        </li>
      ))}
      {contentShort && <li>Certification lessons {data.content_progress}% complete</li>}
    </ul>
  );
}

export function CertificationEligibility({ enrollmentId, token }: { enrollmentId: string; token: string }) {
  const { data, isLoading } = useSWR(
    token ? [`/certificates/${enrollmentId}/eligibility`, token] : null,
    ([url, t]) => fetcher(url, t),
  );

  if (isLoading) {
    return <div className="py-3 flex justify-center"><Loader2 size={14} className="animate-spin text-slate-300" /></div>;
  }
  if (!data) return null;

  const feeStatus = data.fee_waived ? "waived"
    : data.certification_payment_status === "failed" ? "failed"
    : data.fee_paid ? "paid" : "unpaid";

  return (
    <div className="rounded-xl border border-slate-200 p-4 bg-white space-y-3">
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Certification Eligibility</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-1">Courses</p>
          <span className={cn("badge", data.course_completion ? "bg-emerald-50 text-emerald-700 border border-emerald-100" : "bg-slate-100 text-slate-500 border border-slate-200")}>
            {data.course_completion ? "Completed" : "Incomplete"}
          </span>
        </div>
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-1">Exam</p>
          <span className={cn("badge", EXAM_STATUS_COLOR[data.exam_status] ?? "bg-slate-100 text-slate-500")}>
            {EXAM_STATUS_LABEL[data.exam_status] ?? data.exam_status}
          </span>
          {data.exam_exempt && data.exam_exempt_reason && (
            <p className="text-[10px] text-slate-400 mt-1 truncate" title={data.exam_exempt_reason}>"{data.exam_exempt_reason}"</p>
          )}
        </div>
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-1">Certification Fee</p>
          <span className={cn("badge", FEE_STATUS_COLOR[feeStatus])}>
            {feeStatus === "waived" ? "Waived" : feeStatus === "failed" ? "Payment Failed" : feeStatus === "paid" ? "Paid" : "Unpaid"}
          </span>
          {data.fee_waived && data.fee_waived_reason && (
            <p className="text-[10px] text-slate-400 mt-1 truncate" title={data.fee_waived_reason}>"{data.fee_waived_reason}"</p>
          )}
        </div>
        <div>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-[10px] mb-1">Certificate</p>
          <span className={cn("badge", data.certificate_issued ? "bg-emerald-50 text-emerald-700 border border-emerald-100" : "bg-slate-100 text-slate-500 border border-slate-200")}>
            {data.certificate_issued ? "Issued" : "Not Issued"}
          </span>
        </div>
      </div>
      {!data.eligible_to_issue && data.blocking_reasons?.length > 0 && (
        <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
          <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
          <ul className="list-disc list-inside space-y-0.5">
            {data.blocking_reasons.map((r: string, i: number) => (
              <li key={i}>
                {r}
                {r.startsWith("Required course") && <CourseBlockers data={data} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
