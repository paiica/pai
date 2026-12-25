"use client";

import { useState, useId } from "react";
import { QRCodeSVG } from "qrcode.react";
import toast from "react-hot-toast";
import { ShieldCheck, ShieldOff, Loader2, Copy, Check, KeyRound, Lock, Eye, EyeOff } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";

// Wraps a privileged call with the store's standard 401-refresh-and-retry
// flow, the same pattern used on the General settings page.
function useAuthedCall() {
  const { accessToken, refreshTokens } = useAuthStore();
  return async function call<T>(fn: (token: string) => Promise<T>): Promise<T> {
    let token = accessToken!;
    try {
      return await fn(token);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const ok = await refreshTokens();
        if (!ok) throw new Error("Session expired — please sign in again");
        token = useAuthStore.getState().accessToken!;
        return await fn(token);
      }
      throw err;
    }
  };
}

export default function SecuritySettingsPage() {
  const fieldId = useId();
  const { user, fetchMe } = useAuthStore();
  const callWithRefresh = useAuthedCall();

  const [stage, setStage] = useState<"idle" | "setup" | "backup_codes">("idle");
  const [starting, setStarting] = useState(false);
  const [secret, setSecret] = useState("");
  const [qrUri, setQrUri] = useState("");
  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const [disablePassword, setDisablePassword] = useState("");
  const [disabling, setDisabling] = useState(false);
  const [showDisableForm, setShowDisableForm] = useState(false);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  async function startSetup() {
    setStarting(true);
    try {
      const res = await callWithRefresh((token) =>
        api.post<{ data: { secret: string; qr_uri: string } }>("/auth/mfa/setup", {}, token)
      );
      setSecret(res.data.secret);
      setQrUri(res.data.qr_uri);
      setStage("setup");
    } catch (err: any) {
      toast.error(err.message ?? "Failed to start MFA setup");
    } finally {
      setStarting(false);
    }
  }

  async function confirmSetup(e: React.FormEvent) {
    e.preventDefault();
    setConfirming(true);
    try {
      const res = await callWithRefresh((token) =>
        api.post<{ data: { backup_codes: string[] } }>("/auth/mfa/confirm", { code: code.trim() }, token)
      );
      setBackupCodes(res.data.backup_codes);
      setStage("backup_codes");
      setCode("");
      await fetchMe();
    } catch (err: any) {
      toast.error(err.message ?? "Invalid code — please try again");
    } finally {
      setConfirming(false);
    }
  }

  async function disableMfa(e: React.FormEvent) {
    e.preventDefault();
    setDisabling(true);
    try {
      await callWithRefresh((token) =>
        api.post<{ data: { disabled: true } }>("/auth/mfa/disable", { password: disablePassword }, token)
      );
      toast.success("Two-factor authentication disabled");
      setDisablePassword("");
      setShowDisableForm(false);
      await fetchMe();
    } catch (err: any) {
      toast.error(err.message ?? "Incorrect password");
    } finally {
      setDisabling(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPw !== confirmPw) { toast.error("Passwords do not match"); return; }
    if (newPw.length < 8) { toast.error("Password must be at least 8 characters"); return; }
    setSavingPw(true);
    try {
      await callWithRefresh((token) => api.patch("/users/me/password", { current_password: currentPw, new_password: newPw }, token));
      toast.success("Password changed successfully");
      setCurrentPw(""); setNewPw(""); setConfirmPw("");
    } catch (err: any) {
      toast.error(err.message ?? "Failed to change password");
    } finally {
      setSavingPw(false);
    }
  }

  function copyBackupCodes() {
    navigator.clipboard.writeText(backupCodes.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function finishBackupCodes() {
    setStage("idle");
    setBackupCodes([]);
    setSecret("");
    setQrUri("");
  }

  const mfaEnabled = !!user?.mfa_enabled;

  return (
    <div className="p-8 max-w-2xl mx-auto">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <ShieldCheck size={20} className="text-navy-600" />
          <h1 className="text-2xl font-display font-black text-navy-900">Security</h1>
        </div>
        <p className="text-slate-500 text-sm">Manage your password and two-factor authentication for your admin account.</p>
      </div>

      <div className="card p-6 mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Lock size={16} className="text-navy-600" />
          <h2 className="font-semibold text-navy-900">Password</h2>
        </div>
        <p className="text-xs text-slate-400 mb-5">Change the password you use to sign in to the admin dashboard.</p>

        <form onSubmit={changePassword} className="space-y-3 max-w-sm">
          <div>
            <label htmlFor={`${fieldId}-current-password`} className="block text-xs font-semibold text-slate-700 mb-1.5">Current Password</label>
            <div className="relative">
              <input
                id={`${fieldId}-current-password`}
                type={showPw ? "text" : "password"}
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                className="input-base pr-10"
                required
                autoComplete="current-password"
              />
              <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor={`${fieldId}-new-password`} className="block text-xs font-semibold text-slate-700 mb-1.5">New Password</label>
            <input
              id={`${fieldId}-new-password`}
              type={showPw ? "text" : "password"}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="input-base"
              required
              autoComplete="new-password"
              minLength={8}
            />
            <p className="text-[11px] text-slate-400 mt-1">At least 8 characters.</p>
          </div>
          <div>
            <label htmlFor={`${fieldId}-confirm-new-password`} className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm New Password</label>
            <input
              id={`${fieldId}-confirm-new-password`}
              type={showPw ? "text" : "password"}
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              className={`input-base ${confirmPw && newPw !== confirmPw ? "border-red-300 focus:ring-red-200" : ""}`}
              required
              autoComplete="new-password"
            />
            {confirmPw && newPw !== confirmPw && <p className="text-xs text-red-500 mt-1">Passwords do not match</p>}
          </div>
          <div className="flex justify-end pt-1">
            <button type="submit" disabled={savingPw || !currentPw || !newPw || newPw !== confirmPw} className="btn-primary !py-2 !px-5 !text-sm disabled:opacity-60">
              {savingPw ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
              Change Password
            </button>
          </div>
        </form>
      </div>

      <div className="card p-6">
        <div className="flex items-center gap-2 mb-1">
          <KeyRound size={16} className="text-navy-600" />
          <h2 className="font-semibold text-navy-900">Two-Factor Authentication (2FA)</h2>
        </div>
        <p className="text-xs text-slate-400 mb-5">
          Require a code from an authenticator app (Google Authenticator, Authy, 1Password, etc.) in addition to your password when signing in.
        </p>

        {stage === "backup_codes" ? (
          <div>
            <div className="flex items-center gap-2 mb-2 text-emerald-700">
              <ShieldCheck size={16} />
              <span className="font-semibold text-sm">Two-factor authentication is now enabled</span>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Save these backup codes somewhere safe. Each one can be used once to sign in if you lose access to your authenticator app. They will not be shown again.
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 font-mono text-sm text-navy-900 grid grid-cols-2 gap-2 mb-3">
              {backupCodes.map((c) => (
                <div key={c}>{c}</div>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={copyBackupCodes}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:border-slate-300 hover:text-navy-700 transition-colors">
                {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                {copied ? "Copied" : "Copy codes"}
              </button>
              <button type="button" onClick={finishBackupCodes} className="btn-primary !py-2 !text-sm">
                I've saved these codes
              </button>
            </div>
          </div>
        ) : stage === "setup" ? (
          <div>
            <p className="text-sm text-slate-600 mb-4">
              Scan this QR code with your authenticator app, then enter the 6-digit code it generates to confirm setup.
            </p>
            <div className="flex flex-col items-center gap-3 mb-5">
              <div className="p-4 bg-white border border-slate-200 rounded-xl">
                <QRCodeSVG value={qrUri} size={176} />
              </div>
              <p className="text-xs text-slate-400">Can't scan? Enter this code manually:</p>
              <code className="text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-navy-800 tracking-wider">{secret}</code>
            </div>
            <form onSubmit={confirmSetup} className="space-y-3">
              <div>
                <label htmlFor={`${fieldId}-verification-code`} className="block text-xs font-semibold text-slate-700 mb-1.5">Verification Code</label>
                <input
                  id={`${fieldId}-verification-code`}
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  required
                  autoFocus
                  className="input-base text-center text-lg tracking-widest font-mono max-w-[200px]"
                  autoComplete="one-time-code"
                />
              </div>
              <div className="flex items-center gap-2">
                <button type="submit" disabled={confirming} className="btn-primary !py-2 !text-sm disabled:opacity-60">
                  {confirming ? <Loader2 size={14} className="animate-spin" /> : "Confirm & Enable"}
                </button>
                <button type="button" onClick={() => setStage("idle")} className="text-xs text-slate-500 hover:text-navy-700">
                  Cancel
                </button>
              </div>
            </form>
          </div>
        ) : mfaEnabled ? (
          <div>
            <div className="flex items-center gap-2 mb-4 text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-2.5 w-fit">
              <ShieldCheck size={15} />
              <span className="text-sm font-semibold">Enabled</span>
            </div>
            {showDisableForm ? (
              <form onSubmit={disableMfa} className="space-y-3 max-w-xs">
                <div>
                  <label htmlFor={`${fieldId}-confirm-your-password-to`} className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm your password to disable</label>
                  <input
                    id={`${fieldId}-confirm-your-password-to`}
                    type="password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    autoFocus
                    className="input-base"
                    autoComplete="current-password"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button type="submit" disabled={disabling}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors disabled:opacity-60">
                    {disabling ? <Loader2 size={13} className="animate-spin" /> : <ShieldOff size={13} />}
                    Disable 2FA
                  </button>
                  <button type="button" onClick={() => { setShowDisableForm(false); setDisablePassword(""); }} className="text-xs text-slate-500 hover:text-navy-700">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button type="button" onClick={() => setShowDisableForm(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors">
                <ShieldOff size={13} /> Disable 2FA
              </button>
            )}
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-2 mb-4 text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 w-fit">
              <ShieldOff size={15} />
              <span className="text-sm font-semibold">Not enabled</span>
            </div>
            <button type="button" onClick={startSetup} disabled={starting} className="btn-primary !py-2 !text-sm disabled:opacity-60">
              {starting ? <Loader2 size={14} className="animate-spin" /> : "Enable Two-Factor Authentication"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
