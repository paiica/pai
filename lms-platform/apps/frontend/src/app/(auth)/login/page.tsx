"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Eye, EyeOff, Loader2, MailCheck } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";
import { safeRedirect, withRedirect } from "@/lib/redirect";
import { hasGuestCartItems } from "@/store/guest-cart.store";

function LoginContent() {
  const t = useTranslations("Login");
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = safeRedirect(searchParams.get("redirect"));
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);
  const [showPw, setShowPw] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendStatus, setResendStatus] = useState<"idle" | "sending" | "sent">("idle");

  const [showSso, setShowSso] = useState(false);
  const [ssoCode, setSsoCode] = useState("");
  const [ssoError, setSsoError] = useState("");
  const [ssoLoading, setSsoLoading] = useState(false);

  const isVerificationError = needsVerification;

  async function handleSsoContinue(e: React.FormEvent) {
    e.preventDefault();
    setSsoError("");
    setSsoLoading(true);
    try {
      const res = await api.get<any>(`/sso/lookup?code=${encodeURIComponent(ssoCode.trim())}`);
      const info: { available: boolean; institution_id?: string } = res?.data ?? res;
      if (!info.available || !info.institution_id) {
        setSsoError(t("ssoNotAvailable"));
        setSsoLoading(false);
        return;
      }
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
      window.location.href = `${apiUrl}/sso/${info.institution_id}/start`;
    } catch {
      setSsoError(t("genericError"));
      setSsoLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNeedsVerification(false);
    try {
      await login(email, password);
      // With no explicit destination, someone who filled a guest cart
      // before signing in (e.g. via the e-mail verification link) lands
      // back on their cart rather than the dashboard.
      router.push(redirectParam ?? (hasGuestCartItems() ? "/cart" : "/dashboard"));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.message.toLowerCase().includes("verify your email")) {
          setNeedsVerification(true);
        }
        setError(err.message);
      } else {
        setError(t("genericError"));
      }
    }
  }

  async function handleResend() {
    setResendStatus("sending");
    try {
      await api.post("/auth/resend-verification", { email });
      setResendStatus("sent");
    } catch {
      setResendStatus("idle");
    }
  }

  return (
    <div className="bg-white p-8" style={{ borderRadius: "20px", border: "1px solid #ddd8d0", boxShadow: "0 1px 3px 0 rgb(0 0 0 / 0.06), 0 1px 2px -1px rgb(0 0 0 / 0.05)" }}>
      <h1 className="text-2xl font-display font-black mb-1" style={{ color: "#171527" }}>{t("heading")}</h1>
      <p className="text-sm mb-6" style={{ color: "#948e84" }}>{t("subheading")}</p>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">{t("emailLabel")}</label>
          <input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("emailPlaceholder")}
            required
            className="input-base"
            autoComplete="email"
          />
        </div>
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="login-password" className="text-xs font-semibold text-slate-700">{t("passwordLabel")}</label>
            <Link href="/forgot-password" className="text-xs text-navy-600 hover:text-navy-800 font-medium">
              {t("forgotPassword")}
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password"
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

        {isVerificationError && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            {resendStatus === "sent" ? (
              <div className="flex items-center gap-2 text-emerald-700 text-sm">
                <MailCheck size={16} />
                <span>{t("verificationEmailSent")}</span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-amber-700">{t("noEmailPrompt")}</p>
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendStatus === "sending"}
                  className="text-xs font-semibold text-amber-800 underline underline-offset-2 disabled:opacity-60"
                >
                  {resendStatus === "sending" ? t("resendSending") : t("resendVerification")}
                </button>
              </div>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={isLoading}
          className="w-full btn-primary !py-3 !text-base justify-center disabled:opacity-60"
        >
          {isLoading ? <Loader2 size={18} className="animate-spin" /> : t("submit")}
        </button>
      </form>

      <div className="mt-5 pt-5 border-t border-slate-100">
        {!showSso ? (
          <button
            type="button"
            onClick={() => setShowSso(true)}
            className="w-full text-center text-sm font-semibold text-navy-700 hover:text-navy-900"
          >
            {t("ssoToggle")}
          </button>
        ) : (
          <form onSubmit={handleSsoContinue} className="space-y-3">
            <label htmlFor="sso-code" className="block text-xs font-semibold text-slate-700">
              {t("ssoCodeLabel")}
            </label>
            <input
              id="sso-code"
              type="text"
              value={ssoCode}
              onChange={(e) => setSsoCode(e.target.value)}
              placeholder={t("ssoCodePlaceholder")}
              required
              className="input-base uppercase"
              autoCapitalize="characters"
            />
            {ssoError && (
              <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
                {ssoError}
              </div>
            )}
            <button
              type="submit"
              disabled={ssoLoading}
              className="w-full btn-outline !py-2.5 justify-center disabled:opacity-60"
            >
              {ssoLoading ? <Loader2 size={16} className="animate-spin" /> : t("ssoContinue")}
            </button>
          </form>
        )}
      </div>

      <div className="mt-5 pt-5 border-t border-slate-100 text-center text-sm text-slate-500">
        {t("noAccount")}{" "}
        <Link href={withRedirect("/register", redirectParam)} className="text-navy-700 font-semibold hover:text-navy-900">
          {t("createAccount")}
        </Link>
      </div>

      <div className="mt-3 text-center">
        <Link
          href={process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca"}
          className="text-xs text-slate-400 hover:text-slate-600"
        >
          {t("backToMainWebsite")}
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginContent />
    </Suspense>
  );
}
