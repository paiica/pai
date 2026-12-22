"use client";

import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import toast from "react-hot-toast";
import { Mail, ChevronLeft, ChevronRight, CheckCircle2, RefreshCw, Loader2, AlertCircle } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Ticket {
  id: string;
  user_id: string | null;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: "open" | "resolved";
  created_at: string;
  resolved_at: string | null;
  user: { id: string; email: string; profile: { first_name: string | null; last_name: string | null } | null } | null;
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });
}

export default function SupportTicketsPage() {
  const { accessToken } = useAuthStore();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const params = new URLSearchParams({ page: String(page), limit: "30" });
  if (status) params.set("status", status);

  const { data, isLoading, error, mutate } = useSWR(
    accessToken ? [`/admin/support-tickets?${params.toString()}`, accessToken] : null,
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r),
  );

  const items: Ticket[] = data?.items ?? [];
  const total: number = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 30));

  async function toggleStatus(ticket: Ticket) {
    setUpdatingId(ticket.id);
    try {
      await api.patch(`/admin/support-tickets/${ticket.id}`, { status: ticket.status === "resolved" ? "open" : "resolved" }, accessToken!);
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update ticket");
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Support Tickets</h1>
        <p className="text-slate-500 text-sm mt-0.5">Every submission from the public contact form and the student Help &amp; Support page</p>
      </div>

      <div className="flex items-center gap-3">
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="input-base !py-2 !w-auto text-sm">
          <option value="">All Statuses</option>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>

      {isLoading ? (
        <div className="card p-12 text-center text-slate-400">Loading…</div>
      ) : error ? (
        <div className="card p-12 text-center">
          <AlertCircle size={32} className="text-red-300 mx-auto mb-3" />
          <p className="text-slate-600 text-sm font-semibold">Could not load support tickets</p>
          <p className="text-slate-400 text-xs mt-1 mb-4">Make sure the API server is running.</p>
          <button onClick={() => mutate()} className="btn-outline !py-1.5 !px-4 !text-xs mx-auto">
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="card p-12 text-center">
          <Mail size={32} className="text-slate-200 mx-auto mb-3" />
          <p className="font-semibold text-slate-500">No matching tickets</p>
        </div>
      ) : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100">
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">When</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">From</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Subject</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Message</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Status</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((ticket) => (
                <tr key={ticket.id} className="hover:bg-slate-50 transition-colors align-top">
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtDateTime(ticket.created_at)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {ticket.user_id ? (
                      <Link href={`/students/${ticket.user_id}`} className="text-navy-600 hover:underline font-semibold">
                        {ticket.name}
                      </Link>
                    ) : (
                      <span>{ticket.name}</span>
                    )}
                    <p className="text-xs text-slate-400">{ticket.email}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-700 font-semibold max-w-[14rem] truncate" title={ticket.subject}>{ticket.subject}</td>
                  <td className="px-4 py-3 text-slate-400 text-xs max-w-md truncate" title={ticket.message}>{ticket.message}</td>
                  <td className="px-4 py-3">
                    <span className={cn("badge", ticket.status === "resolved" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200")}>
                      {ticket.status === "resolved" ? "Resolved" : "Open"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleStatus(ticket)}
                      disabled={updatingId === ticket.id}
                      className="btn-outline !py-1 !px-2 !text-[11px]"
                    >
                      {updatingId === ticket.id ? <Loader2 size={11} className="animate-spin" /> : ticket.status === "resolved" ? <RefreshCw size={11} /> : <CheckCircle2 size={11} />}
                      {ticket.status === "resolved" ? "Reopen" : "Resolve"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="btn-outline !p-2 disabled:opacity-40">
            <ChevronLeft size={14} />
          </button>
          <span className="text-sm text-slate-500">Page {page} of {totalPages}</span>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="btn-outline !p-2 disabled:opacity-40">
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
