"use client";

import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { FileSearch, Loader2 } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";

type DsrRow = {
  id: string;
  requester_email: string;
  requester_name: string;
  request_type: string;
  details: string;
  status: string;
  internal_notes: string;
  created_at: string;
  resolved_at: string | null;
};

const STATUS_OPTIONS = ["new", "in_progress", "completed", "rejected"];
const STATUS_STYLES: Record<string, string> = {
  new: "bg-amber-50 text-amber-700",
  in_progress: "bg-blue-50 text-blue-700",
  completed: "bg-emerald-50 text-emerald-700",
  rejected: "bg-slate-100 text-slate-500",
};

function fetcher(url: string, token: string) {
  return api.get<{ data: DsrRow[] }>(url, token).then((r) => r.data);
}

export default function DataRequestsPage() {
  const { accessToken, refreshTokens } = useAuthStore();
  const [statusFilter, setStatusFilter] = useState<string>("");
  const { data: requests, mutate } = useSWR(
    accessToken ? [`/data-subject-requests${statusFilter ? `?status=${statusFilter}` : ""}`, accessToken] : null,
    ([url, t]: [string, string]) => fetcher(url, t)
  );

  const [savingId, setSavingId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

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

  async function updateStatus(row: DsrRow, status: string) {
    setSavingId(row.id);
    try {
      await callWithRefresh((token) => api.patch<any>(`/data-subject-requests/${row.id}`, { status }, token));
      await mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    } finally {
      setSavingId(null);
    }
  }

  async function saveNotes(row: DsrRow) {
    setSavingId(row.id);
    try {
      await callWithRefresh((token) => api.patch<any>(`/data-subject-requests/${row.id}`, { internal_notes: notesDraft[row.id] ?? row.internal_notes }, token));
      toast.success("Notes saved");
      await mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save notes");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <FileSearch size={20} className="text-navy-600" />
          <h1 className="text-2xl font-display font-black text-navy-900">Data Subject Requests</h1>
        </div>
        <p className="text-slate-500 text-sm">
          Privacy rights requests (access, correction, deletion, portability, opt-out) submitted via the public request form.
        </p>
      </div>

      <div className="flex items-center gap-2 mb-4">
        {["", ...STATUS_OPTIONS].map((s) => (
          <button key={s} type="button" onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${statusFilter === s ? "border-navy-700 bg-navy-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}>
            {s === "" ? "All" : s.replace("_", " ")}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {requests?.map((row) => (
          <div key={row.id} className="card p-5">
            <div className="flex items-start justify-between gap-4 mb-2">
              <div>
                <div className="font-semibold text-slate-800">{row.requester_name || row.requester_email}</div>
                <div className="text-xs text-slate-400">{row.requester_email} · {row.request_type} · {new Date(row.created_at).toLocaleString()}</div>
              </div>
              <span className={`text-xs font-semibold px-2 py-1 rounded flex-shrink-0 ${STATUS_STYLES[row.status] ?? ""}`}>{row.status.replace("_", " ")}</span>
            </div>
            {row.details && <p className="text-sm text-slate-600 bg-slate-50 rounded-xl p-3 mb-3">{row.details}</p>}

            <div className="flex items-center gap-1.5 mb-3">
              {STATUS_OPTIONS.map((s) => (
                <button key={s} type="button" disabled={savingId === row.id} onClick={() => updateStatus(row, s)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${row.status === s ? "border-navy-700 bg-navy-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}>
                  {s.replace("_", " ")}
                </button>
              ))}
            </div>

            <textarea
              value={notesDraft[row.id] ?? row.internal_notes}
              onChange={(e) => setNotesDraft({ ...notesDraft, [row.id]: e.target.value })}
              placeholder="Internal notes (not shown to the requester)"
              className="input-base h-16 resize-none text-xs mb-2"
            />
            <button type="button" disabled={savingId === row.id} onClick={() => saveNotes(row)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:border-slate-300 disabled:opacity-50">
              {savingId === row.id ? <Loader2 size={12} className="animate-spin" /> : "Save Notes"}
            </button>
          </div>
        ))}
        {requests && requests.length === 0 && <p className="text-sm text-slate-400">No requests {statusFilter ? `with status "${statusFilter}"` : "yet"}.</p>}
        {!requests && <p className="text-sm text-slate-400">Loading…</p>}
      </div>
    </div>
  );
}
