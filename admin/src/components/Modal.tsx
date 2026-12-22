"use client";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const MAX_WIDTH = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-2xl",
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  maxWidth?: keyof typeof MAX_WIDTH;
  scrollable?: boolean;
  children: React.ReactNode;
}

// The centered-modal shell `users/page.tsx` already established for its
// own dialogs (role change, delete confirm, permissions, invite) — the
// standard going forward for any admin create/edit form, instead of the
// inline slide-down panel pattern several other list pages had drifted to.
export function Modal({ open, onClose, title, subtitle, maxWidth = "md", scrollable, children }: ModalProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          "bg-white rounded-2xl shadow-xl w-full p-6",
          MAX_WIDTH[maxWidth],
          scrollable && "max-h-[90vh] overflow-y-auto",
        )}
      >
        {(title || subtitle) && (
          <div className="flex items-start justify-between mb-1">
            <div className="min-w-0">
              {title && <h3 className="font-display font-black text-navy-900 text-lg">{title}</h3>}
              {subtitle && <p className="text-sm text-slate-500 mb-5 truncate">{subtitle}</p>}
            </div>
            <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600 shrink-0">
              <X size={18} />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
