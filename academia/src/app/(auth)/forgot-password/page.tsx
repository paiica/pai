"use client";

import { useState, useId } from "react";
import Link from "next/link";
import { Loader2, CheckCircle2, ArrowLeft } from "lucide-react";
import toast from "react-hot-toast";
import { api } from "@/lib/api";

const inputCls =
  "w-full h-12 px-4 rounded-lg border border-sand-300 bg-white text-ink-900 placeholder:text-sand-500 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 transition-all text-sm";

export default function ForgotPasswordPage() {
  const fieldId = useId();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/auth/forgot-password", { email });
      setDone(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Something went wrong. Try again.";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <>
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: "#f0fdfa", border: "1px solid #ccfbf1" }}>
          <CheckCircle2 size={28} style={{ color: "#14b8a6" }} />
        </div>
        <h2 className="text-xl font-extrabold text-ink-900 text-center mb-2">Check your inbox</h2>
        <p className="text-sm text-sand-500 text-center mb-6 leading-relaxed">
          If <strong>{email}</strong> has an institution account, we've sent a link to reset the password.
        </p>
        <Link href="/login" className="text-sm font-semibold text-ink-700 hover:text-ink-900 flex items-center justify-center gap-1.5">
          <ArrowLeft size={14} /> Back to sign in
        </Link>
      </>
    );
  }

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-extrabold text-ink-900 tracking-tight mb-1">Reset your password</h1>
        <p className="text-sm text-sand-500">Enter your email and we'll send you a reset link.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-1.5">
          <label htmlFor={`${fieldId}-email-address`} className="block text-xs font-semibold text-ink-700 uppercase tracking-wide">Email Address</label>
          <input
            id={`${fieldId}-email-address`}
            className={inputCls}
            type="email"
            placeholder="admin@youruniversity.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full h-12 rounded-lg font-semibold text-sm text-white flex items-center justify-center gap-2 transition-all shadow-teal disabled:opacity-60 bg-teal-500 hover:bg-teal-400 disabled:bg-ink-400"
        >
          {loading ? <><Loader2 size={16} className="animate-spin" /> Sending…</> : "Send Reset Link"}
        </button>
      </form>

      <p className="text-center text-xs text-sand-500 mt-8">
        <Link href="/login" className="font-semibold text-ink-700 hover:text-ink-900">Back to sign in</Link>
      </p>
    </>
  );
}
