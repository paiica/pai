"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import Link from "next/link";
import { ArrowLeft, Save, Loader2, Plus, Trash2 } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

const BILLING_FREQUENCIES = ["monthly", "annual", "lifetime", "one_time", "custom"] as const;

export default function MembershipPlanEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { accessToken } = useAuthStore();

  const { data: plan, isLoading, mutate } = useSWR(
    accessToken ? [`/admin/membership-plans/${id}`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const { data: allBenefits } = useSWR(accessToken ? ["/admin/membership-benefits", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));
  const { data: allCourses } = useSWR(accessToken ? ["/admin/courses", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));

  const [form, setForm] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [selectedBenefitIds, setSelectedBenefitIds] = useState<string[]>([]);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [discountRules, setDiscountRules] = useState<any[]>([]);

  useEffect(() => {
    if (!plan) return;
    setForm({
      name: plan.name, description: plan.description ?? "", price: String(plan.price), currency: plan.currency,
      billing_frequency: plan.billing_frequency, duration_days: plan.duration_days ?? "",
      promotional_price: plan.promotional_price ?? "", is_recommended: plan.is_recommended,
      visibility: plan.visibility, status: plan.status, terms_and_conditions: plan.terms_and_conditions ?? "",
    });
    setSelectedBenefitIds(plan.benefits?.map((b: any) => b.benefit_id) ?? []);
    setSelectedCourseIds(plan.free_courses?.filter((fc: any) => fc.course_id).map((fc: any) => fc.course_id) ?? []);
    setDiscountRules(plan.discount_rules?.map((r: any) => ({ scope: r.scope, course_id: r.course_id ?? "", certification_id: r.certification_id ?? "", discount_type: r.discount_type, discount_value: String(r.discount_value) })) ?? []);
  }, [plan]);

  if (isLoading || !form) return <div className="p-8 text-center text-slate-400">Loading…</div>;

  const benefits: any[] = allBenefits ?? [];
  const courses: any[] = Array.isArray(allCourses) ? allCourses : allCourses?.items ?? [];

  function set(key: string, value: any) {
    setForm((p: any) => ({ ...p, [key]: value }));
  }

  async function saveBasics() {
    setSaving(true);
    try {
      await api.patch(`/admin/membership-plans/${id}`, {
        ...form,
        price: parseFloat(form.price) || 0,
        promotional_price: form.promotional_price ? parseFloat(form.promotional_price) : null,
        duration_days: form.billing_frequency === "custom" ? parseInt(form.duration_days) || null : null,
      }, accessToken!);
      toast.success("Plan saved");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function saveBenefits() {
    try {
      await api.put(`/admin/membership-benefits/${id}/assign`, { benefit_ids: selectedBenefitIds }, accessToken!);
      toast.success("Benefits updated");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update benefits");
    }
  }

  async function saveFreeCourses() {
    try {
      await api.patch(`/admin/membership-plans/${id}/free-courses`, { course_ids: selectedCourseIds }, accessToken!);
      toast.success("Free courses updated");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update free courses");
    }
  }

  async function saveDiscountRules() {
    try {
      await api.patch(`/admin/membership-plans/${id}/discount-rules`, {
        rules: discountRules.map((r) => ({ ...r, discount_value: parseFloat(r.discount_value) || 0, course_id: r.course_id || undefined, certification_id: r.certification_id || undefined })),
      }, accessToken!);
      toast.success("Discount rules updated");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update discount rules");
    }
  }

  function toggleBenefit(bid: string) {
    setSelectedBenefitIds((p) => p.includes(bid) ? p.filter((x) => x !== bid) : [...p, bid]);
  }
  function toggleCourse(cid: string) {
    setSelectedCourseIds((p) => p.includes(cid) ? p.filter((x) => x !== cid) : [...p, cid]);
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-4xl">
      <Link href="/membership/plans" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-navy-700">
        <ArrowLeft size={13} /> Back to Plans
      </Link>
      <h1 className="text-2xl font-display font-black text-navy-900">{plan.name}</h1>

      {/* Basic Info */}
      <div className="card p-6 space-y-4">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Basic Info & Pricing</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Name</label>
            <input className="input-base" value={form.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Price</label>
            <input className="input-base" type="number" step="0.01" value={form.price} onChange={(e) => set("price", e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Currency</label>
            <input className="input-base" value={form.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} maxLength={3} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Billing Frequency</label>
            <select className="input-base" value={form.billing_frequency} onChange={(e) => set("billing_frequency", e.target.value)}>
              {BILLING_FREQUENCIES.map((f) => <option key={f} value={f}>{f.replace("_", " ")}</option>)}
            </select>
          </div>
          {form.billing_frequency === "custom" && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Duration (days)</label>
              <input className="input-base" type="number" value={form.duration_days} onChange={(e) => set("duration_days", e.target.value)} />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Promotional Price</label>
            <input className="input-base" type="number" step="0.01" value={form.promotional_price} onChange={(e) => set("promotional_price", e.target.value)} placeholder="None" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Visibility</label>
            <select className="input-base" value={form.visibility} onChange={(e) => set("visibility", e.target.value)}>
              <option value="public">Public</option>
              <option value="hidden">Hidden</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Status</label>
            <select className="input-base" value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div className="col-span-2 flex items-center gap-2 pt-6">
            <input type="checkbox" id="recommended" checked={form.is_recommended} onChange={(e) => set("is_recommended", e.target.checked)} />
            <label htmlFor="recommended" className="text-xs font-semibold text-slate-700">Highlight as recommended plan</label>
          </div>
          <div className="col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
            <textarea className="input-base h-20 resize-none" value={form.description} onChange={(e) => set("description", e.target.value)} />
          </div>
          <div className="col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Terms & Conditions</label>
            <textarea className="input-base h-20 resize-none" value={form.terms_and_conditions} onChange={(e) => set("terms_and_conditions", e.target.value)} />
          </div>
        </div>
        <button onClick={saveBasics} disabled={saving} className="btn-primary !py-2 !px-4 !text-xs">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save
        </button>
      </div>

      {/* Benefits */}
      <div className="card p-6 space-y-3">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Benefits</p>
        {benefits.length === 0 ? (
          <p className="text-sm text-slate-400">No benefits in the catalog yet — add some on the Benefits page first.</p>
        ) : (
          <div className="space-y-1.5">
            {benefits.map((b: any) => (
              <label key={b.id} className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={selectedBenefitIds.includes(b.id)} onChange={() => toggleBenefit(b.id)} />
                {b.title}
              </label>
            ))}
          </div>
        )}
        <button onClick={saveBenefits} className="btn-outline !py-1.5 !px-3 !text-xs">Save Benefits</button>
      </div>

      {/* Free Courses */}
      <div className="card p-6 space-y-3">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Free Courses</p>
        <p className="text-[11px] text-slate-400">Members on this plan enroll in these courses at no charge.</p>
        <div className="max-h-56 overflow-y-auto space-y-1.5 border border-slate-100 rounded-lg p-3">
          {courses.map((c: any) => (
            <label key={c.id} className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={selectedCourseIds.includes(c.id)} onChange={() => toggleCourse(c.id)} />
              {c.title}
            </label>
          ))}
        </div>
        <button onClick={saveFreeCourses} className="btn-outline !py-1.5 !px-3 !text-xs">Save Free Courses</button>
      </div>

      {/* Discount Rules */}
      <div className="card p-6 space-y-3">
        <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Discount Rules</p>
        <div className="space-y-2">
          {discountRules.map((rule, i) => (
            <div key={i} className="grid grid-cols-5 gap-2 items-center">
              <select className="input-base !py-1.5 !text-xs" value={rule.scope} onChange={(e) => setDiscountRules((p) => p.map((r, j) => j === i ? { ...r, scope: e.target.value } : r))}>
                <option value="all_courses">All Courses</option>
                <option value="all_certifications">All Certifications</option>
                <option value="specific_course">Specific Course</option>
                <option value="specific_certification">Specific Certification</option>
                <option value="category">Category</option>
              </select>
              {rule.scope === "specific_course" ? (
                <select className="input-base !py-1.5 !text-xs" value={rule.course_id} onChange={(e) => setDiscountRules((p) => p.map((r, j) => j === i ? { ...r, course_id: e.target.value } : r))}>
                  <option value="">Select course…</option>
                  {courses.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              ) : <div />}
              <select className="input-base !py-1.5 !text-xs" value={rule.discount_type} onChange={(e) => setDiscountRules((p) => p.map((r, j) => j === i ? { ...r, discount_type: e.target.value } : r))}>
                <option value="percentage">% Off</option>
                <option value="fixed">$ Off</option>
              </select>
              <input className="input-base !py-1.5 !text-xs" type="number" step="0.01" value={rule.discount_value} onChange={(e) => setDiscountRules((p) => p.map((r, j) => j === i ? { ...r, discount_value: e.target.value } : r))} />
              <button onClick={() => setDiscountRules((p) => p.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600"><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
        <button onClick={() => setDiscountRules((p) => [...p, { scope: "all_courses", course_id: "", certification_id: "", discount_type: "percentage", discount_value: "10" }])} className="btn-outline !py-1.5 !px-3 !text-xs">
          <Plus size={12} /> Add Rule
        </button>
        <button onClick={saveDiscountRules} className="btn-primary !py-1.5 !px-3 !text-xs ml-2">Save Discount Rules</button>
      </div>
    </div>
  );
}
