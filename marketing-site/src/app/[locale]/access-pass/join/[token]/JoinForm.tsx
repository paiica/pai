"use client";

import { useEffect, useState } from "react";
import Link from "@/components/LocaleLink";
import { Eye, EyeOff, Loader2, ArrowRight, CheckCircle2, XCircle } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
const LMS = process.env.NEXT_PUBLIC_LMS_URL || "https://learn.paii.ca";

type JoinInfo = { institution_name: string; is_expired: boolean; seats_available: number };

export default function JoinForm({ token }: { token: string }) {
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetch(`${API}/access-pass/join/${token}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.message || "This link is invalid or has been deactivated.");
        setInfo(json?.data ?? json);
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`${API}/access-pass/join/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, first_name: firstName, last_name: lastName }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Failed to create account");
      setDone(true);
    } catch (err: any) {
      setSubmitError(err.message ?? "Failed to create account");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="py-8 text-center text-ink-900/50 text-sm">Loading…</div>;
  }

  if (loadError || !info) {
    return (
      <div className="text-center py-4">
        <XCircle size={36} className="text-red-400 mx-auto mb-3" />
        <h1 className="font-display text-lg font-bold text-ink-900 mb-1">Invalid link</h1>
        <p className="text-sm text-ink-900/60">{loadError ?? "This link is invalid or has been deactivated. Ask your institution for a new one."}</p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="text-center py-4">
        <CheckCircle2 size={36} className="text-teal-500 mx-auto mb-3" />
        <h1 className="font-display text-lg font-bold text-ink-900 mb-1">Check your email</h1>
        <p className="text-sm text-ink-900/60 mb-6">
          We sent a verification link to <span className="font-semibold">{email}</span>. Verify your address, then sign in to start learning.
        </p>
        <a href={`${LMS}/login`} className="btn-primary w-full justify-center">
          Go to Sign In <ArrowRight size={16} className="rtl:-scale-x-100" />
        </a>
      </div>
    );
  }

  if (info.is_expired) {
    return (
      <div className="text-center py-4">
        <XCircle size={36} className="text-amber-500 mx-auto mb-3" />
        <h1 className="font-display text-lg font-bold text-ink-900 mb-1">{info.institution_name}&apos;s Access Pass has expired</h1>
        <p className="text-sm text-ink-900/60">Contact your institution to renew before new students can join.</p>
      </div>
    );
  }

  if (info.seats_available <= 0) {
    return (
      <div className="text-center py-4">
        <XCircle size={36} className="text-amber-500 mx-auto mb-3" />
        <h1 className="font-display text-lg font-bold text-ink-900 mb-1">No seats available</h1>
        <p className="text-sm text-ink-900/60">{info.institution_name} has no open Access Pass seats right now. Contact your institution.</p>
      </div>
    );
  }

  return (
    <>
      <div className="mb-6">
        <h1 className="font-display text-2xl font-black text-ink-900 tracking-tight mb-1">Join {info.institution_name}</h1>
        <p className="text-sm text-ink-900/60">Create your account to redeem your Access Pass seat — free access to PAII courses and certifications.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-ink-700 mb-1">First name</span>
            <input className="input-base" value={firstName} onChange={(e) => setFirstName(e.target.value)} required maxLength={50} />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-ink-700 mb-1">Last name</span>
            <input className="input-base" value={lastName} onChange={(e) => setLastName(e.target.value)} required maxLength={50} />
          </label>
        </div>

        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">Email address</span>
          <input className="input-base" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>

        <label className="block">
          <span className="block text-xs font-semibold text-ink-700 mb-1">Password</span>
          <div className="relative">
            <input
              className="input-base pr-12"
              type={showPw ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sand-500 hover:text-ink-600 transition-colors p-1"
            >
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <p className="text-[11px] text-ink-900/40 mt-1">At least 8 characters.</p>
        </label>

        {submitError && <p className="text-xs text-red-600">{submitError}</p>}
        <button type="submit" disabled={submitting} className="btn-primary w-full justify-center disabled:opacity-60">
          {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
          Create Account
        </button>
      </form>

      <p className="text-center text-xs text-ink-900/50 mt-6">
        Already have a PAII account? <Link href={`${LMS}/login`} className="font-semibold text-teal-600">Sign in</Link> and ask your institution to add you.
      </p>
    </>
  );
}
