"use client";

import { useEffect, useState } from "react";
import { sendGAEvent } from "@next/third-parties/google";
import { CheckCircle2, Loader2, Upload, FileText, X } from "lucide-react";
import Link from "@/components/LocaleLink";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type SeatPriceTier = { id: string; min_seats: number; max_seats: number | null; price_per_seat: string };

const INSTITUTION_TYPES = ["University", "College", "Community College", "Other"];
const PARTNERSHIP_CATEGORIES = ["Academic Institutional Partner", "Academic Program Partner", "Academic Learning Partner"];
const AREAS_OF_INTEREST = [
  "AI Curriculum Integration", "Professional AI Certifications", "Faculty Development",
  "Research & Innovation Collaboration", "Executive Education", "Access Pass (free courses for students)",
];
const TIMELINES = ["Immediate", "This academic year", "Next academic year", "Still exploring options"];

type FormState = {
  institution_name: string; institution_type: string;
  website: string; domain: string; student_count: string; programs_offered: string;
  address_line1: string; city: string; state_province: string; postal_code: string; country: string;
  contact_name: string; contact_title: string; contact_email: string; contact_phone: string; contact_department: string;
  partnership_category: string; existing_ai_programs: string; collaboration_description: string; expected_timeline: string;
  message: string;
};

