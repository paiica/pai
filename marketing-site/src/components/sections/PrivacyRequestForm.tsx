"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

const REQUEST_TYPES = [
  { value: "access", label: "Access — see what data we hold about me" },
  { value: "correction", label: "Correction — fix inaccurate data" },
  { value: "deletion", label: "Deletion — erase my personal data" },
  { value: "portability", label: "Portability — export my data" },
  { value: "opt_out_marketing", label: "Opt out of marketing email" },
];

export default function PrivacyRequestForm() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [requestType, setRequestType] = useState(REQUEST_TYPES[0].value);
  const [details, setDetails] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/data-subject-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requester_email: email, requester_name: name, request_type: requestType, details }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.message || "Something went wrong — please try again or email privacy@paii.ca directly.");
      }
      setDone(true);
    } catch (err: any) {
      setError(err.message || "Something went wrong — please try again or email privacy@paii.ca directly.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="max-w-md flex items-start gap-3 bg-teal-50 border border-teal-100 rounded-2xl p-5">
        <CheckCircle2 size={22} className="text-teal-600 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-ink-900">
          Your request has been submitted. We&apos;ll follow up at <strong>{email}</strong> — please check your
          inbox (and spam folder) for our response.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-md space-y-4">
      <div>
        <label className="block text-xs font-semibold text-ink-700 uppercase tracking-wide mb-1.5">Your Email</label>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          className="w-full h-12 px-4 rounded-lg border border-sand-300 text-ink-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 text-sm" />
      </div>
      <div>
        <label className="block text-xs font-semibold text-ink-700 uppercase tracking-wide mb-1.5">Your Name (optional)</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)}
          className="w-full h-12 px-4 rounded-lg border border-sand-300 text-ink-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 text-sm" />
      </div>
      <div>
        <label className="block text-xs font-semibold text-ink-700 uppercase tracking-wide mb-1.5">Request Type</label>
        <select value={requestType} onChange={(e) => setRequestType(e.target.value)}
          className="w-full h-12 px-4 rounded-lg border border-sand-300 text-ink-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 text-sm bg-white">
          {REQUEST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div>
        <label className="block text-xs font-semibold text-ink-700 uppercase tracking-wide mb-1.5">Details (optional)</label>
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={4}
          className="w-full px-4 py-3 rounded-lg border border-sand-300 text-ink-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 text-sm resize-none"
          placeholder="Anything that helps us process your request faster" />
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-4 py-2.5">{error}</p>}
      <button type="submit" disabled={loading}
        className="w-full h-12 rounded-lg font-semibold text-sm text-white flex items-center justify-center gap-2 bg-teal-500 hover:bg-teal-400 disabled:opacity-60 transition-all">
        {loading ? <><Loader2 size={16} className="animate-spin" /> Submitting…</> : "Submit Request"}
      </button>
    </form>
  );
}
