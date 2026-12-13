"use client";

import { useState } from "react";
import useSWR from "swr";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

interface SeatPriceTier { id: string; min_seats: number; max_seats: number | null; price_per_seat: string; sort_order: number; }

export default function SeatPricingPage() {
  const { accessToken } = useAuthStore();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const { data: raw, mutate } = useSWR(
    accessToken ? ["/admin/seat-price-tiers", accessToken] : null,
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r),
  );
  const tiers: SeatPriceTier[] = Array.isArray(raw) ? raw : [];

  async function savePrice(tier: SeatPriceTier) {
    const value = edits[tier.id];
    if (value === undefined) return;
    const price = Number(value);
    if (!price || price <= 0) { toast.error("Enter a valid price"); return; }
    setSaving(tier.id);
    try {
      await api.patch(`/admin/seat-price-tiers/${tier.id}`, { price_per_seat: price }, accessToken!);
      toast.success("Price updated");
      setEdits((p) => { const n = { ...p }; delete n[tier.id]; return n; });
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update price");
    } finally { setSaving(null); }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Seat Pricing</h1>
        <p className="text-slate-500 text-sm mt-0.5">Access Pass volume-discount bands — institutions pay this per seat, their students get PAII's catalog free</p>
      </div>

      <div className="card p-5">
        {tiers.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">No price tiers configured yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {tiers.map((t) => (
              <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                <p className="text-sm text-slate-600">{t.min_seats}{t.max_seats ? `–${t.max_seats}` : "+"} students</p>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-slate-400">$</span>
                  <input
                    type="number" min={0} step="0.01"
                    value={edits[t.id] ?? Number(t.price_per_seat).toFixed(0)}
                    onChange={(e) => setEdits((p) => ({ ...p, [t.id]: e.target.value }))}
                    className="input-base !py-1.5 !text-sm !w-24"
                  />
                  <span className="text-sm text-slate-400">/seat</span>
                  <button onClick={() => savePrice(t)} disabled={saving === t.id || edits[t.id] === undefined} className="btn-outline !py-1.5 !px-3 !text-xs disabled:opacity-40">
                    {saving === t.id ? <Loader2 size={12} className="animate-spin" /> : "Save"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
