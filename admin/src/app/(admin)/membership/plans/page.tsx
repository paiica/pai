"use client";

import { useState, useId } from "react";
import useSWR from "swr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { PlusCircle, Copy, Trash2, Loader2, Star, X } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

const BILLING_FREQUENCIES = ["monthly", "annual", "lifetime", "one_time", "custom"] as const;

const EMPTY_FORM = {
  name: "", price: "", currency: "USD", billing_frequency: "monthly" as typeof BILLING_FREQUENCIES[number],
  duration_days: "", promotional_price: "", description: "", terms_and_conditions: "",
  visibility: "public" as "public" | "hidden", status: "active" as "active" | "inactive", is_recommended: false,
};

export default function MembershipPlansPage() {
  const fieldId = useId();
  const { accessToken } = useAuthStore();
  const router = useRouter();
  const confirm = useConfirm();
  const { data, isLoading, mutate } = useSWR(
    accessToken ? ["/admin/membership-plans", accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const plans: any[] = data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  function set(key: string, value: any) {
    setForm((p) => ({ ...p, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.price) {
      toast.error("Name and price are required.");
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<any>("/admin/membership-plans", {
        ...form,
        price: parseFloat(form.price) || 0,
        promotional_price: form.promotional_price ? parseFloat(form.promotional_price) : undefined,
        duration_days: form.billing_frequency === "custom" ? parseInt(form.duration_days) || undefined : undefined,
      }, accessToken!);
      const created = res.data ?? res;
      toast.success("Plan created — continue setting it up below");
      setForm(EMPTY_FORM);
      setCreateOpen(false);
      // Benefits, free courses, and discount rules all require an existing
      // plan ID (separate endpoints scoped to :id), so they can't be set in
      // this same creation request — landing straight in the full editor
      // keeps this feeling like one continuous flow instead of a dead end
      // where the admin has to go find an "Edit" button themselves.
      router.push(`/membership/plans/${created.id}`);
    } catch (err: any) {
      toast.error(err.message ?? "Failed to create plan");
    } finally {
      setSaving(false);
    }
  }

  async function duplicate(id: string) {
    try {
      await api.post(`/admin/membership-plans/${id}/duplicate`, {}, accessToken!);
      toast.success("Plan duplicated");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to duplicate");
    }
  }

  async function deletePlan(id: string, name: string) {
    if (!(await confirm({ description: `Delete the "${name}" membership plan? This can't be undone.`, danger: true }))) return;
    try {
      await api.delete(`/admin/membership-plans/${id}`, accessToken!);
      toast.success("Plan deleted");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to delete");
    }
  }

  async function toggleStatus(id: string, status: string) {
    try {
      await api.patch(`/admin/membership-plans/${id}`, { status: status === "active" ? "inactive" : "active" }, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Membership Plans</h1>
          <p className="text-slate-500 text-sm mt-0.5">Create and manage every PAII membership tier</p>
        </div>
        <button onClick={() => setCreateOpen((v) => !v)} className="btn-primary !py-2 !px-4 !text-xs flex-shrink-0">
          <PlusCircle size={13} /> New Plan
        </button>
      </div>

      {createOpen && (
        <form onSubmit={handleSubmit} className="card p-6 border-navy-200 bg-navy-50/30 space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">New Membership Plan</p>
            <p className="text-[11px] text-slate-400">Benefits, free courses, and discounts are set on the next screen</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="col-span-2">
              <label htmlFor={`${fieldId}-name`} className="block text-xs font-semibold text-slate-700 mb-1.5">Name *</label>
              <input id={`${fieldId}-name`} className="input-base" value={form.name} onChange={(e) => set("name", e.target.value)} required />
            </div>
            <div>
              <label htmlFor={`${fieldId}-price`} className="block text-xs font-semibold text-slate-700 mb-1.5">Price *</label>
              <input id={`${fieldId}-price`} className="input-base" type="number" step="0.01" min="0" value={form.price} onChange={(e) => set("price", e.target.value)} required />
            </div>
            <div>
              <label htmlFor={`${fieldId}-currency`} className="block text-xs font-semibold text-slate-700 mb-1.5">Currency</label>
              <input id={`${fieldId}-currency`} className="input-base" value={form.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} maxLength={3} />
            </div>
            <div>
              <label htmlFor={`${fieldId}-billing-frequency`} className="block text-xs font-semibold text-slate-700 mb-1.5">Billing Frequency</label>
              <select id={`${fieldId}-billing-frequency`} className="input-base" value={form.billing_frequency} onChange={(e) => set("billing_frequency", e.target.value)}>
                {BILLING_FREQUENCIES.map((f) => <option key={f} value={f}>{f.replace("_", " ")}</option>)}
              </select>
            </div>
            {form.billing_frequency === "custom" && (
              <div>
                <label htmlFor={`${fieldId}-duration-days`} className="block text-xs font-semibold text-slate-700 mb-1.5">Duration (days)</label>
                <input id={`${fieldId}-duration-days`} className="input-base" type="number" min="1" value={form.duration_days} onChange={(e) => set("duration_days", e.target.value)} />
              </div>
            )}
            <div>
              <label htmlFor={`${fieldId}-promotional-price`} className="block text-xs font-semibold text-slate-700 mb-1.5">Promotional Price</label>
              <input id={`${fieldId}-promotional-price`} className="input-base" type="number" step="0.01" min="0" value={form.promotional_price} onChange={(e) => set("promotional_price", e.target.value)} placeholder="None" />
            </div>
            <div>
              <label htmlFor={`${fieldId}-visibility`} className="block text-xs font-semibold text-slate-700 mb-1.5">Visibility</label>
              <select id={`${fieldId}-visibility`} className="input-base" value={form.visibility} onChange={(e) => set("visibility", e.target.value)}>
                <option value="public">Public</option>
                <option value="hidden">Hidden</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${fieldId}-status`} className="block text-xs font-semibold text-slate-700 mb-1.5">Status</label>
              <select id={`${fieldId}-status`} className="input-base" value={form.status} onChange={(e) => set("status", e.target.value)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div className="col-span-2 flex items-center gap-2 pt-6">
              <input type="checkbox" id="new-recommended" checked={form.is_recommended} onChange={(e) => set("is_recommended", e.target.checked)} />
              <label htmlFor="new-recommended" className="text-xs font-semibold text-slate-700">Highlight as recommended plan</label>
            </div>
            <div className="col-span-4">
              <label htmlFor={`${fieldId}-description`} className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
              <textarea id={`${fieldId}-description`} className="input-base h-16 resize-none" value={form.description} onChange={(e) => set("description", e.target.value)} />
            </div>
            <div className="col-span-4">
              <label htmlFor={`${fieldId}-terms-conditions`} className="block text-xs font-semibold text-slate-700 mb-1.5">Terms & Conditions</label>
              <textarea id={`${fieldId}-terms-conditions`} className="input-base h-16 resize-none" value={form.terms_and_conditions} onChange={(e) => set("terms_and_conditions", e.target.value)} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="submit" disabled={saving} className="btn-primary !py-2 !px-4 !text-xs">
              {saving ? <Loader2 size={12} className="animate-spin" /> : <PlusCircle size={12} />} Create & Continue Setup
            </button>
            <button type="button" onClick={() => { setCreateOpen(false); setForm(EMPTY_FORM); }} className="btn-outline !py-2 !px-4 !text-xs"><X size={12} /> Cancel</button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="card p-12 text-center text-slate-400">Loading…</div>
      ) : plans.length === 0 ? (
        <div className="card p-12 text-center text-slate-400">No membership plans yet.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {plans.map((plan) => (
            <div key={plan.id} className="card p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-display font-bold text-navy-900 text-sm flex items-center gap-1.5">
                    {plan.is_recommended && <Star size={12} className="text-amber-400 fill-amber-400" />}
                    {plan.name}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">{plan.billing_frequency.replace("_", " ")}</p>
                </div>
                <button onClick={() => toggleStatus(plan.id, plan.status)} className={cn("badge", plan.status === "active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500")}>
                  {plan.status}
                </button>
              </div>
              <p className="text-2xl font-black text-navy-900">${Number(plan.price).toFixed(2)} <span className="text-xs font-normal text-slate-400">{plan.currency}</span></p>
              <p className="text-xs text-slate-500">{plan._count?.memberships ?? 0} member(s) · {plan.benefits?.length ?? 0} benefit(s)</p>
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <Link href={`/membership/plans/${plan.id}`} className="btn-outline !py-1.5 !px-3 !text-xs flex-1 justify-center">Edit</Link>
                <button onClick={() => duplicate(plan.id)} className="btn-outline !py-1.5 !px-2 !text-xs" title="Duplicate"><Copy size={12} /></button>
                <button onClick={() => deletePlan(plan.id, plan.name)} className="btn-outline !py-1.5 !px-2 !text-xs text-red-500 hover:border-red-300" title="Delete"><Trash2 size={12} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
