"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Magnet, Search, Trash2, ChevronLeft, ChevronRight, Loader2, Download, CheckCheck, Circle, CheckCircle2, X } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";

interface Lead {
  id: string;
  email: string;
  name: string;
  interest: string;
  source: string;
  page_url: string;
  organization: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

const LIMIT = 25;
const SOURCES = ["corporate", "employers", "blog"];
const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-CA", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function LeadsPage() {
  const { accessToken } = useAuthStore();

  const [q, setQ]                   = useState("");
  const [debouncedQ, setDQ]         = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage]             = useState(1);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [exporting, setExporting]   = useState(false);
  const [viewing, setViewing]       = useState<Lead | null>(null);
  const confirm = useConfirm();

  useEffect(() => {
    if (!viewing) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setViewing(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewing]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setDQ(q);
    setPage(1);
  }

  const filterQs = new URLSearchParams();
  if (debouncedQ)   filterQs.set("q", debouncedQ);
  if (sourceFilter) filterQs.set("source", sourceFilter);
  if (unreadOnly)   filterQs.set("unread", "true");

  const qs = new URLSearchParams(filterQs);
  qs.set("page", String(page));
  qs.set("limit", String(LIMIT));

  const { data, mutate, isLoading } = useSWR(
    accessToken ? [`/leads?${qs}`, accessToken] : null,
    ([url, t]) => api.get<any>(url, t),
  );

  const leads: Lead[] = (data as any)?.data?.data ?? [];
  const total: number = (data as any)?.data?.total ?? 0;
  const totalPages: number = (data as any)?.data?.totalPages ?? 1;
  const unreadCount: number = (data as any)?.data?.unreadCount ?? 0;

  async function handleDelete(id: string) {
    if (!(await confirm({ description: "Delete this lead?", danger: true }))) return;
    setDeletingId(id);
    try {
      await api.delete(`/leads/${id}`, accessToken!);
      toast.success("Lead deleted");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to delete");
    } finally {
      setDeletingId(null);
    }
  }

  async function toggleRead(lead: Lead) {
    setTogglingId(lead.id);
    const nextRead = !lead.is_read;
    try {
      await api.patch(`/leads/${lead.id}/read`, { is_read: nextRead }, accessToken!);
      mutate();
      setViewing((v) => (v?.id === lead.id ? { ...v, is_read: nextRead } : v));
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update");
    } finally {
      setTogglingId(null);
    }
  }

  function openLead(lead: Lead) {
    if (lead.is_read) {
      setViewing(lead);
      return;
    }
    setViewing({ ...lead, is_read: true });
    api.patch(`/leads/${lead.id}/read`, { is_read: true }, accessToken!)
      .then(() => mutate())
      .catch(() => {});
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0) return;
    setMarkingAllRead(true);
    try {
      const res = await api.patch<any>(`/leads/read-all?${filterQs}`, {}, accessToken!);
      toast.success(`Marked ${res?.data?.count ?? unreadCount} lead${unreadCount !== 1 ? "s" : ""} as read`);
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to mark as read");
    } finally {
      setMarkingAllRead(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const res = await fetch(`${API_URL}/leads/export?${filterQs}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new ApiError("Export failed", res.status);
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      a.download = `leads-${new Date().toISOString().split("T")[0]}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Export failed");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="p-6 lg:p-8 max-w-[1400px]">
      <div className="flex items-start justify-between gap-4 mb-6 flex-wrap">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Leads</h1>
          <p className="text-slate-500 text-sm mt-0.5">
            {total} email{total !== 1 ? "s" : ""} captured from lead-magnet popups and inquiry forms
            {unreadCount > 0 && <span className="text-teal-600 font-semibold"> · {unreadCount} unread</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleMarkAllRead}
            disabled={markingAllRead || unreadCount === 0}
            className="btn-outline !py-2 text-sm disabled:opacity-40"
          >
            {markingAllRead ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />}
            Mark all read
          </button>
          <button onClick={handleExport} disabled={exporting || total === 0} className="btn-outline !py-2 text-sm disabled:opacity-40">
            {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            Export CSV
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <form onSubmit={handleSearch} className="flex gap-2 max-w-xs flex-1 min-w-[180px]">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search email…"
              className="input-base !pl-9 !py-2 text-sm"
            />
          </div>
        </form>

        <select
          value={sourceFilter}
          onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
          className="input-base !py-2 text-sm !w-auto capitalize"
        >
          <option value="">All sources</option>
          {SOURCES.map((s) => <option key={s} value={s} className="capitalize">{s}</option>)}
        </select>

        <button
          onClick={() => { setUnreadOnly((v) => !v); setPage(1); }}
          className={`flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl border transition-colors ${
            unreadOnly ? "bg-teal-500 border-teal-500 text-white" : "border-slate-200 text-slate-500 hover:border-slate-300"
          }`}
        >
          <Circle size={8} className={unreadOnly ? "fill-white" : "fill-slate-300 text-slate-300"} />
          Unread only
        </button>
      </div>

      <div className="card overflow-hidden overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-100">
              <th className="px-4 py-3 w-8" />
              <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Name</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Organization</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Email</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Interest</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Source</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Page</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Captured</th>
              <th className="px-4 py-3 w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              [...Array(6)].map((_, i) => (
                <tr key={i}>
                  {[...Array(9)].map((_, j) => (
                    <td key={j} className="px-4 py-3.5">
                      <div className="h-3.5 bg-slate-100 rounded animate-pulse" style={{ width: `${50 + (j * 13) % 40}%` }} />
                    </td>
                  ))}
                </tr>
              ))
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-16 text-center">
                  <Magnet size={28} className="text-slate-200 mx-auto mb-3" />
                  <p className="text-slate-400 text-sm">No leads captured yet.</p>
                </td>
              </tr>
            ) : leads.map((lead) => (
              <tr
                key={lead.id}
                onClick={() => openLead(lead)}
                className={`cursor-pointer transition-colors ${lead.is_read ? "hover:bg-slate-50/60" : "bg-teal-50/40 hover:bg-teal-50/70"}`}
              >
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => toggleRead(lead)}
                    disabled={togglingId === lead.id}
                    aria-label={lead.is_read ? "Mark as unread" : "Mark as read"}
                    title={lead.is_read ? "Mark as unread" : "Mark as read"}
                    className="p-1 -m-1 rounded hover:bg-slate-100 disabled:opacity-40"
                  >
                    {togglingId === lead.id ? (
                      <Loader2 size={12} className="animate-spin text-slate-400" />
                    ) : lead.is_read ? (
                      <CheckCircle2 size={13} className="text-slate-300" />
                    ) : (
                      <Circle size={10} className="fill-teal-500 text-teal-500" />
                    )}
                  </button>
                </td>
                <td className={`px-4 py-3 text-navy-900 ${!lead.is_read && "font-bold"}`}>{lead.name || "—"}</td>
                <td className="px-4 py-3 text-xs text-slate-600">{lead.organization || "—"}</td>
                <td className={`px-4 py-3 text-navy-900 ${!lead.is_read ? "font-bold" : "font-medium"}`}>{lead.email}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{lead.interest || "—"}</td>
                <td className="px-4 py-3">
                  <span className="badge bg-teal-100 text-teal-700 capitalize">{lead.source || "—"}</span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-500 max-w-[220px] truncate">
                  {lead.page_url ? (
                    <a href={lead.page_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="hover:text-navy-700 hover:underline">
                      {lead.page_url}
                    </a>
                  ) : "—"}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(lead.created_at)}</td>
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => handleDelete(lead.id)}
                    disabled={deletingId === lead.id}
                    className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 disabled:opacity-40"
                  >
                    {deletingId === lead.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 mt-2">
          <p className="text-xs text-slate-500">Page {page} of {totalPages} · {total} leads</p>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
              aria-label="Previous page"
              className="btn-outline !px-2 !py-1.5 disabled:opacity-40">
              <ChevronLeft size={14} />
            </button>
            <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}
              aria-label="Next page"
              className="btn-outline !px-2 !py-1.5 disabled:opacity-40">
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {viewing && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={() => setViewing(null)}>
          <div
            role="dialog" aria-modal="true"
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="font-display font-black text-navy-900 text-lg">{viewing.name || viewing.email}</p>
                <p className="text-xs text-slate-500 mt-0.5">{fmtDateTime(viewing.created_at)}</p>
              </div>
              <button onClick={() => setViewing(null)} aria-label="Close" className="text-slate-400 hover:text-slate-600 p-1 -m-1">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-5 text-sm">
              <div>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-0.5">Email</p>
                <p className="text-navy-900 font-medium break-all">{viewing.email}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-0.5">Organization</p>
                <p className="text-navy-900">{viewing.organization || "—"}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-0.5">Interested in</p>
                <p className="text-navy-900">{viewing.interest || "—"}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-0.5">Source</p>
                <span className="badge bg-teal-100 text-teal-700 capitalize">{viewing.source || "—"}</span>
              </div>
            </div>

            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-1.5">Message</p>
            <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 max-h-80 overflow-y-auto">
              {viewing.message?.trim() ? (
                <p className="text-sm text-navy-900 whitespace-pre-wrap break-words leading-relaxed">{viewing.message}</p>
              ) : (
                <p className="text-sm text-slate-400 italic">No message left.</p>
              )}
            </div>

            {viewing.page_url && (
              <a href={viewing.page_url} target="_blank" rel="noopener noreferrer" className="block text-xs text-slate-400 hover:text-navy-700 hover:underline mt-4 truncate">
                {viewing.page_url}
              </a>
            )}

            <div className="flex gap-3 mt-5">
              <button onClick={() => toggleRead(viewing)} className="btn-outline flex-1 justify-center">
                {viewing.is_read ? "Mark unread" : "Mark read"}
              </button>
              <a href={`mailto:${viewing.email}`} className="btn-primary flex-1 justify-center">Reply by email</a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
