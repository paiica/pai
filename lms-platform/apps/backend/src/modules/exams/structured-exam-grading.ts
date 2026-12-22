// Pure, dependency-free grading logic for structured exams — no Prisma, no
// NestJS, so it's unit-testable without a database. Dispatches by
// ExamQuestionType; the 5 manual-review types (open_short/open_long/essay/
// code/html) are deliberately NOT handled here — they're scored by a staff
// member via the admin grading queue, never auto-graded.

export type AnswerValue = string | string[] | Record<string, string> | null | undefined;

export const AUTO_GRADABLE_TYPES: ReadonlySet<string> = new Set([
  "mcq_single",
  "true_false",
  "dropdown",
  "mcq_multiple",
  "matching",
  "ordering",
  "fill_blank",
]);

export const MANUAL_REVIEW_TYPES: ReadonlySet<string> = new Set([
  "open_short",
  "open_long",
  "essay",
  "code",
  "html",
]);

export interface GradableOption {
  id: string;
  text: string;
  is_correct: boolean;
  sort_order: number;
  match_text: string | null;
}

export interface GradableQuestion {
  id: string;
  type: string;
  points: number;
  options: GradableOption[];
}

export interface GradeResult {
  is_correct: boolean | null;
  points_awarded: number | null;
}

export function gradeAutoAnswer(question: GradableQuestion, answer: AnswerValue): GradeResult {
  switch (question.type) {
    case "mcq_single":
    case "true_false":
    case "dropdown":
      return gradeSingleSelect(question, answer);
    case "mcq_multiple":
      return gradeMultiSelect(question, answer);
    case "matching":
      return gradeMatching(question, answer);
    case "ordering":
      return gradeOrdering(question, answer);
    case "fill_blank":
      return gradeFillBlank(question, answer);
    default:
      // Manual-review type routed here by mistake, or an unrecognized type —
      // never award points silently.
      return { is_correct: null, points_awarded: null };
  }
}

function gradeSingleSelect(q: GradableQuestion, answer: AnswerValue): GradeResult {
  if (typeof answer !== "string" || !answer) return { is_correct: false, points_awarded: 0 };
  const correctOption = q.options.find((o) => o.is_correct);
  const isCorrect = !!correctOption && correctOption.id === answer;
  return { is_correct: isCorrect, points_awarded: isCorrect ? q.points : 0 };
}

// Exact-set-match: full points only if the selected set equals the correct
// set exactly (no missing, no extra) — no partial credit, by design.
function gradeMultiSelect(q: GradableQuestion, answer: AnswerValue): GradeResult {
  const selected = Array.isArray(answer) ? answer.filter((a): a is string => typeof a === "string") : [];
  const correctIds = q.options.filter((o) => o.is_correct).map((o) => o.id);
  const selectedSet = new Set(selected);
  const correctSet = new Set(correctIds);
  const isCorrect =
    selectedSet.size === correctSet.size && [...selectedSet].every((id) => correctSet.has(id));
  return { is_correct: isCorrect, points_awarded: isCorrect ? q.points : 0 };
}

// Proportional partial credit: correct pairs / total pairs. `answer` is
// Record<leftOptionId, studentChosenMatchValue>, compared against each
// option's own canonical match_text.
function gradeMatching(q: GradableQuestion, answer: AnswerValue): GradeResult {
  const pairs =
    answer && typeof answer === "object" && !Array.isArray(answer)
      ? (answer as Record<string, string>)
      : {};
  const matchableOptions = q.options.filter((o) => o.match_text != null && o.match_text !== "");
  if (matchableOptions.length === 0) return { is_correct: null, points_awarded: null };

  const correctCount = matchableOptions.filter((o) => pairs[o.id] === o.match_text).length;
  const total = matchableOptions.length;
  const isCorrect = correctCount === total;
  const pointsAwarded = Math.round((q.points * correctCount) / total);
  return { is_correct: isCorrect, points_awarded: pointsAwarded };
}

// Proportional partial credit: correct positions / total positions.
// `answer` is the student's chosen order as an array of option ids;
// canonical order is the options' own sort_order.
function gradeOrdering(q: GradableQuestion, answer: AnswerValue): GradeResult {
  const submitted = Array.isArray(answer) ? answer.filter((a): a is string => typeof a === "string") : [];
  const canonical = [...q.options].sort((a, b) => a.sort_order - b.sort_order).map((o) => o.id);
  const total = canonical.length;
  if (total === 0) return { is_correct: null, points_awarded: null };

  let correctPositions = 0;
  for (let i = 0; i < total; i++) {
    if (submitted[i] === canonical[i]) correctPositions++;
  }
  const isCorrect = correctPositions === total;
  const pointsAwarded = Math.round((q.points * correctPositions) / total);
  return { is_correct: isCorrect, points_awarded: pointsAwarded };
}

// Case/whitespace-insensitive match against any is_correct option's text —
// multiple is_correct options represent alternate acceptable answers.
function gradeFillBlank(q: GradableQuestion, answer: AnswerValue): GradeResult {
  if (typeof answer !== "string") return { is_correct: false, points_awarded: 0 };
  const normalized = answer.trim().toLowerCase();
  const acceptable = q.options.filter((o) => o.is_correct).map((o) => o.text.trim().toLowerCase());
  const isCorrect = acceptable.length > 0 && acceptable.includes(normalized);
  return { is_correct: isCorrect, points_awarded: isCorrect ? q.points : 0 };
}

// ── Deterministic per-attempt shuffle ────────────────────────────────────
// A frozen question-order snapshot would duplicate all question/option
// content into JSON and go stale the moment an admin edits the exam mid-
// attempt. Seeding a PRNG from the attempt id instead gives each student a
// stable shuffle across reloads without storing anything extra.

export function hashStringToSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: T[], seedString: string): T[] {
  const rand = mulberry32(hashStringToSeed(seedString));
  const result = [...arr];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
