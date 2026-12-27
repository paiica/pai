"use client";

// Tells admins and professors when the HTML cleaner (sanitizeHtml) will take
// part of a lesson out before learners see it. Without this, a lesson can
// look right in the editor and broken in the student portal, which is how
// every imported lesson's style sheet went missing for a week in Dec 2026
// with nobody told. Saving is never blocked: the notice only says what
// learners won't get.

import { useDeferredValue, useMemo } from "react";
import toast from "react-hot-toast";
import { AlertTriangle } from "lucide-react";
import { findRemovedParts } from "./sanitize-html";

function joinParts(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
}

export function removedPartsMessage(parts: string[]): string {
  return `Part of this lesson will be removed for learners: ${joinParts(parts)}.`;
}

// Checks as the content changes, a beat behind typing so large lessons stay
// quick to edit.
export function useRemovedParts(html: string | null | undefined): string[] {
  const deferred = useDeferredValue(html ?? "");
  return useMemo(() => findRemovedParts(deferred), [deferred]);
}

// The yellow notice above or below a lesson's content editor.
export function CleaningNotice({ html, className = "" }: { html: string | null | undefined; className?: string }) {
  const parts = useRemovedParts(html);
  if (parts.length === 0) return null;
  return (
    <div role="status" className={`flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 ${className}`}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <div>
        <p className="font-semibold">{removedPartsMessage(parts)}</p>
        <p className="mt-0.5 text-amber-700">You can still save. Learners see the lesson without these parts, so it may look or work differently for them than it does here.</p>
      </div>
    </div>
  );
}

// The small mark beside a lesson in the course's lesson list.
export function CleaningMark({ html }: { html: string | null | undefined }) {
  const parts = useMemo(() => findRemovedParts(html), [html]);
  if (parts.length === 0) return null;
  const message = removedPartsMessage(parts);
  return (
    <span title={message} aria-label={message} className="shrink-0 text-amber-500">
      <AlertTriangle size={12} />
    </span>
  );
}

// Use in place of toast.success("Saved") after saving lesson HTML.
export function toastSaved(html: string | null | undefined) {
  const parts = findRemovedParts(html);
  if (parts.length === 0) toast.success("Saved");
  else toast(`Saved. ${removedPartsMessage(parts)}`, { icon: "⚠️", duration: 6000 });
}
