"use client";

import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ClipboardCheck, Loader2, ShieldCheck, GraduationCap } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";

type StaffRow = { id: string; email: string; role: string; is_active: boolean; last_login_at: string | null; admin_tabs: string[] | "all" };
type InstitutionRow = { id: string; name: string; status: string; owners_admins: { id: string; role: string; status: string; user: { email: string } }[] };
type Overview = { staff: StaffRow[]; institutions: InstitutionRow[] };
type ReviewLog = { id: string; reviewed_by_user_id: string; notes: string; created_at: string };

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data);
}

function fmtDate(d: string | null) {
  if (!d) return "Never";
  return new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function AccessReviewPage() {
  const { accessToken, refreshTokens, user } = useAuthStore();
  const { data: overview } = useSWR<Overview>(
    accessToken ? ["/access-review/overview", accessToken] : null,
    ([url, t]: [string, string]) => fetcher(url, t)
  );
  const { data: history, mutate: mutateHistory } = useSWR<ReviewLog[]>(
    accessToken ? ["/access-review/history", accessToken] : null,
    ([url, t]: [string, string]) => fetcher(url, t)
  );

  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function callWithRefresh<T>(fn: (token: string) => Promise<T>): Promise<T> {
    let token = accessToken!;
    try {
      return await fn(token);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const ok = await refreshTokens();
        if (!ok) throw new Error("Session expired — please sign in again");
        token = useAuthStore.getState().accessToken!;
        return await fn(token);
      }
      throw err;
    }
  }

  async function handleRecordReview(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await callWithRefresh((token) => api.post<any>("/access-review", { notes }, token));
      toast.success("Review recorded");
      setNotes("");
      await mutateHistory();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to record review");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <ClipboardCheck size={20} className="text-navy-600" />
          <h1 className="text-2xl font-display font-black text-navy-900">Quarterly Access Review</h1>
        </div>
        <p className="text-slate-500 text-sm">
          Confirm every PAII staff account and institution owner/admin still needs the access they have, then record the review.
        </p>
      </div>

      <div className="card p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck size={16} className="text-navy-600" />
          <h2 className="font-semibold text-navy-900">PAII Staff ({overview?.staff.length ?? "…"})</h2>
        </div>
        <div className="space-y-2">
          {overview?.staff.map((s) => (
            <div key={s.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 bg-slate-50/60 text-sm">
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-slate-800 truncate">{s.email}</div>
                <div className="text-xs text-slate-400">
                  {s.role} · {s.admin_tabs === "all" ? "all tabs" : `${s.admin_tabs.length} tab(s)`} · last login {fmtDate(s.last_login_at)}
                </div>
              </div>
              <span className={`text-xs font-semibold px-2 py-1 rounded ${s.is_active ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"}`}>
                {s.is_active ? "Active" : "Inactive"}
              </span>
            </div>
          ))}
          {!overview && <p className="text-xs text-slate-400">Loading…</p>}
        </div>
      </div>

      <div className="card p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <GraduationCap size={16} className="text-navy-600" />
          <h2 className="font-semibold text-navy-900">Institution Owners &amp; Admins</h2>
        </div>
        <div className="space-y-3">
          {overview?.institutions.filter((i) => i.owners_admins.length > 0).map((inst) => (
            <div key={inst.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60">
              <div className="text-sm font-semibold text-slate-800 mb-1.5">{inst.name}</div>
              <div className="flex flex-wrap gap-1.5">
                {inst.owners_admins.map((m) => (
                  <span key={m.id} className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-600">
                    {m.user.email} <span className="text-slate-400">({m.role}, {m.status})</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
          {!overview && <p className="text-xs text-slate-400">Loading…</p>}
        </div>
      </div>

      <div className="card p-6 mb-6">
        <h2 className="font-semibold text-navy-900 mb-4">Record This Review</h2>
        <form onSubmit={handleRecordReview} className="space-y-3">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
            className="input-base h-24 resize-none" placeholder="Anything notable — access revoked, accounts flagged, etc. (optional)" />
          <button type="submit" disabled={saving} className="btn-primary !py-2 !text-sm disabled:opacity-60">
            {saving ? <Loader2 size={14} className="animate-spin" /> : "Record Completed Review"}
          </button>
        </form>
      </div>

      <div className="card p-6">
        <h2 className="font-semibold text-navy-900 mb-4">Review History</h2>
        <div className="space-y-2">
          {history?.map((h) => (
            <div key={h.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60 text-sm">
              <div className="text-xs text-slate-400 mb-1">{new Date(h.created_at).toLocaleString()}{h.reviewed_by_user_id === user?.id ? " · you" : ""}</div>
              {h.notes && <div className="text-slate-700">{h.notes}</div>}
              {!h.notes && <div className="text-slate-400 italic">No notes</div>}
            </div>
          ))}
          {history && history.length === 0 && <p className="text-xs text-slate-400">No reviews recorded yet.</p>}
        </div>
      </div>
    </div>
  );
}
