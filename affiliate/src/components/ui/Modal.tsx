"use client";

import { X } from "lucide-react";
import { Dialog, DialogTitle } from "@paii/ui";
import { cn } from "@/lib/utils";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  size?: "sm" | "md" | "lg";
}

// Escape, backdrop click, scroll lock, focus trap and focus return all come
// from @paii/ui's Dialog.
export default function Modal({ open, onClose, title, children, size = "md" }: ModalProps) {
  const sizeClass = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-2xl" }[size];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      className={cn("relative w-full card shadow-2xl outline-none", sizeClass)}
    >
      {title && (
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <DialogTitle className="text-base font-display font-black text-navy-900">{title}</DialogTitle>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="px-6 py-5">{children}</div>
    </Dialog>
  );
}
