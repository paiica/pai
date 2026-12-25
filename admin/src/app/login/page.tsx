"use client";

import { useState, useEffect, useId } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";

export default function AdminLoginPage() {
  const fieldId = useId();
  const router = useRouter();
  const { login, verifyMfaLogin, isLoading, accessToken, _hasHydrated } = useAuthStore();
  const [showPw, setShowPw] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  useEffect(() => {
    if (_hasHydrated && accessToken) {
      router.replace("/dashboard");
    }
  }, [_hasHydrated, accessToken, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const result = await login(email, password);
      if (result.mfaRequired) {
        setChallengeToken(result.challengeToken);
        return;
      }
      router.push("/dashboard");
    } catch (err: any) {
      setError(err.message || "Something went wrong. Please try again.");
    }
  }

  async function handleMfaSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await verifyMfaLogin(challengeToken!, mfaCode.trim());
      router.push("/dashboard");
    } catch (err: any) {
      setError(err.message || "Invalid code. Please try again.");
    }
  }

  return (
    <div className="min-h-screen bg-navy-900 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center gap-2 mb-8">
          <img src="/paii.logo.png" alt="Professional Artificial Intelligence Institute" className="h-14 w-auto object-contain" style={{ filter: "brightness(0) invert(1)" }} />
          <div className="text-gold-400 text-xs uppercase tracking-widest font-semibold">Admin Portal</div>
        </div>

        {challengeToken ? (
          <div className="bg-white rounded-2xl shadow-2xl p-8">
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck size={18} className="text-navy-700" />
              <h1 className="text-xl font-display font-black text-navy-900">Two-Factor Verification</h1>
            </div>
            <p className="text-slate-500 text-sm mb-6">Enter the 6-digit code from your authenticator app, or one of your backup codes.</p>

            <form onSubmit={handleMfaSubmit} className="space-y-4">
              <div>
                <label htmlFor={`${fieldId}-verification-code`} className="block text-xs font-semibold text-slate-700 mb-1.5">Verification Code</label>
                <input
                  id={`${fieldId}-verification-code`}
                  type="text"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456"
                  required
                  autoFocus
                  className="input-base text-center text-lg tracking-widest font-mono"
                  autoComplete="one-time-code"
                />
              </div>

              {error && (
                <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full btn-primary !py-3 !text-base justify-center disabled:opacity-60"
              >
                {isLoading ? <Loader2 size={18} className="animate-spin" /> : "Verify"}
              </button>

              <button
                type="button"
                onClick={() => { setChallengeToken(null); setMfaCode(""); setError(""); }}
                className="w-full text-xs text-slate-500 hover:text-navy-700 text-center"
              >
                Back to sign in
              </button>
            </form>
          </div>
        ) : (
          <div className="bg-white rounded-2xl shadow-2xl p-8">
            <h1 className="text-xl font-display font-black text-navy-900 mb-1">Administrator Sign In</h1>
            <p className="text-slate-500 text-sm mb-6">Restricted to admin accounts only.</p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor={`${fieldId}-email-address`} className="block text-xs font-semibold text-slate-700 mb-1.5">Email Address</label>
                <input
                  id={`${fieldId}-email-address`}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@paii.ca"
                  required
                  className="input-base"
                  autoComplete="email"
                />
              </div>
              <div>
                <label htmlFor={`${fieldId}-password`} className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <input
                    id={`${fieldId}-password`}
                    type={showPw ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className="input-base pr-11"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full btn-primary !py-3 !text-base justify-center disabled:opacity-60"
              >
                {isLoading ? <Loader2 size={18} className="animate-spin" /> : "Sign In"}
              </button>
            </form>

            <div className="mt-5 pt-5 border-t border-slate-100 text-center">
              <a href="/forgot-password" className="text-xs text-slate-500 hover:text-navy-700">
                Forgot your password?
              </a>
            </div>
          </div>
        )}

        <p className="text-center text-navy-400 text-xs mt-6">
          Not an admin?{" "}
          <a
            href={process.env.NEXT_PUBLIC_LMS_URL || "https://learn.paii.ca"}
            className="text-gold-400 hover:text-gold-300 font-medium"
          >
            Go to Learning Portal
          </a>
        </p>
      </div>
    </div>
  );
}
