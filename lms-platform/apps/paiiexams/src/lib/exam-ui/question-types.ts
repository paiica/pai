// Shared across the real structured exam room and (eventually) the admin
// preview page. An answer's shape varies by question type: a plain option
// id for single-select, a list of option ids for multi-select/ordering, or
// a left-option-id -> chosen-value map for matching.
export type Answer = string | string[] | Record<string, string> | null;

export const Q_TYPE_LABELS: Record<string, string> = {
  mcq_single: "MCQ", mcq_multiple: "MCQ Multiple", true_false: "True / False",
  open_short: "Short Answer", open_long: "Long Answer", essay: "Essay",
  fill_blank: "Fill in Blank", matching: "Matching", ordering: "Ordering",
  dropdown: "Dropdown", code: "Code", html: "HTML / Interactive",
};

export const Q_TYPE_COLORS: Record<string, string> = {
  mcq_single: "bg-indigo-950/60 text-indigo-300 border-indigo-800/50",
  mcq_multiple: "bg-blue-950/60 text-blue-300 border-blue-800/50",
  true_false: "bg-violet-950/60 text-violet-300 border-violet-800/50",
  open_short: "bg-emerald-950/60 text-emerald-300 border-emerald-800/50",
  open_long: "bg-emerald-950/60 text-emerald-300 border-emerald-800/50",
  essay: "bg-teal-950/60 text-teal-300 border-teal-800/50",
  fill_blank: "bg-amber-950/60 text-amber-300 border-amber-800/50",
  matching: "bg-orange-950/60 text-orange-300 border-orange-800/50",
  ordering: "bg-orange-950/60 text-orange-300 border-orange-800/50",
  dropdown: "bg-amber-950/60 text-amber-300 border-amber-800/50",
  code: "bg-slate-800/80 text-slate-300 border-slate-700/60",
  html: "bg-pink-950/60 text-pink-300 border-pink-800/50",
};

export function cn(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function fmtTimer(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}
