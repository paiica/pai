"use client";

import useSWR from "swr";
import { Users, UserCheck, UserX, UserMinus, DollarSign, Gift, Calendar, PieChart } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

function fmtMoney(v: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(v);
}

function StatCard({ icon: Icon, value, label }: { icon: any; value: string | number; label: string }) {
  return (
    <div className="card p-5 text-center">
      <Icon size={18} className="text-navy-400 mx-auto mb-2" />
      <p className="text-xl font-black text-navy-900">{value}</p>
      <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold mt-0.5">{label}</p>
    </div>
  );
}

export default function MembershipOverviewPage() {
  const { accessToken } = useAuthStore();
  const { data, isLoading } = useSWR(
    accessToken ? ["/admin/memberships/overview", accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );

  if (isLoading || !data) {
    return <div className="p-8 text-center text-slate-400">Loading…</div>;
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Membership Overview</h1>
        <p className="text-slate-500 text-sm mt-0.5">Real-time membership stats across the platform</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <StatCard icon={Users} value={data.total_members} label="Total Members" />
        <StatCard icon={UserCheck} value={data.active_members} label="Active" />
        <StatCard icon={UserX} value={data.expired_memberships} label="Expired" />
        <StatCard icon={UserMinus} value={data.suspended_memberships} label="Suspended" />
        <StatCard icon={DollarSign} value={data.paid_memberships} label="Paid" />
        <StatCard icon={Gift} value={data.complimentary_memberships} label="Complimentary" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="card p-5">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Monthly Revenue</p>
          <p className="text-2xl font-black text-navy-900">{fmtMoney(data.monthly_revenue)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Complimentary memberships excluded</p>
        </div>
        <div className="card p-5">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Annual Revenue</p>
          <p className="text-2xl font-black text-navy-900">{fmtMoney(data.annual_revenue)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Complimentary memberships excluded</p>
        </div>
        <div className="card p-5">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 flex items-center gap-1.5"><Calendar size={12} /> Upcoming Expirations</p>
          <p className="text-2xl font-black text-navy-900">{data.upcoming_expirations}</p>
          <p className="text-[11px] text-slate-400 mt-1">Within the next 30 days</p>
        </div>
      </div>

      <div className="card p-5">
        <p className="text-sm font-display font-bold text-navy-900 mb-3 flex items-center gap-1.5"><PieChart size={14} /> Membership Distribution by Plan</p>
        {data.plan_distribution.length === 0 ? (
          <p className="text-sm text-slate-400">No memberships yet.</p>
        ) : (
          <div className="space-y-2">
            {data.plan_distribution.map((p: any) => (
              <div key={p.plan_id} className="flex items-center justify-between text-sm">
                <span className="text-slate-700">{p.plan_name}</span>
                <span className="font-semibold text-navy-900">{p.count}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
