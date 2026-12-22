"use client";

import useSWR from "swr";
import { DollarSign, Loader2, AlertCircle, RefreshCw } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface EarningsTx {
  id: string;
  sale_amount: string;
  professor_amount: string;
  professor_percentage: string;
  professor_status: "pending" | "paid" | "voided";
  course: { title: string };
  created_at: string;
}
interface Earnings {
  transactions: EarningsTx[];
  totalEarned: number;
  totalPending: number;
  totalPaid: number;
}

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data);
}

export default function EarningsPage() {
  const token = useAuthStore((s) => s.accessToken);

  const { data: earnings, isLoading, error, mutate } = useSWR(
    token ? ["/prof/revenue", token] : null,
    ([url, t]) => fetcher(url, t) as Promise<Earnings>,
  );

  if (isLoading) {
    return <div className="p-8 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={28} /></div>;
  }

  if (error || !earnings) {
    return (
      <div className="p-8 max-w-5xl mx-auto">
        <div className="card p-12 text-center">
          <AlertCircle size={32} className="text-red-300 mx-auto mb-3" />
          <p className="text-slate-600 text-sm font-semibold">Could not load your earnings</p>
          <p className="text-slate-400 text-xs mt-1 mb-4">Make sure you're connected to the internet and try again.</p>
          <button onClick={() => mutate()} className="btn-outline !py-1.5 !px-4 !text-xs mx-auto">
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Earnings</h1>
        <p className="text-slate-500 text-sm mt-1">Your share of sales from the courses you've created</p>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="card p-5">
          <p className="text-2xl font-display font-black text-navy-900">${earnings.totalEarned.toFixed(2)}</p>
          <p className="text-xs text-slate-400 mt-0.5">Total earned</p>
        </div>
        <div className="card p-5">
          <p className="text-2xl font-display font-black text-amber-600">${earnings.totalPending.toFixed(2)}</p>
          <p className="text-xs text-slate-400 mt-0.5">Pending payout</p>
        </div>
        <div className="card p-5">
          <p className="text-2xl font-display font-black text-emerald-600">${earnings.totalPaid.toFixed(2)}</p>
          <p className="text-xs text-slate-400 mt-0.5">Paid out</p>
        </div>
      </div>

      <div className="card p-6">
        <div className="flex items-center gap-2 mb-1">
          <DollarSign size={17} className="text-navy-700" />
          <p className="font-display font-black text-navy-900 text-lg">Sales</p>
        </div>
        <p className="text-xs text-slate-400 mb-5">Every paid-course sale where you're the creator</p>

        {earnings.transactions.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">No sales yet — share your courses to start earning.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {earnings.transactions.map((tx) => (
              <div key={tx.id} className="py-3 flex items-center justify-between text-sm gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-navy-900 truncate">{tx.course.title}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{formatDate(tx.created_at)} · {Number(tx.professor_percentage).toFixed(0)}% share</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-display font-bold text-navy-900">${Number(tx.professor_amount).toFixed(2)}</span>
                  <span className={`badge ${tx.professor_status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                    {tx.professor_status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
