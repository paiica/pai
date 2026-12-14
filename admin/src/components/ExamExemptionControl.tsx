"use client";

import { useState } from "react";
import useSWR from "swr";
import { GraduationCap, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data ?? r);
}

// Lets an authorized admin grant or revoke a direct exam exemption on this
// enrollment — distinct from the institution-deal exemption flow, this is a
// single-step grant any admin with the certification_exemptions permission
// can apply to any student. Reused shape from RequiredCourseWaivers.tsx.
export function ExamExemptionControl({ enrollmentId, token, canManage }: {
  enrollmentId: string; token: string; canManage: boolean;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const { data, mutate } = useSWR(
    token ? [`/certificates/${enrollmentId}/eligibility`, token] : null,
    ([url, t]) => fetcher(url, t),
  );

  if (!canManage) return null;

  const exempt = !!data?.exam_exempt;

  async function toggle() {
    setBusy(true);
    try {
      if (exempt) {
        await api.delete(`/certificates/${enrollmentId}/exam-exemption`, token, { reason: reason || undefined });
        toast.success("Exam exemption revoked");
      } else {
        if (!reason.trim()) {
          toast.error("A reason is required to grant an exam exemption");
          setBusy(false);
          return;
        }
        await api.put(`/certificates/${enrollmentId}/exam-exemption`, { reason }, token);
        toast.success("Exam exemption granted");
      }
      setReason("");
      mutate();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to update exam exemption");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-3 mt-1 border-t border-slate-200">
      <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
          <GraduationCap size={12} /> Exam Exemption
        </p>
        <label className="flex items-center gap-2 cursor-pointer text-xs">
          <input
            type="checkbox"
            checked={exempt}
            disabled={busy}
            onChange={(e) => { e.stopPropagation(); toggle(); }}
            onClick={(e) => e.stopPropagation()}
            className="accent-navy-600"
          />
          <span className={cn("badge", exempt ? "bg-violet-50 text-violet-600 border border-violet-100" : "bg-slate-100 text-slate-500 border border-slate-200")}>
            {busy ? <Loader2 size={11} className="animate-spin" /> : exempt ? "Exempt" : "Required"}
          </span>
        </label>
      </div>
      {!exempt && (
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          placeholder="Reason for exemption (required to grant)"
          className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-gold-400 bg-white"
        />
      )}
      {exempt && data?.exam_exempt_reason && (
        <p className="text-[10px] text-slate-400 mt-1">Reason: "{data.exam_exempt_reason}"</p>
      )}
    </div>
  );
}
