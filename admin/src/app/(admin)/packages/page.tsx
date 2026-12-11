"use client";

import { useState, useEffect } from "react";
import useSWR from "swr";
import { Package as PackageIcon, Plus, Loader2, Check, X, Trash2, Pencil } from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";

interface Package {
  id: string;
  name: string;
  tier: "starter" | "professional" | "enterprise";
  monthly_price: string | null;
  student_limit: number | null;
  professor_limit: number | null;
  course_limit: number | null;
  features: string[];
  is_active: boolean;
  sort_order: number;
}

const EMPTY = { name: "", tier: "starter" as Package["tier"], monthly_price: "", student_limit: "", professor_limit: "", course_limit: "", features: "" };

const TIER_LABEL: Record<Package["tier"], string> = { starter: "Starter", professional: "Professional", enterprise: "Enterprise" };

function limitLabel(n: number | null) {
  return n == null ? "Unlimited" : String(n);
}

interface SeatPriceTier { id: string; min_seats: number; max_seats: number | null; price_per_seat: string; sort_order: number; }

// Access Pass's volume-discount bands — e.g. 10-100 seats/$600, 101-600/$400,
// 601+/$250. Separate from Package above: this prices the bulk-seat-license
// path (students get PAII's existing catalog free), not the branded-portal
// subscription.
function SeatPriceTiersSection() {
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

  if (tiers.length === 0) return null;

  return (
    <div className="card p-5">
      <p className="font-semibold text-navy-900 text-sm mb-1">Access Pass — Seat Pricing</p>
      <p className="text-xs text-slate-400 mb-4">Volume-discount bands for bulk student seats — institutions pay this per seat, students get PAII's catalog free</p>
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
    </div>
  );
}

