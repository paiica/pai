"use client";

import { AlertTriangle, XCircle } from "lucide-react";

export function ViolationBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-5 py-3 bg-red-600 border border-red-400 rounded-2xl shadow-xl animate-pulse">
      <AlertTriangle size={16} className="text-red-100 flex-shrink-0" />
      <p className="text-sm font-semibold text-white">{message}</p>
      <button onClick={onDismiss} className="text-red-200 hover:text-white ml-2"><XCircle size={16} /></button>
    </div>
  );
}
