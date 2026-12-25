"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { ConfirmDialogProvider as BaseProvider, useConfirm } from "@/components/ui/confirm";

// Awaitable replacement for the browser's native confirm():
//   const confirm = useConfirm();
//   if (!(await confirm({ description: "Delete this?", danger: true }))) return;
// An accessible alert dialog (focus moves in and stays in, Escape cancels,
// focus returns to the button that opened it) in this portal's dark style.
export { useConfirm };

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  return (
    <BaseProvider
      classNames={{
        overlay: "fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4",
        panel: "bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl w-full max-w-sm p-6 outline-none",
        title: "text-lg font-bold text-white",
        description: "text-sm text-slate-400 mt-1",
        cancel: "btn-ghost flex-1 justify-center",
        confirm: "btn-primary flex-1 justify-center",
        confirmDanger: "btn-danger flex-1 justify-center",
      }}
      icon={(danger) => (
        <div
          aria-hidden="true"
          className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${danger ? "bg-red-500/10" : "bg-amber-500/10"}`}
        >
          <AlertTriangle size={18} className={danger ? "text-red-400" : "text-amber-400"} />
        </div>
      )}
    >
      {children}
    </BaseProvider>
  );
}