const EMPTY: FormState = {
  institution_name: "", institution_type: "",
  website: "", domain: "", student_count: "", programs_offered: "",
  address_line1: "", city: "", state_province: "", postal_code: "", country: "",
  contact_name: "", contact_title: "", contact_email: "", contact_phone: "", contact_department: "",
  partnership_category: "", existing_ai_programs: "", collaboration_description: "", expected_timeline: "",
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
  const [areasOfInterest, setAreasOfInterest] = useState<string[]>([]);
  const [seatTiers, setSeatTiers] = useState<SeatPriceTier[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [documentUrl, setDocumentUrl] = useState<string | null>(null);

  const [consentPrivacy, setConsentPrivacy] = useState(false);
  const [consentAccurate, setConsentAccurate] = useState(false);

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

  function toggleArea(area: string) {
    setAreasOfInterest((prev) => prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area]);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { setError("File is too large (max 15MB)."); return; }
    setFile(f);
    setUploading(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", f);
      const res = await fetch(`${API}/institutions/apply/upload-document`, { method: "POST", body });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Upload failed");
      setDocumentUrl(json.url);
    } catch (err: any) {
      setError(err.message ?? "Failed to upload document");
      setFile(null);
    } finally {
      setUploading(false);
    }
  }

  function removeFile() {
    setFile(null);
    setDocumentUrl(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.institution_name.trim() || !form.contact_name.trim() || !form.contact_email.trim()) {
      setError("Please fill in your institution name and contact details.");
      return;
    }
    if (!consentPrivacy || !consentAccurate) {
      setError("Please confirm both checkboxes below before submitting.");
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
          // No dedicated department column on InstitutionApplication — folded
          // into the title field rather than adding a schema column for one
          // more freetext detail an admin just needs to read, not query on.
          contact_title: [form.contact_title.trim(), form.contact_department.trim()].filter(Boolean).join(" — ") || undefined,
          contact_email: form.contact_email.trim(),
          contact_phone: form.contact_phone.trim() || undefined,
          partnership_category: form.partnership_category || undefined,
          existing_ai_programs: form.existing_ai_programs.trim() || undefined,
          areas_of_interest: areasOfInterest.length ? areasOfInterest : undefined,
          collaboration_description: form.collaboration_description.trim() || undefined,
          expected_timeline: form.expected_timeline || undefined,
          document_url: documentUrl || undefined,
          message: form.message.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Failed to submit application");
      sendGAEvent("event", "generate_lead", { lead_type: "institution_application" });
      setReferenceNumber(json.data?.reference_number ?? json.reference_number ?? null);
    } catch (err: any) {
      setError(err.message ?? "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (referenceNumber !== null) {
    return (
      <div className="rounded-2xl border border-teal-200 bg-teal-50 p-8 text-center">
        <CheckCircle2 size={32} className="text-teal-600 mx-auto mb-3" />
        <p className="font-display font-bold text-ink-900 text-lg">Application received</p>
        <p className="text-sm text-ink-500 mt-1.5">Our team will review it personally and follow up at the email you provided.</p>
        <div className="inline-block mt-5 px-5 py-2.5 rounded-xl bg-white border border-teal-200">
          <p className="text-[10px] font-bold uppercase tracking-wide text-teal-700">Reference Number</p>
          <p className="text-base font-display font-black text-ink-900">{referenceNumber}</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-sand-300 bg-white p-6 sm:p-8 space-y-8">
      {/* Institution */}
      <div className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-wide text-sand-600">Institution Details</p>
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
        <p className="text-xs font-bold uppercase tracking-wide text-sand-600">Institution Address<span className="text-ink-900/40 font-normal normal-case tracking-normal"> (optional)</span></p>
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
        <p className="text-xs font-bold uppercase tracking-wide text-sand-600">Your Information</p>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Your name" value={form.contact_name} onChange={(e) => set("contact_name", e.target.value)} required />
          <Field label="Your title / role" optional placeholder="e.g. Dean of Continuing Education" value={form.contact_title} onChange={(e) => set("contact_title", e.target.value)} />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Your email" type="email" value={form.contact_email} onChange={(e) => set("contact_email", e.target.value)} required />
          <Field label="Phone" optional type="tel" value={form.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} />
        </div>
        <Field label="Department or faculty" optional value={form.contact_department} onChange={(e) => set("contact_department", e.target.value)} />
      </div>

      {/* Partnership interest */}
      <div className="space-y-4 pt-6 border-t border-sand-200">
        <p className="text-xs font-bold uppercase tracking-wide text-sand-600">Partnership Interest</p>
        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">Partnership category<span className="text-ink-900/40 font-normal"> (optional)</span></span>
          <select className="input-base" value={form.partnership_category} onChange={(e) => set("partnership_category", e.target.value)}>
            <option value="">Select a category</option>
            {PARTNERSHIP_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div>
          <span className="block text-xs font-semibold text-ink-700 mb-2">Areas of interest<span className="text-ink-900/40 font-normal"> (optional)</span></span>
          <div className="grid sm:grid-cols-2 gap-2">
            {AREAS_OF_INTEREST.map((area) => (
              <label key={area} className="flex items-center gap-2 text-sm text-ink-900/80 cursor-pointer">
                <input type="checkbox" checked={areasOfInterest.includes(area)} onChange={() => toggleArea(area)} className="rounded" />
                {area}
              </label>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">Existing AI-related academic programs<span className="text-ink-900/40 font-normal"> (optional)</span></span>
          <textarea
            className="input-base min-h-[72px] resize-none"
            value={form.existing_ai_programs}
            onChange={(e) => set("existing_ai_programs", e.target.value)}
            placeholder="e.g. We currently offer an introductory AI elective in our CS program"
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">Describe the collaboration you have in mind<span className="text-ink-900/40 font-normal"> (optional)</span></span>
          <textarea
            className="input-base min-h-[96px] resize-none"
            value={form.collaboration_description}
            onChange={(e) => set("collaboration_description", e.target.value)}
            placeholder="What are you hoping to build together?"
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">Expected timeline<span className="text-ink-900/40 font-normal"> (optional)</span></span>
          <select className="input-base" value={form.expected_timeline} onChange={(e) => set("expected_timeline", e.target.value)}>
            <option value="">Select a timeline</option>
            {TIMELINES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      </div>

      {/* Supporting document */}
      <div className="space-y-3 pt-6 border-t border-sand-200">
        <p className="text-xs font-bold uppercase tracking-wide text-sand-600">Supporting Documentation<span className="text-ink-900/40 font-normal normal-case tracking-normal"> (optional)</span></p>
        {file ? (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-sand-300 bg-sand-50">
            <span className="flex items-center gap-2 text-sm text-ink-900 truncate">
              <FileText size={15} className="text-teal-600 flex-shrink-0" /> {file.name}
              {uploading && <Loader2 size={13} className="animate-spin text-ink-900/40" />}
            </span>
            <button type="button" onClick={removeFile} className="text-ink-900/40 hover:text-ink-900 flex-shrink-0"><X size={15} /></button>
          </div>
        ) : (
          <label className="flex items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed border-sand-300 text-sm text-ink-900/60 cursor-pointer hover:border-teal-400 hover:text-teal-700 transition-colors">
            <Upload size={16} /> Upload an institutional profile or supporting document (PDF, Word, PowerPoint, max 15MB)
            <input type="file" className="hidden" accept=".pdf,.doc,.docx,.ppt,.pptx,image/jpeg,image/png" onChange={handleFileChange} />
          </label>
        )}
      </div>

      {/* Access Pass pricing preview */}
      {seatTiers.length > 0 && (
        <div className="space-y-4 pt-6 border-t border-sand-200">
          <p className="text-xs font-bold uppercase tracking-wide text-sand-600">Access Pass Pricing</p>
          <p className="text-xs text-ink-900/50">Buy a block of seats so your students get PAII's existing courses for free — you pay, they don't.</p>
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

      {/* Consent */}
      <div className="space-y-3 pt-6 border-t border-sand-200">
        <label className="flex items-start gap-2.5 text-sm text-ink-900/80 cursor-pointer">
          <input type="checkbox" checked={consentPrivacy} onChange={(e) => setConsentPrivacy(e.target.checked)} className="rounded mt-0.5" required />
          I have read and agree to PAII's <Link href="/privacy" target="_blank" className="font-semibold text-ink-900 underline">Privacy Policy</Link>.
        </label>
        <label className="flex items-start gap-2.5 text-sm text-ink-900/80 cursor-pointer">
          <input type="checkbox" checked={consentAccurate} onChange={(e) => setConsentAccurate(e.target.checked)} className="rounded mt-0.5" required />
          I confirm the information submitted in this application is accurate.
        </label>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      <button type="submit" disabled={submitting || uploading} className="btn-primary w-full justify-center !py-3 disabled:opacity-60">
        {submitting ? <Loader2 size={14} className="animate-spin" /> : null}
        Submit Application
      </button>
    </form>
  );
}
