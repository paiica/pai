"use client";

import { useEffect, useState } from "react";
import { sendGAEvent } from "@next/third-parties/google";
import { CheckCircle2, Loader2 } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type SeatPriceTier = { id: string; min_seats: number; max_seats: number | null; price_per_seat: string };

const INSTITUTION_TYPES = ["University", "College", "Community College", "Other"];

type FormState = {
  institution_name: string; institution_type: string;
  website: string; domain: string; student_count: string; programs_offered: string;
  address_line1: string; city: string; state_province: string; postal_code: string; country: string;
  contact_name: string; contact_title: string; contact_email: string; contact_phone: string;
  message: string;
};

const EMPTY: FormState = {
  institution_name: "", institution_type: "",
  website: "", domain: "", student_count: "", programs_offered: "",
  address_line1: "", city: "", state_province: "", postal_code: "", country: "",
  contact_name: "", contact_title: "", contact_email: "", contact_phone: "",
  message: "",
};

function Field({
  label, optional, ...props
}: { label: string; optional?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-ink-700 mb-1">
        {label}{optional && <span className="text-ink-900/40 font-normal"> (optional)</span>}
      </span>
      <input className="input-base" {...props} />
    </label>
  );
}

export default function ApplyForm() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [seatTiers, setSeatTiers] = useState<SeatPriceTier[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API}/institutions/apply/seat-price-tiers`, { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => setSeatTiers(Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : []))
      .catch(() => setSeatTiers([]));
  }, []);

  const studentCountNum = Number(form.student_count) || 0;
  const matchedTier = seatTiers.find((t) => studentCountNum >= t.min_seats && (t.max_seats == null || studentCountNum <= t.max_seats));

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.institution_name.trim() || !form.contact_name.trim() || !form.contact_email.trim()) {
      setError("Please fill in your institution name and contact details.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${API}/institutions/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institution_name: form.institution_name.trim(),
          institution_type: form.institution_type || undefined,
          website: form.website.trim() || undefined,
          domain: form.domain.trim() || undefined,
          student_count: form.student_count ? Number(form.student_count) : undefined,
          programs_offered: form.programs_offered.trim() || undefined,
          address_line1: form.address_line1.trim() || undefined,
          city: form.city.trim() || undefined,
          state_province: form.state_province.trim() || undefined,
          postal_code: form.postal_code.trim() || undefined,
          country: form.country.trim() || undefined,
          contact_name: form.contact_name.trim(),
          contact_title: form.contact_title.trim() || undefined,
          contact_email: form.contact_email.trim(),
          contact_phone: form.contact_phone.trim() || undefined,
          message: form.message.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Failed to submit application");
      sendGAEvent("event", "generate_lead", { lead_type: "institution_application" });
      setDone(true);
    } catch (err: any) {
      setError(err.message ?? "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-2xl border border-teal-200 bg-teal-50 p-8 text-center">
        <CheckCircle2 size={32} className="text-teal-600 mx-auto mb-3" />
        <p className="font-display font-bold text-ink-900 text-lg">Application received</p>
        <p className="text-sm text-ink-500 mt-1.5">Our team will review it and follow up at the email you provided.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-sand-300 bg-white p-6 sm:p-8 space-y-8">
      {/* Institution */}
      <div className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-wide text-sand-500">Institution Details</p>
        <Field label="Institution name" value={form.institution_name} onChange={(e) => set("institution_name", e.target.value)} required />
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-semibold text-ink-700 mb-1">Institution type<span className="text-ink-900/40 font-normal"> (optional)</span></span>
            <select className="input-base" value={form.institution_type} onChange={(e) => set("institution_type", e.target.value)}>
              <option value="">Select type</option>
              {INSTITUTION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <Field label="Website" optional type="url" placeholder="https://youruniversity.edu" value={form.website} onChange={(e) => set("website", e.target.value)} />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Student email domain" optional placeholder="youruniversity.edu" value={form.domain} onChange={(e) => set("domain", e.target.value)} />
          <Field label="Number of students" optional type="number" min={0} placeholder="e.g. 4000" value={form.student_count} onChange={(e) => set("student_count", e.target.value)} />
        </div>
        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">Programs offered<span className="text-ink-900/40 font-normal"> (optional)</span></span>
          <textarea
            className="input-base min-h-[72px] resize-none"
            value={form.programs_offered}
            onChange={(e) => set("programs_offered", e.target.value)}
            placeholder="e.g. Computer Science, Business Administration, Continuing Education"
          />
        </label>
      </div>

      {/* Address */}
      <div className="space-y-4 pt-6 border-t border-sand-200">
        <p className="text-xs font-bold uppercase tracking-wide text-sand-500">Institution Address<span className="text-ink-900/40 font-normal normal-case tracking-normal"> (optional)</span></p>
        <Field label="Street address" optional value={form.address_line1} onChange={(e) => set("address_line1", e.target.value)} />
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="City" optional value={form.city} onChange={(e) => set("city", e.target.value)} />
          <Field label="State / Province" optional value={form.state_province} onChange={(e) => set("state_province", e.target.value)} />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Postal code" optional value={form.postal_code} onChange={(e) => set("postal_code", e.target.value)} />
          <Field label="Country" optional value={form.country} onChange={(e) => set("country", e.target.value)} />
        </div>
      </div>

      {/* Contact */}
      <div className="space-y-4 pt-6 border-t border-sand-200">
        <p className="text-xs font-bold uppercase tracking-wide text-sand-500">Your Information</p>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Your name" value={form.contact_name} onChange={(e) => set("contact_name", e.target.value)} required />
          <Field label="Your title / role" optional placeholder="e.g. Dean of Continuing Education" value={form.contact_title} onChange={(e) => set("contact_title", e.target.value)} />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Your email" type="email" value={form.contact_email} onChange={(e) => set("contact_email", e.target.value)} required />
          <Field label="Phone" optional type="tel" value={form.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} />
        </div>
      </div>

      {/* Access Pass pricing preview */}
      {seatTiers.length > 0 && (
        <div className="space-y-4 pt-6 border-t border-sand-200">
          <p className="text-xs font-bold uppercase tracking-wide text-sand-500">Access Pass Pricing</p>
          <p className="text-xs text-ink-900/50">Buy a block of seats so your students get PAII's existing courses and certifications for free — you pay, they don't.</p>
          <div className="grid sm:grid-cols-3 gap-4">
            {seatTiers.map((t) => {
              const isMatch = matchedTier?.id === t.id;
              return (
                <div key={t.id} className={`rounded-2xl border-2 p-4 text-center ${isMatch ? "border-teal-500 bg-teal-50/50" : "border-sand-300"}`}>
                  <p className="text-xs text-ink-900/60 mb-1">{t.min_seats}{t.max_seats ? `–${t.max_seats}` : "+"} students</p>
                  <p className="text-xl font-display font-black text-ink-900">${Number(t.price_per_seat).toFixed(0)}<span className="text-xs font-normal text-ink-900/50">/student</span></p>
                </div>
              );
            })}
          </div>
          {studentCountNum > 0 && matchedTier && (
            <p className="text-sm text-ink-900/70 text-center">
              At {studentCountNum.toLocaleString()} students, that's an estimated <span className="font-semibold text-ink-900">${(studentCountNum * Number(matchedTier.price_per_seat)).toLocaleString()}</span> total.
            </p>
          )}
          {studentCountNum === 0 && (
            <p className="text-xs text-ink-900/50 text-center">Enter your student count above for an estimate.</p>
          )}
        </div>
      )}

      {/* Message */}
      <div className="space-y-4 pt-6 border-t border-sand-200">
        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">
            Anything else we should know?<span className="text-ink-900/40 font-normal"> (optional)</span>
          </span>
          <textarea
            className="input-base min-h-[96px] resize-none"
            value={form.message}
            onChange={(e) => set("message", e.target.value)}
            placeholder="Timeline, goals, anything that helps us follow up well"
          />
        </label>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      <button type="submit" disabled={submitting} className="btn-primary w-full justify-center !py-3 disabled:opacity-60">
        {submitting ? <Loader2 size={14} className="animate-spin" /> : null}
        Submit Application
      </button>
    </form>
  );
}
