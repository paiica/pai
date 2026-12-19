"use client";

import { useState } from "react";
import useSWR from "swr";
import { Download } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

function fmtMoney(v: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(v);
}

export default function MembershipReportsPage() {
  const { accessToken } = useAuthStore();
  const { data: overview } = useSWR(accessToken ? ["/admin/memberships/overview", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));
  const { data: plansData } = useSWR(accessToken ? ["/admin/membership-plans", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));
  const plans: any[] = plansData ?? [];

  const [planFilter, setPlanFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  async function exportCsv() {
    const params = new URLSearchParams();
    if (planFilter) params.set("plan_id", planFilter);
    if (statusFilter) params.set("status", statusFilter);
    const res = await fetch(`${API_BASE}/admin/memberships/export?${params.toString()}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `membership-report-${new Date().toISOString().split("T")[0]}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  if (!overview) return <div className="p-8 text-center text-slate-400">Loading…</div>;

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Membership Reports</h1>
        <p className="text-slate-500 text-sm mt-0.5">Revenue, renewals, and conversion — filterable and exportable</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card p-4"><p className="text-[10px] font-bold text-slate-400 uppercase">New Members</p><p className="text-xl font-black text-navy-900">{overview.total_members}</p></div>
        <div className="card p-4"><p className="text-[10px] font-bold text-slate-400 uppercase">Active</p><p className="text-xl font-black text-navy-900">{overview.active_members}</p></div>
        <div className="card p-4"><p className="text-[10px] font-bold text-slate-400 uppercase">Cancelled/Expired</p><p className="text-xl font-black text-navy-900">{overview.expired_memberships}</p></div>
        <div className="card p-4"><p className="text-[10px] font-bold text-slate-400 uppercase">Conversion (Paid/Total)</p><p className="text-xl font-black text-navy-900">{overview.total_members > 0 ? Math.round((overview.paid_memberships / overview.total_members) * 100) : 0}%</p></div>
      </div>

      <div className="card p-5">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest mb-3">Revenue by Plan</p>
        <div className="space-y-2">
          {overview.plan_distribution.map((p: any) => (
            <div key={p.plan_id} className="flex items-center justify-between text-sm">
              <span className="text-slate-700">{p.plan_name}</span>
              <span className="text-slate-400">{p.count} member(s)</span>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 mt-3">Monthly: {fmtMoney(overview.monthly_revenue)} · Annual: {fmtMoney(overview.annual_revenue)} — complimentary memberships excluded from both.</p>
      </div>

      <div className="card p-5 space-y-3">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Export</p>
        <div className="flex items-center gap-3">
          <select className="input-base !py-2 !w-auto text-sm" value={planFilter} onChange={(e) => setPlanFilter(e.target.value)}>
            <option value="">All Plans</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="input-base !py-2 !w-auto text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="suspended">Suspended</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <button onClick={exportCsv} className="btn-primary !py-2 !px-4 !text-xs"><Download size={12} /> Export CSV</button>
        </div>
      </div>
    </div>
  );
}
