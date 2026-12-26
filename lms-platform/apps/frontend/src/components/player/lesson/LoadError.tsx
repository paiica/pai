import { AlertCircle, RotateCcw } from "lucide-react";

/**
 * Shown when a lesson or course outline fails to load, in place of a
 * spinner that would never stop. A signed-out student never sees this:
 * the player's AuthGuard sends them to log in first.
 */
export default function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = (error as any)?.message;
  return (
    <div className="flex flex-col items-center justify-center text-center h-64 px-6 gap-3">
      <AlertCircle size={28} className="text-slate-300" />
      <p className="text-sm font-semibold text-navy-900">This page couldn&apos;t load.</p>
      {message && message !== "Request failed" && <p className="text-xs text-slate-500 max-w-sm">{message}</p>}
      <button onClick={onRetry} className="btn-primary !py-2 !px-4 !text-xs inline-flex items-center gap-1.5">
        <RotateCcw size={13} /> Try again
      </button>
    </div>
  );
}
