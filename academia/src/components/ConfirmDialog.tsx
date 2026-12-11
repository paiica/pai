"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

type ConfirmOptions = { title?: string; description: string; confirmLabel?: string; danger?: boolean };
type PendingConfirm = ConfirmOptions & { resolve: (ok: boolean) => void };

// Drop-in async replacement for the browser's native confirm() — same
// "await it, check the boolean" call shape, but matches the rest of the
// app's design system instead of an unbranded native dialog. A handful of
// pages (Billing, Access Pass's own modals) already had bespoke confirm
// modals; this is that same pattern made reusable so every destructive
// action in the portal looks and behaves the same way.
const ConfirmContext = createContext<(opts: ConfirmOptions) => Promise<boolean>>(
  async (opts) => window.confirm(opts.description),
);

export function useConfirm() {
  return useContext(ConfirmContext);
}

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => setPending({ ...opts, resolve }));
  }, []);

  function settle(result: boolean) {
    pending?.resolve(result);
    setPending(null);
  }

  useEffect(() => {
    if (!pending) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") settle(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pending]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <div className="fixed inset-0 bg-black/30 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <div className="flex items-start gap-3 mb-5">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${pending.danger ? "bg-red-50" : "bg-amber-50"}`}>
                <AlertTriangle size={18} className={pending.danger ? "text-red-600" : "text-amber-600"} />
              </div>
              <div>
                <p className="font-display font-black text-navy-900 text-lg">{pending.title ?? "Are you sure?"}</p>
                <p className="text-sm text-slate-500 mt-1">{pending.description}</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => settle(false)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button
                onClick={() => settle(true)}
                className={`flex-1 justify-center ${pending.danger ? "btn-primary !bg-red-600 hover:!bg-red-700" : "btn-primary"}`}
              >
                {pending.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
