"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { X, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { Dialog, DialogDescription, DialogTitle } from "@paii/ui";

const LMS = process.env.NEXT_PUBLIC_LMS_URL || "https://learn.paii.ca";
const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

export default function LoginModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const t = useTranslations("LoginModal");
  const { login } = useAuth();
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [error,    setError]    = useState("");
  const [loading,  setLoading]  = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const result = await login(email, password);
      if (onSuccess) {
        onSuccess();
        onClose();
      } else {
        // Mint a one-time handoff ticket with the token `login()` just
        // returned directly, rather than going through the auth context's
        // own `ssoLink()` — its `accessToken` state may not have committed
        // yet this same tick, and this avoids ever putting the real token
        // in the URL (see ssoLink's own comment for why that mattered).
        let next = "/dashboard";
        try {
          const ticketRes = await fetch(`${API}/auth/cross-app-ticket`, {
            method: "POST",
            headers: { Authorization: `Bearer ${result.accessToken}` },
          });
          const ticketData = await ticketRes.json();
          if (!ticketRes.ok) throw new Error(ticketData?.message || "Failed to start handoff");
          const { ticket } = ticketData.data ?? ticketData;
          window.location.href = `${LMS}/sso/callback?${new URLSearchParams({ ticket, next }).toString()}`;
        } catch {
          window.location.href = `${LMS}${next}`;
        }
      }
    } catch (err: any) {
      setError(err.message || t("loginFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      overlayClassName="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-ink-900/60 backdrop-blur-sm"
      className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm p-7 outline-none"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={t("close")}
        className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors"
      >
        <X size={18} aria-hidden="true" />
      </button>

      <div className="mb-6">
        <DialogTitle className="font-display font-black text-xl text-ink-900 mb-1">{t("title")}</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">{t("signInToAccount")}</DialogDescription>
      </div>

      {error && (
        <p id="login-error" role="alert" className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1">{t("emailLabel")}</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            data-autofocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "login-error" : undefined}
            className="w-full border border-sand-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-ink-900 transition-colors"
            placeholder="you@example.com"
            required
          />
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2 mb-1">
            <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">{t("passwordLabel")}</label>
            <a
              href={`${LMS}/forgot-password`}
              className="text-xs font-semibold text-ink-900 hover:underline"
            >
              {t("forgotPassword")}
            </a>
          </div>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "login-error" : undefined}
            className="w-full border border-sand-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-ink-900 transition-colors"
            placeholder="••••••••"
            required
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          aria-busy={loading || undefined}
          className="w-full btn-primary !py-3 flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              <span className="sr-only">{t("signIn")}</span>
            </>
          ) : (
            t("signIn")
          )}
        </button>
      </form>

      <p className="text-xs text-center text-slate-500 mt-5">
        {t("noAccount")}{" "}
        <a
          href={`${LMS}/register`}
          className="text-ink-900 font-semibold hover:underline"
        >
          {t("signUpAtPortal")}
        </a>
      </p>
    </Dialog>
  );
}
