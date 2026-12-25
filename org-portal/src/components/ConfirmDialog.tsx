"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { ConfirmDialogProvider as BaseProvider, useConfirm } from "@paii/ui/confirm";

// Drop-in async replacement for the browser's native confirm(): same
// "await it, check the boolean" call shape. The dialog itself (focus
// handling, Escape, screen-reader semantics) comes from @paii/ui; this
// wrapper only gives it this portal's look, so every destructive action
// here looks and behaves the same way.
export { useConfirm };

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  return (
    <BaseProvider
      classNames={{
        overlay: "fixed inset-0 bg-black/30 z-[70] flex items-center justify-center p-4",
        panel: "bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 outline-none",
        title: "font-display font-black text-navy-900 text-lg",
        description: "text-sm text-slate-500 mt-1",
        cancel: "btn-outline flex-1 justify-center",
        confirm: "btn-primary flex-1 justify-center",
        confirmDanger: "btn-primary flex-1 justify-center !bg-red-600 hover:!bg-red-700",
      }}
      icon={(danger) => (
        <div
          aria-hidden="true"
          className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${danger ? "bg-red-50" : "bg-amber-50"}`}
        >
          <AlertTriangle size={18} className={danger ? "text-red-600" : "text-amber-600"} />
        </div>
      )}
    >
      {children}
    </BaseProvider>
  );
}
