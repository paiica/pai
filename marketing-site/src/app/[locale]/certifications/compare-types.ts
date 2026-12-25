import type { CertCard } from "@/components/sections/CertificationsSection";

// Everything the /certifications listing needs to draw a card AND a column of
// the side-by-side comparison, built server-side from each certification
// record returned by GET /courses. Nothing here is hardcoded per
// certification, so a newly published one shows up in the grid and can be
// compared without any code change.
export type ComparableCert = CertCard & {
  audience: string[];
  minYearsExperience: number | null;
  minTrainingHours: number | null;
  modulesCount: number;
  lessonsCount: number;
  hours: number;
  examQuestions: number;
  examMinutes: number;
  passingScore: number;
  retakesIncluded: number;
  retakeFee: number;
  validityYears: number;
  price: { amount: number; symbol: string; code: string; converted: boolean };
};

// Desktop (>=1024px) fits three columns, smaller screens two.
export const COMPARE_MAX_DESKTOP = 3;
export const COMPARE_MAX_MOBILE = 2;
export const COMPARE_PARAM = "compare";

// Reads ?compare=caip,caim into known slugs (matched case-insensitively,
// returned in their stored spelling), de-duplicated, unknown slugs dropped,
// capped at the desktop maximum.
export function parseCompareParam(raw: string | string[] | undefined | null, slugs: string[]): string[] {
  const byLower = new Map(slugs.map((s) => [s.toLowerCase(), s]));
  const value = Array.isArray(raw) ? raw.join(",") : raw ?? "";
  const out: string[] = [];
  for (const part of value.split(",")) {
    const slug = byLower.get(part.trim().toLowerCase());
    if (slug && !out.includes(slug)) out.push(slug);
    if (out.length >= COMPARE_MAX_DESKTOP) break;
  }
  return out;
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function nullableNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}

// Maps one raw /courses record. Decimal columns (price, total_hours,
// retake_fee) arrive as strings, hence the Number() coercion.
export function toComparableCert(c: any): ComparableCert {
  const meta = typeof c.marketing_meta === "object" && c.marketing_meta !== null ? c.marketing_meta : {};
  const modules: any[] = Array.isArray(c.modules) ? c.modules : [];
  const curriculum: any[] = Array.isArray(c.curriculum_overview) ? c.curriculum_overview : [];
  const countedLessons = modules.reduce((sum, m) => sum + (Array.isArray(m?.lessons) ? m.lessons.length : 0), 0);

  const basePrice = num(c.price);
  const resolved = c.resolved_price;
  const amount = resolved && Number.isFinite(Number(resolved.price)) ? Number(resolved.price) : basePrice;
  const converted = !!resolved?.is_converted;
  // retake_fee is stored in the base currency only; when the price was
  // FX-converted, convert the fee at the same rate so the column reads in one
  // currency (and is flagged approx. along with the price).
  const rate = converted && basePrice > 0 ? amount / basePrice : 1;

  return {
    acronym: c.acronym ?? "",
    title: c.title ?? "",
    slug: String(c.slug ?? ""),
    level: meta.audience_label || c.level || "",
    description: c.description ?? "",
    popular: meta.is_most_popular ? "true" : "false",
    status: c.status ?? "active",
    flagship: !!c.is_flagship,
    audience: strings(c.target_audience),
    minYearsExperience: nullableNum(c.min_years_experience),
    minTrainingHours: nullableNum(c.min_training_hours),
    modulesCount: modules.length > 0 ? modules.length : curriculum.length,
    lessonsCount: num(c.total_lessons) > 0 ? num(c.total_lessons) : countedLessons,
    hours: num(c.total_hours),
    examQuestions: num(c.exam_questions_count),
    examMinutes: num(c.exam_duration_minutes),
    passingScore: num(c.passing_score),
    retakesIncluded: num(c.max_retakes_included),
    retakeFee: Math.round(num(c.retake_fee) * rate * 100) / 100,
    validityYears: num(c.validity_years),
    price: {
      amount,
      symbol: resolved?.symbol ?? "$",
      code: resolved?.currency_code ?? "USD",
      converted,
    },
  };
}
