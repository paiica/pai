"use client";

import { useState, useEffect, useMemo, useId } from "react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import Link from "next/link";
import {
  ArrowLeft, Save, Loader2, Plus, Trash2, X, Search, Settings, Star, BookOpen, Tag,
  CheckCircle2, AlertCircle, Award,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const BILLING_FREQUENCIES = ["monthly", "annual", "lifetime", "one_time", "custom"] as const;

const TABS = [
  { key: "basics", label: "Basic Info & Pricing", icon: Settings },
  { key: "benefits", label: "Benefits", icon: Star },
  { key: "free_courses", label: "Free Access", icon: BookOpen },
  { key: "discounts", label: "Discount Rules", icon: Tag },
] as const;
type TabKey = typeof TABS[number]["key"];

function basicsFromPlan(plan: any) {
  return {
    name: plan.name, description: plan.description ?? "", price: String(plan.price), currency: plan.currency,
    billing_frequency: plan.billing_frequency, duration_days: plan.duration_days != null ? String(plan.duration_days) : "",
    promotional_price: plan.promotional_price != null ? String(plan.promotional_price) : "", is_recommended: plan.is_recommended,
    visibility: plan.visibility, status: plan.status, terms_and_conditions: plan.terms_and_conditions ?? "",
  };
}

function discountRulesFromPlan(plan: any) {
  return (plan.discount_rules ?? []).map((r: any) => ({
    scope: r.scope, course_id: r.course_id ?? "", certification_id: r.certification_id ?? "", category: r.category ?? "",
    discount_type: r.discount_type, discount_value: String(r.discount_value), applies_to: r.applies_to ?? "both",
  }));
}

export default function MembershipPlanEditorPage() {
  const fieldId = useId();
  const { id } = useParams<{ id: string }>();
  const { accessToken } = useAuthStore();
  const [activeTab, setActiveTab] = useState<TabKey>("basics");

  const { data: plan, isLoading, mutate } = useSWR(
    accessToken ? [`/admin/membership-plans/${id}`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const { data: allBenefits } = useSWR(accessToken ? ["/admin/membership-benefits", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));
  const { data: allCourses } = useSWR(accessToken ? ["/admin/courses", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));
  const { data: allCerts } = useSWR(accessToken ? ["/admin/certifications", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));

  const [form, setForm] = useState<any>(null);
  const [selectedBenefitIds, setSelectedBenefitIds] = useState<string[]>([]);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [selectedCertIds, setSelectedCertIds] = useState<string[]>([]);
  const [discountRules, setDiscountRules] = useState<any[]>([]);

  const [savingBasics, setSavingBasics] = useState(false);
  const [savingBenefits, setSavingBenefits] = useState(false);
  const [savingFreeAccess, setSavingFreeAccess] = useState(false);
  const [savingDiscounts, setSavingDiscounts] = useState(false);

  const [benefitSearch, setBenefitSearch] = useState("");
  const [courseSearch, setCourseSearch] = useState("");
  const [certSearch, setCertSearch] = useState("");

  function resetFromPlan(p: any) {
    setForm(basicsFromPlan(p));
    setSelectedBenefitIds(p.benefits?.map((b: any) => b.benefit_id) ?? []);
    setSelectedCourseIds(p.free_courses?.filter((fc: any) => fc.course_id).map((fc: any) => fc.course_id) ?? []);
    setSelectedCertIds(p.free_certifications?.map((fc: any) => fc.certification_id) ?? []);
    setDiscountRules(discountRulesFromPlan(p));
  }

  useEffect(() => {
    if (plan) resetFromPlan(plan);
  }, [plan]);

  const benefits: any[] = allBenefits ?? [];
  const courses: any[] = Array.isArray(allCourses) ? allCourses : allCourses?.items ?? [];
  const certifications: any[] = Array.isArray(allCerts) ? allCerts : allCerts?.items ?? [];

  // ── Dirty-state tracking per section — each tab's Save/Cancel pair only
  // makes sense if we actually know whether anything changed since the
  // last successful save, not just since the page loaded.
  const basicsDirty = useMemo(() => plan && form && JSON.stringify(basicsFromPlan(plan)) !== JSON.stringify(form), [plan, form]);
  const benefitsDirty = useMemo(() => {
    if (!plan) return false;
    const original = (plan.benefits?.map((b: any) => b.benefit_id) ?? []).slice().sort();
    const current = selectedBenefitIds.slice().sort();
    return JSON.stringify(original) !== JSON.stringify(current);
  }, [plan, selectedBenefitIds]);
  const coursesDirty = useMemo(() => {
    if (!plan) return false;
    const original = (plan.free_courses?.filter((fc: any) => fc.course_id).map((fc: any) => fc.course_id) ?? []).slice().sort();
    const current = selectedCourseIds.slice().sort();
    return JSON.stringify(original) !== JSON.stringify(current);
  }, [plan, selectedCourseIds]);
  const certsDirty = useMemo(() => {
    if (!plan) return false;
    const original = (plan.free_certifications?.map((fc: any) => fc.certification_id) ?? []).slice().sort();
    const current = selectedCertIds.slice().sort();
    return JSON.stringify(original) !== JSON.stringify(current);
  }, [plan, selectedCertIds]);
  const freeAccessDirty = coursesDirty || certsDirty;
  const discountsDirty = useMemo(() => plan && JSON.stringify(discountRulesFromPlan(plan)) !== JSON.stringify(discountRules), [plan, discountRules]);

  if (isLoading || !form || !plan) return (
    <div className="p-8 flex items-center justify-center gap-2 text-slate-400">
      <Loader2 size={18} className="animate-spin" /> Loading plan…
    </div>
  );

  function set(key: string, value: any) {
    setForm((p: any) => ({ ...p, [key]: value }));
  }

  async function saveBasics() {
    setSavingBasics(true);
    try {
      await api.patch(`/admin/membership-plans/${id}`, {
        ...form,
        price: parseFloat(form.price) || 0,
        promotional_price: form.promotional_price ? parseFloat(form.promotional_price) : null,
        duration_days: form.billing_frequency === "custom" ? parseInt(form.duration_days) || null : null,
      }, accessToken!);
      toast.success("Basic info & pricing saved");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save");
    } finally {
      setSavingBasics(false);
    }
  }

  async function saveBenefits() {
    setSavingBenefits(true);
    try {
      await api.put(`/admin/membership-benefits/${id}/assign`, { benefit_ids: selectedBenefitIds }, accessToken!);
      toast.success("Benefits updated");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update benefits");
    } finally {
      setSavingBenefits(false);
    }
  }

  async function saveFreeAccess() {
    setSavingFreeAccess(true);
    try {
      await Promise.all([
        coursesDirty ? api.patch(`/admin/membership-plans/${id}/free-courses`, { course_ids: selectedCourseIds }, accessToken!) : Promise.resolve(),
        certsDirty ? api.patch(`/admin/membership-plans/${id}/free-certifications`, { certification_ids: selectedCertIds }, accessToken!) : Promise.resolve(),
      ]);
      toast.success("Free access updated");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update free access");
    } finally {
      setSavingFreeAccess(false);
    }
  }

  async function saveDiscountRules() {
    for (const r of discountRules) {
      if (r.scope === "specific_course" && !r.course_id) { toast.error("Pick a course for every \"Specific Course\" rule"); return; }
      if (r.scope === "specific_certification" && !r.certification_id) { toast.error("Pick a certification for every \"Specific Certification\" rule"); return; }
      if (r.scope === "category" && !r.category.trim()) { toast.error("Enter a category for every \"Category\" rule"); return; }
      if (!r.discount_value || parseFloat(r.discount_value) <= 0) { toast.error("Every rule needs a discount value greater than 0"); return; }
    }
    setSavingDiscounts(true);
    try {
      await api.patch(`/admin/membership-plans/${id}/discount-rules`, {
        rules: discountRules.map((r) => ({
          scope: r.scope, discount_type: r.discount_type, discount_value: parseFloat(r.discount_value) || 0,
          course_id: r.scope === "specific_course" ? r.course_id : undefined,
          certification_id: r.scope === "specific_certification" ? r.certification_id : undefined,
          category: r.scope === "category" ? r.category.trim() : undefined,
          applies_to: r.applies_to,
        })),
      }, accessToken!);
      toast.success("Discount rules updated");
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update discount rules");
    } finally {
      setSavingDiscounts(false);
    }
  }

  function toggleBenefit(bid: string) {
    setSelectedBenefitIds((p) => p.includes(bid) ? p.filter((x) => x !== bid) : [...p, bid]);
  }
  function toggleCourse(cid: string) {
    setSelectedCourseIds((p) => p.includes(cid) ? p.filter((x) => x !== cid) : [...p, cid]);
  }
  function toggleCert(cid: string) {
    setSelectedCertIds((p) => p.includes(cid) ? p.filter((x) => x !== cid) : [...p, cid]);
  }
  function updateRule(i: number, patch: any) {
    setDiscountRules((p) => p.map((r, j) => j === i ? { ...r, ...patch } : r));
  }

  const filteredBenefits = benefits.filter((b) => b.title.toLowerCase().includes(benefitSearch.toLowerCase()));
  const filteredCourses = courses.filter((c) => c.title.toLowerCase().includes(courseSearch.toLowerCase()));
  const filteredCerts = certifications.filter((c) => c.title.toLowerCase().includes(certSearch.toLowerCase()) || c.acronym?.toLowerCase().includes(certSearch.toLowerCase()));
  const allFilteredCoursesSelected = filteredCourses.length > 0 && filteredCourses.every((c: any) => selectedCourseIds.includes(c.id));
  const allFilteredCertsSelected = filteredCerts.length > 0 && filteredCerts.every((c: any) => selectedCertIds.includes(c.id));

  function toggleSelectAllCourses() {
    setSelectedCourseIds((p) => allFilteredCoursesSelected
      ? p.filter((id) => !filteredCourses.some((c: any) => c.id === id))
      : Array.from(new Set([...p, ...filteredCourses.map((c: any) => c.id)])));
  }
  function toggleSelectAllCerts() {
    setSelectedCertIds((p) => allFilteredCertsSelected
      ? p.filter((id) => !filteredCerts.some((c: any) => c.id === id))
      : Array.from(new Set([...p, ...filteredCerts.map((c: any) => c.id)])));
  }

  function SaveCancelBar({ dirty, saving, onSave, onCancel }: { dirty: boolean; saving: boolean; onSave: () => void; onCancel: () => void }) {
    return (
      <div className="flex items-center gap-3 pt-4 border-t border-slate-100">
        <button onClick={onSave} disabled={!dirty || saving} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-40">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save Changes
        </button>
        <button onClick={onCancel} disabled={!dirty || saving} className="btn-outline !py-2 !px-4 !text-xs disabled:opacity-40">
          <X size={12} /> Cancel
        </button>
        {dirty && (
          <span className="flex items-center gap-1 text-[11px] text-amber-600 font-medium">
            <AlertCircle size={12} /> Unsaved changes
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-4xl">
      <Link href="/membership/plans" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-navy-700">
        <ArrowLeft size={13} /> Back to Plans
      </Link>

      {/* Sticky summary header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900 flex items-center gap-2">
            {plan.is_recommended && <Star size={18} className="text-amber-400 fill-amber-400" />}
            {plan.name}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            ${Number(plan.promotional_price ?? plan.price).toFixed(2)} {plan.currency} / {plan.billing_frequency.replace("_", " ")}
            {" · "}{plan._count?.memberships ?? 0} member(s)
          </p>
        </div>
        <span className={cn("badge", plan.status === "active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500")}>
          {plan.status}
        </span>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {TABS.map(({ key, label, icon: Icon }) => {
          const dirty = key === "basics" ? basicsDirty : key === "benefits" ? benefitsDirty : key === "free_courses" ? freeAccessDirty : discountsDirty;
          return (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={cn(
                "flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors",
                activeTab === key ? "border-navy-900 text-navy-900" : "border-transparent text-slate-400 hover:text-slate-600",
              )}
            >
              <Icon size={14} /> {label}
              {dirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
            </button>
          );
        })}
      </div>

      {/* Basic Info */}
      {activeTab === "basics" && (
        <div className="card p-6 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="col-span-2">
              <label htmlFor={`${fieldId}-name`} className="block text-xs font-semibold text-slate-700 mb-1.5">Name</label>
              <input id={`${fieldId}-name`} className="input-base" value={form.name} onChange={(e) => set("name", e.target.value)} />
            </div>
            <div>
              <label htmlFor={`${fieldId}-price`} className="block text-xs font-semibold text-slate-700 mb-1.5">Price</label>
              <input id={`${fieldId}-price`} className="input-base" type="number" step="0.01" value={form.price} onChange={(e) => set("price", e.target.value)} />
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
                <input id={`${fieldId}-duration-days`} className="input-base" type="number" value={form.duration_days} onChange={(e) => set("duration_days", e.target.value)} />
              </div>
            )}
            <div>
              <label htmlFor={`${fieldId}-promotional-price`} className="block text-xs font-semibold text-slate-700 mb-1.5">Promotional Price</label>
              <input id={`${fieldId}-promotional-price`} className="input-base" type="number" step="0.01" value={form.promotional_price} onChange={(e) => set("promotional_price", e.target.value)} placeholder="None" />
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
              <input type="checkbox" id="recommended" checked={form.is_recommended} onChange={(e) => set("is_recommended", e.target.checked)} />
              <label htmlFor="recommended" className="text-xs font-semibold text-slate-700">Highlight as recommended plan</label>
            </div>
            <div className="col-span-4">
              <label htmlFor={`${fieldId}-description`} className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
              <textarea id={`${fieldId}-description`} className="input-base h-20 resize-none" value={form.description} onChange={(e) => set("description", e.target.value)} />
            </div>
            <div className="col-span-4">
              <label htmlFor={`${fieldId}-terms-conditions`} className="block text-xs font-semibold text-slate-700 mb-1.5">Terms & Conditions</label>
              <textarea id={`${fieldId}-terms-conditions`} className="input-base h-20 resize-none" value={form.terms_and_conditions} onChange={(e) => set("terms_and_conditions", e.target.value)} />
            </div>
          </div>
          <SaveCancelBar dirty={basicsDirty} saving={savingBasics} onSave={saveBasics} onCancel={() => setForm(basicsFromPlan(plan))} />
        </div>
      )}

      {/* Benefits */}
      {activeTab === "benefits" && (
        <div className="card p-6 space-y-3">
          <p className="text-xs text-slate-400">Choose which benefits this plan grants. Manage the catalog itself on the Benefits page.</p>
          {benefits.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-xl py-8 text-center">
              <p className="text-sm text-slate-400">No benefits in the catalog yet.</p>
              <Link href="/membership/benefits" className="text-xs text-navy-600 hover:underline mt-1 inline-block">Add some on the Benefits page →</Link>
            </div>
          ) : (
            <>
              {benefits.length > 6 && (
                <div className="relative">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" />
                  <input className="input-base !pl-8 !py-1.5 !text-sm" placeholder="Search benefits…" value={benefitSearch} onChange={(e) => setBenefitSearch(e.target.value)} />
                </div>
              )}
              <div className="max-h-72 overflow-y-auto space-y-1 border border-slate-100 rounded-lg p-3">
                {filteredBenefits.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-3">No benefits match "{benefitSearch}"</p>
                ) : filteredBenefits.map((b: any) => (
                  <label key={b.id} className="flex items-center gap-2 text-sm text-slate-700 py-1 cursor-pointer hover:text-navy-900">
                    <input type="checkbox" checked={selectedBenefitIds.includes(b.id)} onChange={() => toggleBenefit(b.id)} />
                    {b.title}
                    {!b.is_active && <span className="text-[10px] text-slate-400 italic">(inactive)</span>}
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-slate-400">{selectedBenefitIds.length} of {benefits.length} selected</p>
            </>
          )}
          <SaveCancelBar
            dirty={benefitsDirty} saving={savingBenefits} onSave={saveBenefits}
            onCancel={() => setSelectedBenefitIds(plan.benefits?.map((b: any) => b.benefit_id) ?? [])}
          />
        </div>
      )}

      {/* Free Access — courses and certifications granted at no charge */}
      {activeTab === "free_courses" && (
        <div className="space-y-4">
          <div className="card p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-400">Members on this plan enroll in these courses at no charge.</p>
              {filteredCourses.length > 0 && (
                <button onClick={toggleSelectAllCourses} className="text-[11px] font-semibold text-navy-600 hover:underline flex-shrink-0">
                  {allFilteredCoursesSelected ? "Deselect All" : "Select All"}
                </button>
              )}
            </div>
            {courses.length > 6 && (
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" />
                <input className="input-base !pl-8 !py-1.5 !text-sm" placeholder="Search courses…" value={courseSearch} onChange={(e) => setCourseSearch(e.target.value)} />
              </div>
            )}
            <div className="max-h-72 overflow-y-auto space-y-1 border border-slate-100 rounded-lg p-3">
              {courses.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-3">No courses found.</p>
              ) : filteredCourses.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-3">No courses match "{courseSearch}"</p>
              ) : filteredCourses.map((c: any) => (
                <label key={c.id} className="flex items-center gap-2 text-sm text-slate-700 py-1 cursor-pointer hover:text-navy-900">
                  <input type="checkbox" checked={selectedCourseIds.includes(c.id)} onChange={() => toggleCourse(c.id)} />
                  {c.title}
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">{selectedCourseIds.length} course(s) free on this plan</p>
          </div>

          <div className="card p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-400 flex items-center gap-1.5"><Award size={13} className="text-slate-300" /> Members on this plan earn these certifications at no charge — they still must meet the certification's academic and assessment requirements.</p>
              {filteredCerts.length > 0 && (
                <button onClick={toggleSelectAllCerts} className="text-[11px] font-semibold text-navy-600 hover:underline flex-shrink-0">
                  {allFilteredCertsSelected ? "Deselect All" : "Select All"}
                </button>
              )}
            </div>
            {certifications.length > 6 && (
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" />
                <input className="input-base !pl-8 !py-1.5 !text-sm" placeholder="Search certifications…" value={certSearch} onChange={(e) => setCertSearch(e.target.value)} />
              </div>
            )}
            <div className="max-h-72 overflow-y-auto space-y-1 border border-slate-100 rounded-lg p-3">
              {certifications.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-3">No certifications found.</p>
              ) : filteredCerts.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-3">No certifications match "{certSearch}"</p>
              ) : filteredCerts.map((c: any) => (
                <label key={c.id} className="flex items-center gap-2 text-sm text-slate-700 py-1 cursor-pointer hover:text-navy-900">
                  <input type="checkbox" checked={selectedCertIds.includes(c.id)} onChange={() => toggleCert(c.id)} />
                  {c.acronym} — {c.title}
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">{selectedCertIds.length} certification(s) free on this plan</p>
          </div>

          <SaveCancelBar
            dirty={freeAccessDirty} saving={savingFreeAccess} onSave={saveFreeAccess}
            onCancel={() => {
              setSelectedCourseIds(plan.free_courses?.filter((fc: any) => fc.course_id).map((fc: any) => fc.course_id) ?? []);
              setSelectedCertIds(plan.free_certifications?.map((fc: any) => fc.certification_id) ?? []);
            }}
          />
        </div>
      )}

      {/* Discount Rules */}
      {activeTab === "discounts" && (
        <div className="card p-6 space-y-3">
          <p className="text-xs text-slate-400">Course and certification discounts this plan grants at checkout. The best single discount always wins over promo codes — they never stack.</p>
          <div className="space-y-2">
            {discountRules.length === 0 && (
              <p className="text-sm text-slate-400 py-3 text-center border border-dashed border-slate-200 rounded-xl">No discount rules yet.</p>
            )}
            {discountRules.map((rule, i) => {
              const isCertScope = rule.scope === "all_certifications" || rule.scope === "specific_certification";
              return (
              <div key={i} className="bg-slate-50/60 rounded-lg p-2.5 space-y-2">
                <div className="grid grid-cols-12 gap-2 items-center">
                  <select className="input-base !py-1.5 !text-xs col-span-3" value={rule.scope} onChange={(e) => updateRule(i, { scope: e.target.value })}>
                    <option value="all_courses">All Courses</option>
                    <option value="all_certifications">All Certifications</option>
                    <option value="specific_course">Specific Course</option>
                    <option value="specific_certification">Specific Certification</option>
                    <option value="category">Category</option>
                  </select>

                  <div className="col-span-4">
                    {rule.scope === "specific_course" && (
                      <select className="input-base !py-1.5 !text-xs" value={rule.course_id} onChange={(e) => updateRule(i, { course_id: e.target.value })}>
                        <option value="">Select course…</option>
                        {courses.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
                      </select>
                    )}
                    {rule.scope === "specific_certification" && (
                      <select className="input-base !py-1.5 !text-xs" value={rule.certification_id} onChange={(e) => updateRule(i, { certification_id: e.target.value })}>
                        <option value="">Select certification…</option>
                        {certifications.map((c: any) => <option key={c.id} value={c.id}>{c.acronym} — {c.title}</option>)}
                      </select>
                    )}
                    {rule.scope === "category" && (
                      <input className="input-base !py-1.5 !text-xs" placeholder="e.g. machine-learning" value={rule.category} onChange={(e) => updateRule(i, { category: e.target.value })} />
                    )}
                    {(rule.scope === "all_courses" || rule.scope === "all_certifications") && (
                      <p className="text-[11px] text-slate-400 italic px-1">Applies to every {rule.scope === "all_courses" ? "course" : "certification"}</p>
                    )}
                  </div>

                  <select className="input-base !py-1.5 !text-xs col-span-2" value={rule.discount_type} onChange={(e) => updateRule(i, { discount_type: e.target.value })}>
                    <option value="percentage">% Off</option>
                    <option value="fixed">$ Off</option>
                  </select>
                  <input className="input-base !py-1.5 !text-xs col-span-2" type="number" step="0.01" min="0" value={rule.discount_value} onChange={(e) => updateRule(i, { discount_value: e.target.value })} />
                  <button onClick={() => setDiscountRules((p) => p.filter((_, j) => j !== i))} className="col-span-1 text-red-400 hover:text-red-600 flex justify-center" title="Remove rule">
                    <Trash2 size={13} />
                  </button>
                </div>
                {isCertScope && (
                  <div className="flex items-center gap-2 pl-1">
                    <span className="text-[11px] font-semibold text-slate-500">Applies to:</span>
                    <select className="input-base !py-1 !px-2 !text-xs !w-auto" value={rule.applies_to ?? "both"} onChange={(e) => updateRule(i, { applies_to: e.target.value })}>
                      <option value="both">Purchase &amp; Renewal</option>
                      <option value="purchase">Purchase only</option>
                      <option value="renewal">Renewal only</option>
                    </select>
                  </div>
                )}
              </div>
              );
            })}
          </div>
          <button onClick={() => setDiscountRules((p) => [...p, { scope: "all_courses", course_id: "", certification_id: "", category: "", discount_type: "percentage", discount_value: "10", applies_to: "both" }])} className="btn-outline !py-1.5 !px-3 !text-xs">
            <Plus size={12} /> Add Rule
          </button>
          <SaveCancelBar dirty={discountsDirty} saving={savingDiscounts} onSave={saveDiscountRules} onCancel={() => setDiscountRules(discountRulesFromPlan(plan))} />
        </div>
      )}
    </div>
  );
}
