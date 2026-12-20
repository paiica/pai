"use client";

import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Plus, Trash2, ChevronUp, ChevronDown, Loader2 } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

export default function MembershipBenefitsPage() {
  const { accessToken } = useAuthStore();
  const confirm = useConfirm();
  const { data, isLoading, mutate } = useSWR(
    accessToken ? ["/admin/membership-benefits", accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const benefits: any[] = data ?? [];

  const [draft, setDraft] = useState({ title: "", description: "", icon: "", category: "" });
  const [adding, setAdding] = useState(false);

  async function addBenefit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) return;
    setAdding(true);
    try {
      await api.post("/admin/membership-benefits", draft, accessToken!);
      setDraft({ title: "", description: "", icon: "", category: "" });
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to add benefit");
    } finally {
      setAdding(false);
    }
  }

  async function toggleActive(b: any) {
    try {
      await api.patch(`/admin/membership-benefits/${b.id}`, { is_active: !b.is_active }, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    }
  }

  async function deleteBenefit(id: string, title: string) {
    if (!(await confirm({ description: `Delete the "${title}" benefit? It will be removed from every plan.`, danger: true }))) return;
    try {
      await api.delete(`/admin/membership-benefits/${id}`, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to delete");
    }
  }

  async function move(index: number, direction: -1 | 1) {
    const reordered = [...benefits];
    const target = index + direction;
    if (target < 0 || target >= reordered.length) return;
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    try {
      await api.put("/admin/membership-benefits/reorder", { ordered_ids: reordered.map((b) => b.id) }, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to reorder");
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Membership Benefits</h1>
        <p className="text-slate-500 text-sm mt-0.5">The catalog of benefits plans can offer</p>
      </div>

      <form onSubmit={addBenefit} className="card p-5 space-y-3">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Add Benefit</p>
        <div className="grid grid-cols-2 gap-3">
          <input className="input-base" placeholder="Title *" value={draft.title} onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))} required />
          <input className="input-base" placeholder="Category (optional)" value={draft.category} onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))} />
          <input className="input-base col-span-2" placeholder="Description" value={draft.description} onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))} />
        </div>
        <button type="submit" disabled={adding} className="btn-primary !py-1.5 !px-3 !text-xs">
          {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add Benefit
        </button>
      </form>

      {isLoading ? (
        <div className="card p-12 text-center text-slate-400">Loading…</div>
      ) : benefits.length === 0 ? (
        <div className="card p-12 text-center text-slate-400">No benefits yet.</div>
      ) : (
        <div className="card overflow-hidden p-0">
          {benefits.map((b, i) => (
            <div key={b.id} className="flex items-center gap-3 px-5 py-3 border-b border-slate-50 last:border-0">
              <div className="flex flex-col">
                <button onClick={() => move(i, -1)} disabled={i === 0} className="text-slate-300 hover:text-navy-600 disabled:opacity-30"><ChevronUp size={13} /></button>
                <button onClick={() => move(i, 1)} disabled={i === benefits.length - 1} className="text-slate-300 hover:text-navy-600 disabled:opacity-30"><ChevronDown size={13} /></button>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800">{b.title}</p>
                {b.description && <p className="text-xs text-slate-400 mt-0.5">{b.description}</p>}
              </div>
              <button onClick={() => toggleActive(b)} className={cn("badge", b.is_active ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500")}>
                {b.is_active ? "Active" : "Inactive"}
              </button>
              <button onClick={() => deleteBenefit(b.id, b.title)} className="text-red-400 hover:text-red-600"><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
