"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Mail, X, Check } from "lucide-react";
import { Dialog, DialogDescription, DialogTitle } from "@paii/ui";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
const SEEN_KEY = "pai-lead-popup-seen";

export default function LeadCapturePopup() {
  const t = useTranslations("BlogSubscribePopup");
  const [visible, setVisible]   = useState(false);
  const [email, setEmail]       = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted]   = useState(false);

  useEffect(() => {
    if (localStorage.getItem(SEEN_KEY)) return;
    const timer = setTimeout(() => setVisible(true), 5000);
    return () => clearTimeout(timer);
  }, []);

  function dismiss() {
    localStorage.setItem(SEEN_KEY, "1");
    setVisible(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      await fetch(`${API}/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), source: "blog", page_url: window.location.href }),
      });
      localStorage.setItem(SEEN_KEY, "1");
      setSubmitted(true);
      setTimeout(() => setVisible(false), 1800);
    } catch {
      setSubmitting(false);
    }
  }

  if (!visible) return null;

  return (
    <Dialog
      open
      onClose={dismiss}
      closeOnOverlayClick={false}
      overlayClassName="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink-900/40 p-4"
      className="relative w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6 outline-none"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label={t("close")}
        className="absolute top-3.5 right-3.5 text-slate-400 hover:text-ink-900 transition-colors"
      >
        <X size={18} aria-hidden="true" />
      </button>

      {submitted ? (
        <div className="text-center py-4">
          <div className="w-11 h-11 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center mx-auto mb-3">
            <Check size={20} />
          </div>
          <DialogTitle as="p" className="font-display font-black text-ink-900 text-lg">{t("subscribed")}</DialogTitle>
          <DialogDescription className="text-sm text-slate-500 mt-1">{t("newPostsInInbox")}</DialogDescription>
        </div>
      ) : (
        <>
          <div className="w-11 h-11 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center mb-4">
            <Mail size={20} />
          </div>
          <DialogTitle as="p" className="font-display font-black text-ink-900 text-lg leading-snug">
            {t("enjoyingThisPost")}
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-500 mt-1.5 mb-4">
            {t("subscribeBody")}
          </DialogDescription>
          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
            <input
              type="email"
              autoComplete="email"
              aria-label={t("emailLabel")}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="input-base text-sm"
            />
            <button type="submit" disabled={submitting} className="btn-primary justify-center disabled:opacity-60">
              {submitting ? t("subscribing") : t("subscribe")}
            </button>
          </form>
        </>
      )}
    </Dialog>
  );
}
