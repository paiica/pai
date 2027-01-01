// "What's new" notes an admin wrote on the course, newest first.
export function WhatsNew({ updates }: { updates?: { id: string; summary: string; published_on: string }[] }) {
  if (!updates?.length) return null;
  return (
    <div className="rounded-xl border border-gold-100 bg-gold-50/50 px-4 py-3">
      <p className="text-[11px] font-semibold text-gold-700 mb-1.5">What's new</p>
      <ul className="space-y-1">
        {updates.map((u) => (
          <li key={u.id} className="text-xs text-slate-600">
            <span className="text-slate-400">{new Date(u.published_on).toLocaleDateString(undefined, { month: "short", year: "numeric" })}:</span> {u.summary}
          </li>
        ))}
      </ul>
    </div>
  );
}

// A lesson added after the student started the course: shown, recommended,
// but not counted against them (completion, progress, exam).
export function NewLessonBadge() {
  return (
    <span className="flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-gold-50 text-gold-700 border border-gold-200" title="Added after you started this course. Recommended, not required.">
      New · optional
    </span>
  );
}
