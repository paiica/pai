"use client";

import { useState, useEffect } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowLeft, GraduationCap, Loader2, BookOpen, Plus, Trash2, Percent, DollarSign, Mail, Pencil, AlertCircle, RefreshCw } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

const ROLE_COLOR: Record<string, string> = {
  owner: "bg-navy-100 text-navy-700",
  admin: "bg-blue-50 text-blue-700",
  professor: "bg-teal-50 text-teal-700",
  student: "bg-slate-100 text-slate-500",
};

export default function InstitutionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const setupDeal = searchParams.get("setupDeal") === "1";
  const { accessToken } = useAuthStore();

  useEffect(() => {
    if (setupDeal) router.replace(`/institutions/${id}`);
  }, [setupDeal, id, router]);

  const { data, isLoading, error, mutate } = useSWR(
    accessToken ? [`/admin/institutions/${id}`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
    { revalidateOnFocus: false },
  );
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);

  async function toggleStatus() {
    if (!data) return;
    const next = data.status === "active" ? "suspended" : "active";
    if (next === "suspended" && !confirm(`Suspend "${data.name}"? Its members immediately lose access to academia.paii.ca and their courses.`)) return;
    setTogglingStatus(true);
    try {
      await api.patch(`/admin/institutions/${id}`, { status: next }, accessToken!);
      toast.success(next === "active" ? "Institution reactivated" : "Institution suspended");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update status");
    } finally {
      setTogglingStatus(false);
    }
  }

  async function resendInvite(membershipId: string) {
    setResendingId(membershipId);
    try {
      const res = await api.post<{ data: { email_sent?: boolean; message: string } }>(`/admin/institutions/${id}/memberships/${membershipId}/resend-invite`, {}, accessToken!);
      if (res.data.email_sent === false) toast.error(res.data.message, { duration: 8000 });
      else toast.success(res.data.message ?? "Invite resent");
    } catch (e: any) {
      toast.error(e.message ?? "Failed to resend invite", { duration: 8000 });
    } finally {
      setResendingId(null);
    }
  }

  if (isLoading) {
    return <div className="p-8 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={28} /></div>;
  }

  if (error || !data) {
    return (
      <div className="p-10 text-center">
        <AlertCircle size={28} className="text-red-300 mx-auto mb-3" />
        <p className="text-slate-600 text-sm font-semibold">Could not load this institution</p>
        <button onClick={() => mutate()} className="btn-outline !py-1.5 !px-4 !text-xs mx-auto mt-4">
          <RefreshCw size={12} /> Retry
        </button>
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <Link href="/institutions" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-700 transition-colors">
        <ArrowLeft size={13} /> All Institutions
      </Link>

      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-xl bg-navy-50 flex items-center justify-center flex-shrink-0">
          <GraduationCap size={22} className="text-navy-700" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-display font-black text-navy-900">{data.name}</h1>
          <p className="text-slate-500 text-sm flex items-center gap-1.5">
            {data.code} ·
            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${data.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
              {data.status}
            </span>
          </p>
        </div>
        <button onClick={toggleStatus} disabled={togglingStatus} className="btn-outline !py-2 !px-4 !text-xs disabled:opacity-60 flex items-center gap-1.5">
          {togglingStatus && <Loader2 size={12} className="animate-spin" />}
          {data.status === "active" ? "Suspend" : "Reactivate"}
        </button>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="card p-5">
          <p className="font-semibold text-navy-900 text-sm mb-3">Members</p>
          {data.memberships.length === 0 ? (
            <p className="text-sm text-slate-400">No members yet</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.memberships.map((m: any) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-navy-900 truncate">{m.user.email}</p>
                    <p className="text-xs text-slate-400">Joined {fmtDate(m.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${ROLE_COLOR[m.role] ?? "bg-slate-100 text-slate-500"}`}>{m.role}</span>
                    {m.status !== "active" && <span className="text-[10px] text-amber-600">{m.status}</span>}
                    {m.status === "invited" && (
                      <button
                        onClick={() => resendInvite(m.id)}
                        disabled={resendingId === m.id}
                        className="p-1 rounded text-slate-400 hover:text-navy-700 hover:bg-slate-50 disabled:opacity-50"
                        title="Resend invite email"
                      >
                        {resendingId === m.id ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5">
          <p className="font-semibold text-navy-900 text-sm mb-3">Courses</p>
          {data.courses.length === 0 ? (
            <p className="text-sm text-slate-400">No courses yet</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.courses.map((c: any) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BookOpen size={14} className="text-slate-300" />
                    <p className="text-sm text-navy-900">{c.title}</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span className="uppercase font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{c.visibility}</span>
                    <span className="uppercase font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{c.approval_status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <CertificationDealsSection institutionId={id} autoOpenAdd={setupDeal} />
    </div>
  );
}

// ── Certification partnership deals ─────────────────────────────────────────
// Negotiated discount + whether the exam is waived entirely, one row per
// certification this institution has a deal for — which specific students
// actually completed the university's own program is confirmed separately,
// by the institution's own admin in the academia app, not here.

function CertificationDealsSection({ institutionId, autoOpenAdd }: { institutionId: string; autoOpenAdd?: boolean }) {
  const { accessToken } = useAuthStore();
  const [adding, setAdding] = useState(!!autoOpenAdd);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [certId, setCertId] = useState("");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("percentage");
  const [discountValue, setDiscountValue] = useState("");
  const [examExempt, setExamExempt] = useState(true);
  const [saving, setSaving] = useState(false);

  const { data: dealsRaw, mutate } = useSWR(
    accessToken ? [`/admin/institutions/${institutionId}/certification-deals`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const deals: any[] = Array.isArray(dealsRaw) ? dealsRaw : [];

  const { data: certsRaw } = useSWR(
    accessToken ? [`/admin/certifications`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const certs: any[] = Array.isArray(certsRaw) ? certsRaw : Array.isArray(certsRaw?.items) ? certsRaw.items : [];

  async function createDeal() {
    if (!certId || !discountValue) { toast.error("Pick a certification and enter a discount"); return; }
    setSaving(true);
    try {
      await api.post(`/admin/institutions/${institutionId}/certification-deals`, {
        certification_id: certId,
        discount_type: discountType,
        discount_value: Number(discountValue),
        exam_exempt: examExempt,
      }, accessToken!);
      toast.success("Deal created");
      setAdding(false); setCertId(""); setDiscountValue(""); setExamExempt(true);
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create deal");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(deal: any) {
    try {
      await api.patch(`/admin/institutions/${institutionId}/certification-deals/${deal.id}`, { is_active: !deal.is_active }, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update deal");
    }
  }

  function openEdit(deal: any) {
    setAdding(false);
    setEditingId(deal.id);
    setDiscountType(deal.discount_type);
    setDiscountValue(String(deal.discount_value));
    setExamExempt(deal.exam_exempt);
  }

  async function saveEdit() {
    if (!editingId || !discountValue) { toast.error("Enter a discount"); return; }
    setSaving(true);
    try {
      await api.patch(`/admin/institutions/${institutionId}/certification-deals/${editingId}`, {
        discount_type: discountType,
        discount_value: Number(discountValue),
        exam_exempt: examExempt,
      }, accessToken!);
      toast.success("Deal updated");
      setEditingId(null);
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update deal");
    } finally {
      setSaving(false);
    }
  }

  async function deleteDeal(dealId: string) {
    if (!confirm("Delete this deal? Students won't get the discount or exemption going forward — existing enrollments are unaffected.")) return;
    try {
      await api.delete(`/admin/institutions/${institutionId}/certification-deals/${dealId}`, accessToken!);
      toast.success("Deal deleted");
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete deal");
    }
  }

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-3">
        <p className="font-semibold text-navy-900 text-sm">Certification Deals</p>
        <button onClick={() => { setEditingId(null); setAdding((v) => !v); }} className="btn-outline !py-1.5 !px-3 !text-xs inline-flex items-center gap-1">
          <Plus size={13} /> Add Deal
        </button>
      </div>

      {adding && (
        <div className="mb-4 p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
          <select value={certId} onChange={(e) => setCertId(e.target.value)} className="input-base !py-2 !text-sm">
            <option value="">Select a certification…</option>
            {certs.map((c) => <option key={c.id} value={c.id}>{c.acronym} — {c.title}</option>)}
          </select>
          <div className="flex items-center gap-2">
            <select value={discountType} onChange={(e) => setDiscountType(e.target.value as "percentage" | "fixed")} className="input-base !py-2 !text-sm !w-auto">
              <option value="percentage">% off</option>
              <option value="fixed">$ off</option>
            </select>
            <input
              type="number" min="0" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)}
              placeholder={discountType === "percentage" ? "e.g. 20" : "e.g. 200"}
              className="input-base !py-2 !text-sm flex-1"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
            <input type="checkbox" checked={examExempt} onChange={(e) => setExamExempt(e.target.checked)} className="rounded" />
            Exempt from the exam — certificate issues once the institution confirms the student finished its own program
          </label>
          <div className="flex justify-end gap-2">
            <button onClick={() => setAdding(false)} className="btn-outline !py-1.5 !px-3 !text-xs">Cancel</button>
            <button onClick={createDeal} disabled={saving} className="btn-primary !py-1.5 !px-3 !text-xs disabled:opacity-60">
              {saving ? <Loader2 size={13} className="animate-spin" /> : "Create Deal"}
            </button>
          </div>
        </div>
      )}

      {deals.length === 0 ? (
        <p className="text-sm text-slate-400">No certification deals yet</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {deals.map((d: any) => (
            <div key={d.id} className="py-2.5">
              {editingId === d.id ? (
                <div className="p-4 rounded-xl border border-navy-200 bg-navy-50/40 space-y-3">
                  <p className="text-sm font-semibold text-navy-900">{d.certification?.acronym} — {d.certification?.title}</p>
                  <div className="flex items-center gap-2">
                    <select value={discountType} onChange={(e) => setDiscountType(e.target.value as "percentage" | "fixed")} className="input-base !py-2 !text-sm !w-auto">
                      <option value="percentage">% off</option>
                      <option value="fixed">$ off</option>
                    </select>
                    <input
                      type="number" min="0" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)}
                      placeholder={discountType === "percentage" ? "e.g. 20" : "e.g. 200"}
                      className="input-base !py-2 !text-sm flex-1"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                    <input type="checkbox" checked={examExempt} onChange={(e) => setExamExempt(e.target.checked)} className="rounded" />
                    Exempt from the exam — certificate issues once the institution confirms the student finished its own program
                  </label>
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setEditingId(null)} className="btn-outline !py-1.5 !px-3 !text-xs">Cancel</button>
                    <button onClick={saveEdit} disabled={saving} className="btn-primary !py-1.5 !px-3 !text-xs disabled:opacity-60">
                      {saving ? <Loader2 size={13} className="animate-spin" /> : "Save Changes"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-navy-900 truncate">{d.certification?.acronym} — {d.certification?.title}</p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                        {d.discount_type === "percentage" ? <Percent size={9} /> : <DollarSign size={9} />}
                        {Number(d.discount_value)}{d.discount_type === "percentage" ? "% off" : " off"}
                      </span>
                      {d.exam_exempt && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">Exam exempt</span>}
                      {!d.is_active && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Inactive</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button onClick={() => openEdit(d)} className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-navy-700">
                      <Pencil size={13} />
                    </button>
                    <button onClick={() => toggleActive(d)} className="text-xs font-semibold text-slate-500 hover:text-navy-700">
                      {d.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button onClick={() => deleteDeal(d.id)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
