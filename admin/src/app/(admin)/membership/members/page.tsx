"use client";

import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { Download, ChevronLeft, ChevronRight, Users, AlertCircle, RefreshCw } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

export default function MembershipMembersPage() {
  const { accessToken } = useAuthStore();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");

  const params = new URLSearchParams({ page: String(page), limit: "30" });
  if (q) params.set("q", q);
  if (status) params.set("status", status);

  const { data, isLoading, error, mutate } = useSWR(
    accessToken ? [`/admin/memberships?${params.toString()}`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );

  const items: any[] = data?.items ?? [];
  const total: number = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 30));

  async function exportCsv() {
    const exportParams = new URLSearchParams();
    if (q) exportParams.set("q", q);
    if (status) exportParams.set("status", status);
    const res = await fetch(`${API_BASE}/admin/memberships/export?${exportParams.toString()}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `members-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Members</h1>
          <p className="text-slate-500 text-sm mt-0.5">Search, filter, and export every PAII membership</p>
        </div>
        <button onClick={exportCsv} className="btn-outline !py-2 !px-4 !text-xs"><Download size={13} /> Export CSV</button>
      </div>

      <div className="flex items-center gap-3">
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
          placeholder="Search by name or email…"
          className="input-base !py-2 !w-64 text-sm"
        />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="input-base !py-2 !w-auto text-sm">
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
          <option value="suspended">Suspended</option>
          <option value="cancelled">Cancelled</option>
          <option value="pending">Pending</option>
        </select>
      </div>

      {isLoading ? (
        <div className="card p-12 text-center text-slate-400">Loading…</div>
      ) : error ? (
        <div className="card p-12 text-center">
          <AlertCircle size={32} className="text-red-300 mx-auto mb-3" />
          <p className="text-slate-600 text-sm font-semibold">Could not load members</p>
          <p className="text-slate-400 text-xs mt-1 mb-4">Make sure the API server is running.</p>
          <button onClick={() => mutate()} className="btn-outline !py-1.5 !px-4 !text-xs mx-auto">
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="card p-12 text-center">
          <Users size={32} className="text-slate-200 mx-auto mb-3" />
          <p className="font-semibold text-slate-500">No matching members</p>
        </div>
      ) : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100">
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Member</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Plan</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Started</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Expires</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Status</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3">
                    <Link href={`/students/${m.user.id}`} className="text-navy-600 hover:underline font-semibold">
                      {m.user.profile?.first_name ? `${m.user.profile.first_name} ${m.user.profile.last_name ?? ""}` : m.user.email}
                    </Link>
                    <p className="text-xs text-slate-400">{m.user.email}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{m.plan.name}</td>
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtDate(m.started_at)}</td>
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtDate(m.expires_at)}</td>
                  <td className="px-4 py-3">
                    <span className={cn("badge", m.status === "active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : m.status === "suspended" ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-slate-100 text-slate-500")}>
                      {m.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={cn("badge", m.payment_status === "complimentary" ? "bg-purple-50 text-purple-700 border-purple-200" : "bg-slate-100 text-slate-500")}>
                      {m.payment_status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="btn-outline !p-2 disabled:opacity-40"><ChevronLeft size={14} /></button>
          <span className="text-sm text-slate-500">Page {page} of {totalPages}</span>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="btn-outline !p-2 disabled:opacity-40"><ChevronRight size={14} /></button>
        </div>
      )}
    </div>
  );
}