export default function PackagesPage() {
  const { accessToken } = useAuthStore();
  const confirm = useConfirm();

  const { data: raw, mutate } = useSWR(
    accessToken ? ["/admin/packages", accessToken] : null,
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r)
  );
  const packages: Package[] = Array.isArray(raw) ? raw : [];

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const [editingPkg, setEditingPkg] = useState<Package | null>(null);
  const [editForm, setEditForm] = useState(EMPTY);
  const [editSaving, setEditSaving] = useState(false);

  useEffect(() => {
    if (!editingPkg) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setEditingPkg(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingPkg]);

  async function createPackage() {
    if (!form.name.trim()) { toast.error("Package name is required"); return; }
    setSaving(true);
    try {
      await api.post("/admin/packages", {
        name: form.name.trim(),
        tier: form.tier,
        monthly_price: form.monthly_price ? Number(form.monthly_price) : null,
        student_limit: form.student_limit ? Number(form.student_limit) : null,
        professor_limit: form.professor_limit ? Number(form.professor_limit) : null,
        course_limit: form.course_limit ? Number(form.course_limit) : null,
        features: form.features.split(",").map((f) => f.trim().toUpperCase()).filter(Boolean),
      }, accessToken!);
      toast.success("Package created");
      mutate(); setShowForm(false); setForm(EMPTY);
    } catch (e: any) {
      toast.error(e.message ?? "Failed to create package");
    } finally { setSaving(false); }
  }

  async function updateField(pkg: Package, field: string, value: any) {
    try {
      await api.patch(`/admin/packages/${pkg.id}`, { [field]: value }, accessToken!);
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update package");
    }
  }

  async function togglePriceActive(pkg: Package) {
    await updateField(pkg, "is_active", !pkg.is_active);
    toast.success(pkg.is_active ? "Package deactivated" : "Package activated");
  }

  function openEdit(pkg: Package) {
    setEditingPkg(pkg);
    setEditForm({
      name: pkg.name,
      tier: pkg.tier,
      monthly_price: pkg.monthly_price != null ? String(pkg.monthly_price) : "",
      student_limit: pkg.student_limit != null ? String(pkg.student_limit) : "",
      professor_limit: pkg.professor_limit != null ? String(pkg.professor_limit) : "",
      course_limit: pkg.course_limit != null ? String(pkg.course_limit) : "",
      features: pkg.features.join(", "),
    });
  }

  async function saveEdit() {
    if (!editingPkg || !editForm.name.trim()) { toast.error("Package name is required"); return; }
    setEditSaving(true);
    try {
      await api.patch(`/admin/packages/${editingPkg.id}`, {
        name: editForm.name.trim(),
        tier: editForm.tier,
        monthly_price: editForm.monthly_price ? Number(editForm.monthly_price) : null,
        student_limit: editForm.student_limit ? Number(editForm.student_limit) : null,
        professor_limit: editForm.professor_limit ? Number(editForm.professor_limit) : null,
        course_limit: editForm.course_limit ? Number(editForm.course_limit) : null,
        features: editForm.features.split(",").map((f) => f.trim().toUpperCase()).filter(Boolean),
      }, accessToken!);
      toast.success("Package updated");
      setEditingPkg(null);
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to update package");
    } finally { setEditSaving(false); }
  }

  async function deletePackage(pkg: Package) {
    if (!(await confirm({ description: `Delete "${pkg.name}"? Only allowed if no institution has ever subscribed to it.`, danger: true }))) return;
    try {
      await api.delete(`/admin/packages/${pkg.id}`, accessToken!);
      toast.success("Package deleted");
      mutate();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to delete package");
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Packages</h1>
          <p className="text-slate-500 text-sm mt-0.5">Academic Cloud subscription tiers — pricing, limits, and features for institutions</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)} className="btn-primary flex items-center gap-2">
          {showForm ? <X size={14} /> : <Plus size={14} />}
          {showForm ? "Cancel" : "New Package"}
        </button>
      </div>

      {showForm && (
        <div className="card p-5 border-2 border-navy-200">
          <p className="font-semibold text-navy-900 text-sm mb-4">New Package</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Name *</label>
              <input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} className="input-base text-sm" placeholder="Professional" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Tier</label>
              <select value={form.tier} onChange={(e) => setForm((p) => ({ ...p, tier: e.target.value as Package["tier"] }))} className="input-base text-sm">
                <option value="starter">Starter</option>
                <option value="professional">Professional</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Monthly Price (USD)</label>
              <input type="number" min={0} step="0.01" value={form.monthly_price} onChange={(e) => setForm((p) => ({ ...p, monthly_price: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for custom/contact-us" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Student Limit</label>
              <input type="number" min={0} value={form.student_limit} onChange={(e) => setForm((p) => ({ ...p, student_limit: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for unlimited" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Professor Limit</label>
              <input type="number" min={0} value={form.professor_limit} onChange={(e) => setForm((p) => ({ ...p, professor_limit: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for unlimited" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Course Limit</label>
              <input type="number" min={0} value={form.course_limit} onChange={(e) => setForm((p) => ({ ...p, course_limit: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for unlimited" />
            </div>
            <div className="sm:col-span-3">
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Features (comma-separated)</label>
              <input value={form.features} onChange={(e) => setForm((p) => ({ ...p, features: e.target.value }))} className="input-base text-sm" placeholder="PRIVATE_COURSES, CERTIFICATES, ANALYTICS" />
            </div>
          </div>
          <button onClick={createPackage} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60 flex items-center gap-1.5">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
            Create
          </button>
        </div>
      )}

      {packages.length === 0 ? (
        <div className="card p-12 text-center">
          <PackageIcon size={32} className="text-slate-200 mx-auto mb-3" />
          <p className="font-semibold text-slate-500">No packages yet</p>
          <p className="text-slate-400 text-sm mt-1">Create Starter/Professional/Enterprise tiers for institutions to subscribe to.</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {packages.map((pkg) => (
            <div key={pkg.id} className={`card p-5 ${!pkg.is_active ? "opacity-50" : ""}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wide bg-navy-50 text-navy-700 px-2 py-0.5 rounded-full">{TIER_LABEL[pkg.tier]}</span>
                <div className="flex items-center gap-1">
                  <button onClick={() => openEdit(pkg)} className="text-slate-300 hover:text-navy-600 transition-colors" title="Edit">
                    <Pencil size={14} />
                  </button>
                  <button onClick={() => deletePackage(pkg)} className="text-slate-300 hover:text-red-500 transition-colors" title="Delete">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <h3 className="font-display font-black text-navy-900 text-lg mb-1">{pkg.name}</h3>
              <p className="text-2xl font-display font-black text-navy-900 mb-4">
                {pkg.monthly_price != null ? `$${Number(pkg.monthly_price).toFixed(0)}/mo` : "Contact us"}
              </p>
              <div className="space-y-1.5 text-sm text-slate-600 mb-4">
                <p>Students: {limitLabel(pkg.student_limit)}</p>
                <p>Professors: {limitLabel(pkg.professor_limit)}</p>
                <p>Courses: {limitLabel(pkg.course_limit)}</p>
              </div>
              {pkg.features.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-4">
                  {pkg.features.map((f) => (
                    <span key={f} className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">{f}</span>
                  ))}
                </div>
              )}
              <button onClick={() => togglePriceActive(pkg)} className="btn-outline !py-1.5 !px-3 !text-xs w-full justify-center">
                {pkg.is_active ? "Deactivate" : "Activate"}
              </button>
            </div>
          ))}
        </div>
      )}

      <SeatPriceTiersSection />

      {editingPkg && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6">
            <h3 className="font-display font-black text-navy-900 text-lg mb-4">Edit {editingPkg.name}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Name *</label>
                <input value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} className="input-base text-sm" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Tier</label>
                <select value={editForm.tier} onChange={(e) => setEditForm((p) => ({ ...p, tier: e.target.value as Package["tier"] }))} className="input-base text-sm">
                  <option value="starter">Starter</option>
                  <option value="professional">Professional</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Monthly Price (USD)</label>
                <input type="number" min={0} step="0.01" value={editForm.monthly_price} onChange={(e) => setEditForm((p) => ({ ...p, monthly_price: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for custom/contact-us" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Student Limit</label>
                <input type="number" min={0} value={editForm.student_limit} onChange={(e) => setEditForm((p) => ({ ...p, student_limit: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for unlimited" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Professor Limit</label>
                <input type="number" min={0} value={editForm.professor_limit} onChange={(e) => setEditForm((p) => ({ ...p, professor_limit: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for unlimited" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Course Limit</label>
                <input type="number" min={0} value={editForm.course_limit} onChange={(e) => setEditForm((p) => ({ ...p, course_limit: e.target.value }))} className="input-base text-sm" placeholder="Leave blank for unlimited" />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 block">Features (comma-separated)</label>
                <input value={editForm.features} onChange={(e) => setEditForm((p) => ({ ...p, features: e.target.value }))} className="input-base text-sm" placeholder="PRIVATE_COURSES, CERTIFICATES, ANALYTICS" />
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setEditingPkg(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={saveEdit} disabled={editSaving} className="btn-primary flex-1 justify-center disabled:opacity-60">
                {editSaving && <Loader2 size={15} className="animate-spin" />} Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
