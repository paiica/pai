"use client";

import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import toast from "react-hot-toast";
import { PlusCircle, Copy, Trash2, Loader2, Star } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

const BILLING_FREQUENCIES = ["monthly", "annual", "lifetime", "one_time", "custom"] as const;

export default function MembershipPlansPage() {
  const { accessToken } = useAuthStore();
  const confirm = useConfirm();
  const { data, isLoading, mutate } = useSWR(
    accessToken ? ["/admin/membership-plans", accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const plans: any[] = data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", price: "", currency: "USD", billing_frequency: "monthly" as typeof BILLING_FREQUENCIES[number], description: "" });

  function set(key: string, value: string) {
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
      await api.post("/admin/membership-plans", { ...form, price: parseFloat(form.price) || 0 }, accessToken!);
      toast.success("Membership plan created!");
      setForm({ name: "", price: "", currency: "USD", billing_frequency: "monthly", description: "" });
      setCreateOpen(false);
      mutate();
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
          <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">New Membership Plan</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Name *</label>
              <input className="input-base" value={form.name} onChange={(e) => set("name", e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Price *</label>
              <input className="input-base" type="number" step="0.01" min="0" value={form.price} onChange={(e) => set("price", e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Currency</label>
              <input className="input-base" value={form.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} maxLength={3} />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Billing Frequency</label>
              <select className="input-base" value={form.billing_frequency} onChange={(e) => set("billing_frequency", e.target.value)}>
                {BILLING_FREQUENCIES.map((f) => <option key={f} value={f}>{f.replace("_", " ")}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
              <input className="input-base" value={form.description} onChange={(e) => set("description", e.target.value)} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="submit" disabled={saving} className="btn-primary !py-2 !px-4 !text-xs">
              {saving ? <Loader2 size={12} className="animate-spin" /> : null} Create Plan
            </button>
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-outline !py-2 !px-4 !text-xs">Cancel</button>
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
