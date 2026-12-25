"use client";

import { useState, useEffect, Fragment, useId } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ClipboardList, Loader2, Check, X, Mail, Globe, ExternalLink, ChevronDown, ChevronUp, Phone, MapPin, Users2, BookOpen, FileText, HelpCircle } from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

interface Application {
  id: string;
  institution_name: string;
  institution_type: string | null;
  contact_name: string;
  contact_title: string | null;
  contact_email: string;
  contact_phone: string | null;
  website: string | null;
  domain: string | null;
  address_line1: string | null;
  city: string | null;
  state_province: string | null;
  postal_code: string | null;
  country: string | null;
  student_count: number | null;
  programs_offered: string | null;
  message: string | null;
  partnership_category: string | null;
  existing_ai_programs: string | null;
  areas_of_interest: string[];
  collaboration_description: string | null;
  expected_timeline: string | null;
  document_url: string | null;
  reference_number: string | null;
  status: "pending" | "info_requested" | "approved" | "rejected";
  rejection_reason: string | null;
  info_request_message: string | null;
  resulting_institution_id: string | null;
  created_at: string;
}

const STATUS_TABS = ["pending", "info_requested", "approved", "rejected"] as const;
const STATUS_LABELS: Record<typeof STATUS_TABS[number], string> = {
  pending: "Pending", info_requested: "Info Requested", approved: "Approved", rejected: "Rejected",
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

export default function InstitutionApplicationsPage() {
  const fieldId = useId();
  const { accessToken } = useAuthStore();
  const [status, setStatus] = useState<typeof STATUS_TABS[number]>("pending");

  const { data: raw, mutate } = useSWR(
    accessToken ? [`/admin/institution-applications?status=${status}`, accessToken] : null,
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r),
  );
  const applications: Application[] = Array.isArray(raw) ? raw : [];

  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [approveTarget, setApproveTarget] = useState<Application | null>(null);
  const [code, setCode] = useState("");
  const [approving, setApproving] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<Application | null>(null);
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const [infoTarget, setInfoTarget] = useState<Application | null>(null);
  const [infoMessage, setInfoMessage] = useState("");
  const [requestingInfo, setRequestingInfo] = useState(false);

  useEffect(() => {
    if (!approveTarget && !rejectTarget && !infoTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") { setApproveTarget(null); setRejectTarget(null); setInfoTarget(null); }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [approveTarget, rejectTarget, infoTarget]);

  async function approve() {
    if (!approveTarget) return;
    if (!code.trim()) { toast.error("Enter an institution code"); return; }
    setApproving(true);
    try {
      await api.post(`/admin/institution-applications/${approveTarget.id}/approve`, { code: code.trim().toUpperCase() }, accessToken!);
      toast.success("Approved — institution created and owner invited");
      setApproveTarget(null); setCode("");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to approve application", { duration: 8000 });
    } finally {
      setApproving(false);
    }
  }

  async function reject() {
    if (!rejectTarget) return;
    setRejecting(true);
    try {
      await api.post(`/admin/institution-applications/${rejectTarget.id}/reject`, { reason: reason.trim() || undefined }, accessToken!);
      toast.success("Application rejected");
      setRejectTarget(null); setReason("");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to reject application");
    } finally {
      setRejecting(false);
    }
  }

  async function requestInfo() {
    if (!infoTarget) return;
    if (!infoMessage.trim()) { toast.error("Enter a message for the applicant"); return; }
    setRequestingInfo(true);
    try {
      await api.post(`/admin/institution-applications/${infoTarget.id}/request-info`, { message: infoMessage.trim() }, accessToken!);
      toast.success("Applicant notified — awaiting their reply");
      setInfoTarget(null); setInfoMessage("");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to request more information");
    } finally {
      setRequestingInfo(false);
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Academic Partnerships Applications</h1>
        <p className="text-slate-500 text-sm mt-0.5">Public applications from the marketing site — nothing goes live until approved here</p>
      </div>

      <div className="flex items-center gap-1 border-b border-slate-200">
        {STATUS_TABS.map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${status === s ? "border-navy-700 text-navy-900" : "border-transparent text-slate-400 hover:text-slate-600"}`}
          >
            {STATUS_LABELS[s]}
          </button>
        ))}
      </div>

      {applications.length === 0 ? (
        <div className="card p-12 text-center">
          <ClipboardList size={32} className="text-slate-200 mx-auto mb-3" />
          <p className="font-semibold text-slate-500">No {STATUS_LABELS[status].toLowerCase()} applications</p>
        </div>
      ) : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100">
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Institution</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Contact</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Reference</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Submitted</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {applications.map((a) => {
                const expanded = expandedId === a.id;
                const address = [a.address_line1, a.city, a.state_province, a.postal_code, a.country].filter(Boolean).join(", ");
                const canAct = a.status === "pending" || a.status === "info_requested";
                return (
                  <Fragment key={a.id}>
                    <tr className="hover:bg-slate-50 transition-colors cursor-pointer" onClick={() => setExpandedId(expanded ? null : a.id)}>
                      <td className="px-4 py-3">
                        <p className="font-bold text-navy-900 flex items-center gap-1.5">
                          {expanded ? <ChevronUp size={13} className="text-slate-400" /> : <ChevronDown size={13} className="text-slate-400" />}
                          {a.institution_name}
                        </p>
                        {a.website && (
                          <a href={a.website} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs text-slate-400 hover:text-navy-600 inline-flex items-center gap-1 mt-0.5 ml-5">
                            <Globe size={10} /> {a.website.replace(/^https?:\/\//, "")} <ExternalLink size={9} />
                          </a>
                        )}
                        {a.domain && <p className="text-xs text-slate-400 mt-0.5 ml-5">{a.domain}</p>}
                        {a.status === "rejected" && a.rejection_reason && (
                          <p className="text-xs text-red-500 mt-1 ml-5">Rejected: {a.rejection_reason}</p>
                        )}
                        {a.status === "info_requested" && a.info_request_message && (
                          <p className="text-xs text-amber-600 mt-1 ml-5">Awaiting reply: {a.info_request_message}</p>
                        )}
                        {a.status === "approved" && a.resulting_institution_id && (
                          <Link href={`/institutions/${a.resulting_institution_id}`} onClick={(e) => e.stopPropagation()} className="text-xs text-teal-600 font-semibold hover:underline mt-1 inline-block ml-5">
                            View institution →
                          </Link>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-navy-900">{a.contact_name}</p>
                        <p className="text-xs text-slate-400 flex items-center gap-1"><Mail size={10} /> {a.contact_email}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-500 text-xs font-mono">{a.reference_number ?? "—"}</td>
                      <td className="px-4 py-3 text-slate-600">{fmtDate(a.created_at)}</td>
                      <td className="px-4 py-3">
                        {canAct && (
                          <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => setRejectTarget(a)} className="btn-outline !py-1.5 !px-3 !text-xs">Reject</button>
                            {a.status === "pending" && (
                              <button onClick={() => { setInfoTarget(a); setInfoMessage(""); }} className="btn-outline !py-1.5 !px-3 !text-xs inline-flex items-center gap-1">
                                <HelpCircle size={12} /> Request Info
                              </button>
                            )}
                            <button onClick={() => { setApproveTarget(a); setCode(""); }} className="btn-primary !py-1.5 !px-3 !text-xs">Approve</button>
                          </div>
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr key={`${a.id}-detail`} className="bg-slate-50/60">
                        <td colSpan={5} className="px-4 py-4">
                          <div className="grid sm:grid-cols-3 gap-5 text-sm">
                            <div>
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Institution</p>
                              <p className="text-slate-600">{a.institution_type || "Type not specified"}</p>
                              {address && <p className="text-slate-600 flex items-start gap-1 mt-1"><MapPin size={11} className="mt-0.5 flex-shrink-0" /> {address}</p>}
                              {a.student_count != null && <p className="text-slate-600 flex items-center gap-1 mt-1"><Users2 size={11} /> {a.student_count.toLocaleString()} students</p>}
                            </div>
                            <div>
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Contact</p>
                              {a.contact_title && <p className="text-slate-600">{a.contact_title}</p>}
                              {a.contact_phone && <p className="text-slate-600 flex items-center gap-1 mt-1"><Phone size={11} /> {a.contact_phone}</p>}
                            </div>
                            <div>
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Partnership Interest</p>
                              <p className="text-slate-600">{a.partnership_category || "Not specified"}</p>
                              {a.expected_timeline && <p className="text-slate-500 text-xs mt-1">Timeline: {a.expected_timeline}</p>}
                            </div>
                          </div>

                          {a.areas_of_interest?.length > 0 && (
                            <div className="mt-4 pt-4 border-t border-slate-200">
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Areas of Interest</p>
                              <div className="flex flex-wrap gap-1.5">
                                {a.areas_of_interest.map((area) => (
                                  <span key={area} className="text-[11px] font-semibold px-2 py-1 rounded-full bg-teal-50 text-teal-700">{area}</span>
                                ))}
                              </div>
                            </div>
                          )}

                          {a.programs_offered && (
                            <div className="mt-4 pt-4 border-t border-slate-200">
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Programs Offered</p>
                              <p className="text-slate-600 flex items-start gap-1"><BookOpen size={11} className="mt-0.5 flex-shrink-0" /> {a.programs_offered}</p>
                            </div>
                          )}

                          {a.existing_ai_programs && (
                            <div className="mt-4 pt-4 border-t border-slate-200">
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Existing AI-Related Programs</p>
                              <p className="text-slate-600">{a.existing_ai_programs}</p>
                            </div>
                          )}

                          {a.collaboration_description && (
                            <div className="mt-4 pt-4 border-t border-slate-200">
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Proposed Collaboration</p>
                              <p className="text-slate-600">{a.collaboration_description}</p>
                            </div>
                          )}

                          {a.message && (
                            <div className="mt-4 pt-4 border-t border-slate-200">
                              <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Message</p>
                              <p className="text-slate-600 text-sm">{a.message}</p>
                            </div>
                          )}

                          {a.document_url && (
                            <div className="mt-4 pt-4 border-t border-slate-200">
                              <a href={a.document_url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-teal-700 hover:underline inline-flex items-center gap-1.5">
                                <FileText size={13} /> View supporting document
                              </a>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Approve modal ─────────────────────────────────────────────────────── */}
      {approveTarget && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-display font-black text-navy-900 text-lg mb-1">Approve {approveTarget.institution_name}</h3>
            <p className="text-sm text-slate-500 mb-5">Creates the institution and sends {approveTarget.contact_name} an owner invite at {approveTarget.contact_email}.</p>
            <label htmlFor={`${fieldId}-institution-code`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Institution Code *</label>
            <input id={`${fieldId}-institution-code`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="input-base text-sm mb-5" placeholder="UNFC" />
            <div className="flex gap-3">
              <button onClick={() => setApproveTarget(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={approve} disabled={approving} className="btn-primary flex-1 justify-center disabled:opacity-60">
                {approving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Approve
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Reject modal ──────────────────────────────────────────────────────── */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <div className="flex items-start justify-between mb-1">
              <h3 className="font-display font-black text-navy-900 text-lg">Reject {rejectTarget.institution_name}</h3>
              <button onClick={() => setRejectTarget(null)} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
            </div>
            <label htmlFor={`${fieldId}-reason-optional`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block mt-4">Reason (optional)</label>
            <textarea id={`${fieldId}-reason-optional`} value={reason} onChange={(e) => setReason(e.target.value)} className="input-base text-sm mb-5" rows={3} />
            <div className="flex gap-3">
              <button onClick={() => setRejectTarget(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={reject} disabled={rejecting} className="btn-primary !bg-red-600 hover:!bg-red-700 flex-1 justify-center disabled:opacity-60">
                {rejecting && <Loader2 size={15} className="animate-spin" />} Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Request info modal ────────────────────────────────────────────────── */}
      {infoTarget && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <div className="flex items-start justify-between mb-1">
              <h3 className="font-display font-black text-navy-900 text-lg">Request info — {infoTarget.institution_name}</h3>
              <button onClick={() => setInfoTarget(null)} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
            </div>
            <p className="text-sm text-slate-500 mt-1 mb-4">Emailed to {infoTarget.contact_email} — they'll reply directly to support@paii.ca, not through this dashboard.</p>
            <label htmlFor={`${fieldId}-message`} className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Message *</label>
            <textarea id={`${fieldId}-message`} value={infoMessage} onChange={(e) => setInfoMessage(e.target.value)} className="input-base text-sm mb-5" rows={4} placeholder="Could you confirm roughly how many students..." />
            <div className="flex gap-3">
              <button onClick={() => setInfoTarget(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={requestInfo} disabled={requestingInfo} className="btn-primary flex-1 justify-center disabled:opacity-60">
                {requestingInfo ? <Loader2 size={15} className="animate-spin" /> : <HelpCircle size={15} />} Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
