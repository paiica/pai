"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import {
  GraduationCap, Plus, Loader2, Check, X, UserPlus, Users2, BookOpen, Trash2, AlertTriangle, Download,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

interface Institution {
  id: string;
  name: string;
  code: string;
  status: "active" | "suspended";
  contact_email: string | null;
  website: string | null;
  created_at: string;
  domains: { id: string; domain: string }[];
  _count: { memberships: number; courses: number; revenue_transactions: number };
  subscription: { id: string; status: string; stripe_subscription_id: string | null } | null;
}

const EMPTY_INSTITUTION = { name: "", code: "", contact_email: "", website: "", has_partnership: true, has_access_pass: false };
const EMPTY_OWNER = { email: "", first_name: "", last_name: "" };

export default function InstitutionsPage() {
  const { accessToken } = useAuthStore();
  const router = useRouter();
  const confirm = useConfirm();

  const { data: raw, mutate } = useSWR(
    accessToken ? ["/admin/institutions", accessToken] : null,
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r)
  );
  const institutions: Institution[] = Array.isArray(raw) ? raw : [];

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_INSTITUTION);
  const [saving, setSaving] = useState(false);

  const [ownerModalInst, setOwnerModalInst] = useState<Institution | null>(null);
  const [ownerForm, setOwnerForm] = useState(EMPTY_OWNER);
  const [provisioning, setProvisioning] = useState(false);

  const [domainModalInst, setDomainModalInst] = useState<Institution | null>(null);
  const [domainValue, setDomainValue] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);

  const [deleteModalInst, setDeleteModalInst] = useState<Institution | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exportingMembers, setExportingMembers] = useState(false);
  const [exportingCourses, setExportingCourses] = useState(false);
  const [cancelingSub, setCancelingSub] = useState(false);

  useEffect(() => {
    if (!ownerModalInst) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOwnerModalInst(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ownerModalInst]);

  useEffect(() => {
    if (!domainModalInst) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDomainModalInst(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [domainModalInst]);

  useEffect(() => {
    if (!deleteModalInst) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDeleteModalInst(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteModalInst]);

  async function createInstitution() {
    if (!form.name.trim() || !form.code.trim()) { toast.error("Name and code are required"); return; }
    if (!form.has_partnership && !form.has_access_pass) { toast.error("Select at least one of Partnership or Access Pass"); return; }
    setSaving(true);
    try {
      const res = await api.post<{ data: Institution }>("/admin/institutions", {
        name: form.name.trim(),
        code: form.code.trim(),
        contact_email: form.contact_email.trim() || undefined,
        website: form.website.trim() || undefined,
        has_partnership: form.has_partnership,
        has_access_pass: form.has_access_pass,
      }, accessToken!);
      toast.success("Institution created — now add its owner");
      mutate(); setShowForm(false); setForm(EMPTY_INSTITUTION);
      // Chain straight into step 2 of onboarding (add owner) instead of leaving
      // the admin to hunt for the new row in the list to continue.
      const created = res.data;
      setOwnerModalInst({ ...created, domains: created.domains ?? [], _count: created._count ?? { memberships: 0, courses: 0, revenue_transactions: 0 }, subscription: created.subscription ?? null });
      setOwnerForm(EMPTY_OWNER);
    } catch (e: any) {
      toast.error(e.message ?? "Failed to create institution");
    } finally { setSaving(false); }
  }

  async function provisionOwner() {
    if (!ownerModalInst) return;
    if (!ownerForm.email.trim() || !ownerForm.first_name.trim() || !ownerForm.last_name.trim()) {
      toast.error("Email, first name, and last name are required");
      return;
    }
    setProvisioning(true);
    try {
      const res = await api.post<{ data: { id: string; email: string; email_sent?: boolean; message: string } }>(`/admin/institutions/${ownerModalInst.id}/owner`, {
        email: ownerForm.email.trim(),
        first_name: ownerForm.first_name.trim(),
        last_name: ownerForm.last_name.trim(),
      }, accessToken!);
      if (res.data.email_sent === false) {
        toast.error(res.data.message, { duration: 8000 });
      } else {
        toast.success(res.data.message ?? "Institution owner provisioned");
      }
      const institutionId = ownerModalInst.id;
      setOwnerModalInst(null); setOwnerForm(EMPTY_OWNER);
      mutate();
      // Chain into step 3 of onboarding (certification deals) instead of
      // leaving the admin to find their way there separately.
      router.push(`/institutions/${institutionId}?setupDeal=1`);
    } catch (e: any) {
      toast.error(e.message ?? "Failed to provision institution owner");
    } finally { setProvisioning(false); }
  }

  async function confirmDelete() {
    if (!deleteModalInst) return;
    setDeleting(true);
    try {
      await api.delete(`/admin/institutions/${deleteModalInst.id}`, accessToken!);
      toast.success("Institution deleted");
      setDeleteModalInst(null);
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to delete institution", { duration: 8000 });
    } finally {
      setDeleting(false);
    }
  }

  async function downloadExport(url: string, filename: string) {
    const res = await fetch(`${API_BASE}${url}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) throw new Error("Export failed");
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(objectUrl);
  }

  async function exportMembers(inst: Institution) {
    setExportingMembers(true);
    try {
      await downloadExport(`/admin/institutions/${inst.id}/members/export`, `${inst.code}-members-${new Date().toISOString().split("T")[0]}.csv`);
    } catch {
      toast.error("Failed to export members");
    } finally {
      setExportingMembers(false);
    }
  }

  async function exportCourses(inst: Institution) {
    setExportingCourses(true);
    try {
      await downloadExport(`/admin/institutions/${inst.id}/courses/export`, `${inst.code}-courses-${new Date().toISOString().split("T")[0]}.csv`);
    } catch {
      toast.error("Failed to export courses");
    } finally {
      setExportingCourses(false);
    }
  }

  async function cancelSubscriptionNow(inst: Institution) {
    if (!(await confirm({ description: `Immediately cancel ${inst.name}'s subscription? This stops real billing right now, not at the end of the current period.`, danger: true }))) return;
    setCancelingSub(true);
    try {
      await api.post(`/payments/admin/institutions/${inst.id}/subscription/cancel`, {}, accessToken!);
      toast.success("Subscription canceled");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to cancel subscription");
    } finally {
      setCancelingSub(false);
    }
  }

  async function toggleStatus(inst: Institution) {
    const next = inst.status === "active" ? "suspended" : "active";
    if (next === "suspended" && !(await confirm({ description: `Suspend "${inst.name}"? Its members immediately lose access to academia.paii.ca and their courses.`, danger: true }))) return;
    try {
      await api.patch(`/admin/institutions/${inst.id}`, { status: next }, accessToken!);
      toast.success(next === "active" ? "Institution reactivated" : "Institution suspended");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update status");
    }
  }

  async function addDomain() {
    if (!domainModalInst || !domainValue.trim()) return;
    setAddingDomain(true);
    try {
      await api.post(`/admin/institutions/${domainModalInst.id}/domains`, { domain: domainValue.trim() }, accessToken!);
      toast.success("Domain added and verified");
      setDomainValue("");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to add domain");
    } finally { setAddingDomain(false); }
  }

  async function removeDomain(institutionId: string, domainId: string) {
    try {
      await api.delete(`/admin/institutions/${institutionId}/domains/${domainId}`, accessToken!);
      toast.success("Domain removed");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to remove domain");
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Institutions</h1>
          <p className="text-slate-500 text-sm mt-0.5">Universities & colleges — academia.paii.ca tenants, domains, and owners</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)} className="btn-primary flex items-center gap-2">
          {showForm ? <X size={14} /> : <Plus size={14} />}
          {showForm ? "Cancel" : "New Institution"}
        </button>
      </div>

      {showForm && (
        <div className="card p-5 border-2 border-navy-200">
          <p className="font-semibold text-navy-900 text-sm mb-4">New Institution</p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-4">
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Name *</label>
              <input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="input-base text-sm" placeholder="University of Niagara Falls Canada" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Code *</label>
              <input value={form.code} onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                className="input-base text-sm" placeholder="UNFC" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Contact Email</label>
              <input value={form.contact_email} onChange={(e) => setForm((p) => ({ ...p, contact_email: e.target.value }))}
                className="input-base text-sm" placeholder="admin@unfc.ca" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Website</label>
              <input value={form.website} onChange={(e) => setForm((p) => ({ ...p, website: e.target.value }))}
                className="input-base text-sm" placeholder="https://unfc.ca" />
            </div>
          </div>
          <div className="flex items-center gap-4 mb-4">
            <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
              <input type="checkbox" checked={form.has_partnership} onChange={(e) => setForm((p) => ({ ...p, has_partnership: e.target.checked }))} />
              Partnership
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
              <input type="checkbox" checked={form.has_access_pass} onChange={(e) => setForm((p) => ({ ...p, has_access_pass: e.target.checked }))} />
              Access Pass
            </label>
          </div>
          <button onClick={createInstitution} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60 flex items-center gap-1.5">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
            Create
          </button>
        </div>
      )}

      {institutions.length === 0 ? (
        <div className="card p-12 text-center">
          <GraduationCap size={32} className="text-slate-200 mx-auto mb-3" />
          <p className="font-semibold text-slate-500">No institutions yet</p>
          <p className="text-slate-400 text-sm mt-1">Create one after onboarding a university/college.</p>
        </div>
      ) : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100">
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Institution</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Status</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Domains</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Members</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Courses</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {institutions.map((inst) => (
                <tr key={inst.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3">
                    <Link href={`/institutions/${inst.id}`} className="font-bold text-navy-900 hover:text-teal-600 transition-colors">
                      {inst.name}
                    </Link>
                    <p className="text-xs text-slate-400 mt-0.5">{inst.code}{inst.contact_email ? ` · ${inst.contact_email}` : ""}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${inst.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {inst.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1 items-center">
                      {inst.domains.length === 0 ? (
                        <span className="text-xs text-slate-400">None yet</span>
                      ) : (
                        inst.domains.map((d) => (
                          <span key={d.id} className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                            {d.domain}
                            <button onClick={() => removeDomain(inst.id, d.id)} className="text-slate-400 hover:text-red-500"><X size={10} /></button>
                          </span>
                        ))
                      )}
                      <button
                        onClick={() => { setDomainModalInst(inst); setDomainValue(""); }}
                        className="text-[11px] font-semibold text-navy-600 hover:text-navy-800"
                      >
                        + Add
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <Users2 size={13} className="text-slate-400" />
                      {inst._count.memberships}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpen size={13} className="text-slate-400" />
                      {inst._count.courses}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => { setOwnerModalInst(inst); setOwnerForm(EMPTY_OWNER); }}
                        className="btn-outline !py-1.5 !px-3 !text-xs flex items-center gap-1.5"
                      >
                        <UserPlus size={12} /> Add Owner
                      </button>
                      <button
                        onClick={() => toggleStatus(inst)}
                        className="btn-outline !py-1.5 !px-3 !text-xs"
                      >
                        {inst.status === "active" ? "Suspend" : "Reactivate"}
                      </button>
                      <button
                        onClick={() => setDeleteModalInst(inst)}
                        className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                        title="Delete institution"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Provision owner modal ─────────────────────────────────────────────── */}
      {ownerModalInst && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-display font-black text-navy-900 text-lg mb-1">Add Institution Owner</h3>
            <p className="text-sm text-slate-500 mb-5">For {ownerModalInst.name}</p>
            <div className="space-y-3 mb-5">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Email *</label>
                <input value={ownerForm.email} onChange={(e) => setOwnerForm((p) => ({ ...p, email: e.target.value }))}
                  className="input-base text-sm" placeholder="admin@unfc.ca" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">First Name *</label>
                  <input value={ownerForm.first_name} onChange={(e) => setOwnerForm((p) => ({ ...p, first_name: e.target.value }))}
                    className="input-base text-sm" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Last Name *</label>
                  <input value={ownerForm.last_name} onChange={(e) => setOwnerForm((p) => ({ ...p, last_name: e.target.value }))}
                    className="input-base text-sm" />
                </div>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setOwnerModalInst(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={provisionOwner} disabled={provisioning}
                className="btn-primary flex-1 justify-center disabled:opacity-60">
                {provisioning && <Loader2 size={15} className="animate-spin" />} Send Invite
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add domain modal ──────────────────────────────────────────────────── */}
      {domainModalInst && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-display font-black text-navy-900 text-lg mb-1">Add Domain</h3>
            <p className="text-sm text-slate-500 mb-5">For {domainModalInst.name} — manually verified, students registering with this domain auto-join.</p>
            <input value={domainValue} onChange={(e) => setDomainValue(e.target.value)}
              className="input-base text-sm mb-5" placeholder="unfc.ca" />
            <div className="flex gap-3">
              <button onClick={() => setDomainModalInst(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={addDomain} disabled={addingDomain}
                className="btn-primary flex-1 justify-center disabled:opacity-60">
                {addingDomain && <Loader2 size={15} className="animate-spin" />} Add & Verify
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete institution modal ──────────────────────────────────────────── */}
      {deleteModalInst && (() => {
        const inst = institutions.find((i) => i.id === deleteModalInst.id) ?? deleteModalInst;
        const hasSubscription = !!inst.subscription && inst.subscription.status !== "canceled";
        const hasRevenue = inst._count.revenue_transactions > 0;
        const blocked = hasSubscription || hasRevenue;
        return (
          <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
            <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
              <div className="flex items-start gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center flex-shrink-0">
                  <AlertTriangle size={18} className="text-red-600" />
                </div>
                <div>
                  <h3 className="font-display font-black text-navy-900 text-lg">Delete {inst.name}?</h3>
                  <p className="text-xs text-slate-400 mt-0.5">{inst.code}</p>
                </div>
              </div>

              <ul className="text-sm text-slate-600 space-y-1.5 mb-4 list-disc pl-4">
                <li><span className="font-semibold text-navy-900">{inst._count.memberships}</span> member{inst._count.memberships === 1 ? "" : "s"} will lose access to this institution (their PAII accounts are untouched)</li>
                <li><span className="font-semibold text-navy-900">{inst._count.courses}</span> course{inst._count.courses === 1 ? "" : "s"} will stay on PAII but become unaffiliated with this institution</li>
                <li>Domains, academic terms, cohorts, and certification deals are permanently deleted</li>
              </ul>

              <div className="flex gap-2 mb-4">
                <button onClick={() => exportMembers(inst)} disabled={exportingMembers} className="btn-outline !py-2 !px-3 !text-xs flex-1 justify-center flex items-center gap-1.5 disabled:opacity-60">
                  {exportingMembers ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} Export Members
                </button>
                <button onClick={() => exportCourses(inst)} disabled={exportingCourses} className="btn-outline !py-2 !px-3 !text-xs flex-1 justify-center flex items-center gap-1.5 disabled:opacity-60">
                  {exportingCourses ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} Export Courses
                </button>
              </div>

              {blocked ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 mb-5">
                  <p className="text-sm text-amber-800 font-semibold">Can't delete yet</p>
                  <p className="text-xs text-amber-700 mt-1">
                    {hasSubscription && "This institution has an active billing subscription — cancel it first. "}
                    {hasRevenue && "It has revenue/payout history that would be lost — settle those payouts first."}
                  </p>
                  {hasSubscription && (
                    <button
                      onClick={() => cancelSubscriptionNow(inst)}
                      disabled={cancelingSub}
                      className="btn-outline !py-1.5 !px-3 !text-xs mt-2.5 disabled:opacity-60 flex items-center gap-1.5"
                    >
                      {cancelingSub && <Loader2 size={12} className="animate-spin" />} Cancel Subscription Now
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-5">
                  This can't be undone. Export anything you need above first.
                </p>
              )}

              <div className="flex gap-3">
                <button onClick={() => setDeleteModalInst(null)} className="btn-outline flex-1 justify-center">Cancel</button>
                <button
                  onClick={confirmDelete}
                  disabled={blocked || deleting}
                  className="btn-primary !bg-red-600 hover:!bg-red-700 flex-1 justify-center disabled:opacity-50"
                >
                  {deleting && <Loader2 size={15} className="animate-spin" />} Delete Institution
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
