"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfirmDialogProvider as BaseProvider, useConfirm } from "@/components/ui/confirm";

// Awaitable replacement for the browser's native confirm():
//   const confirm = useConfirm();
//   if (!(await confirm({ description: t("...") }))) return;
// An accessible alert dialog (focus moves in and stays in, Escape cancels,
// focus returns to the button that opened it) in the portal's own style,
// with translated button labels.
export { useConfirm };

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("ConfirmDialog");
  return (
    <BaseProvider
      labels={{ title: t("title"), confirm: t("confirm"), cancel: t("cancel") }}
      classNames={{
        overlay: "fixed inset-0 bg-black/40 z-[70] flex items-center justify-center p-4",
        panel: "bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 outline-none",
        title: "font-display font-bold text-navy-900 text-lg",
        description: "text-sm text-slate-600 mt-1",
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
