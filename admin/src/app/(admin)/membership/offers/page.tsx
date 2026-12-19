"use client";

import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Plus, Trash2, Loader2 } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

const EMPTY = { title: "", description: "", partner_name: "", discount_type: "percentage", discount_value: "", promo_code: "", destination_url: "", is_active: true };

export default function MemberOffersAdminPage() {
  const { accessToken } = useAuthStore();
  const confirm = useConfirm();
  const { data, isLoading, mutate } = useSWR(
    accessToken ? ["/admin/member-offers", accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const offers: any[] = data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title.trim() || !draft.partner_name.trim() || !draft.destination_url.trim()) { toast.error("Title, partner name, and destination URL are required"); return; }
    setSaving(true);
    try {
      await api.post("/admin/member-offers", { ...draft, discount_value: draft.discount_value ? parseFloat(draft.discount_value) : undefined }, accessToken!);
      setDraft(EMPTY);
      setCreateOpen(false);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to create");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(o: any) {
    try {
      await api.patch(`/admin/member-offers/${o.id}`, { is_active: !o.is_active }, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    }
  }

  async function del(id: string, title: string) {
    if (!(await confirm({ description: `Delete "${title}"?`, danger: true }))) return;
    try {
      await api.delete(`/admin/member-offers/${id}`, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to delete");
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Exclusive Member Offers</h1>
          <p className="text-slate-500 text-sm mt-0.5">Partner discounts and promotions for PAII members</p>
        </div>
        <button onClick={() => setCreateOpen((v) => !v)} className="btn-primary !py-2 !px-4 !text-xs"><Plus size={13} /> New Offer</button>
      </div>

      {createOpen && (
        <form onSubmit={create} className="card p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input className="input-base" placeholder="Title *" value={draft.title} onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))} required />
            <input className="input-base" placeholder="Partner Name *" value={draft.partner_name} onChange={(e) => setDraft((p) => ({ ...p, partner_name: e.target.value }))} required />
          </div>
          <input className="input-base" placeholder="Description" value={draft.description} onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))} />
          <div className="grid grid-cols-3 gap-3">
            <select className="input-base" value={draft.discount_type} onChange={(e) => setDraft((p) => ({ ...p, discount_type: e.target.value }))}>
              <option value="percentage">% Off</option>
              <option value="fixed">$ Off</option>
            </select>
            <input className="input-base" type="number" placeholder="Value" value={draft.discount_value} onChange={(e) => setDraft((p) => ({ ...p, discount_value: e.target.value }))} />
            <input className="input-base" placeholder="Promo Code (optional)" value={draft.promo_code} onChange={(e) => setDraft((p) => ({ ...p, promo_code: e.target.value }))} />
          </div>
          <input className="input-base" placeholder="Destination URL *" value={draft.destination_url} onChange={(e) => setDraft((p) => ({ ...p, destination_url: e.target.value }))} required />
          <button type="submit" disabled={saving} className="btn-primary !py-1.5 !px-3 !text-xs">{saving ? <Loader2 size={12} className="animate-spin" /> : null} Create</button>
        </form>
      )}

      {isLoading ? (
        <div className="card p-12 text-center text-slate-400">Loading…</div>
      ) : offers.length === 0 ? (
        <div className="card p-12 text-center text-slate-400">No offers yet.</div>
      ) : (
        <div className="card overflow-hidden p-0">
          {offers.map((o: any) => (
            <div key={o.id} className="flex items-center gap-3 px-5 py-3 border-b border-slate-50 last:border-0">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800">{o.title}</p>
                <p className="text-xs text-slate-400">{o.partner_name}{o.discount_value ? ` · ${o.discount_type === "percentage" ? `${o.discount_value}% off` : `$${o.discount_value} off`}` : ""}</p>
              </div>
              <button onClick={() => toggleActive(o)} className={cn("badge", o.is_active ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500")}>
                {o.is_active ? "Active" : "Inactive"}
              </button>
              <button onClick={() => del(o.id, o.title)} className="text-red-400 hover:text-red-600"><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
