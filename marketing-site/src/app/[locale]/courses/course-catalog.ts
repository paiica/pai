import type { ResolvedPrice } from "@/lib/currency";

// Shared by the server page and the client grid on /courses. Everything here
// is read from the course and certification records; only the topic is
// inferred (see topicOf).

export type CourseListItem = {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  price: string | number;
  compare_at_price?: string | number | null;
  resolved_price?: ResolvedPrice;
  level?: string | null;
  duration_hours?: string | number | null;
  pdu_value?: string | number | null;
  thumbnail_url?: string | null;
  institution_name?: string | null;
  institution_slug?: string | null;
};

/** The courses an admin linked to a certification, as slugs, in admin order. */
export type CertCourses = { acronym: string; required: string[]; recommended: string[] };

export type Topic = "foundations" | "building" | "data" | "governance";

export const TOPICS: Topic[] = ["foundations", "building", "data", "governance"];

// Courses have no topic field, so it is read from the slug, which is English
// in every language. First match wins: "data-visualization-fundamentals" is a
// data course, not a foundations one. A course that matches nothing gets no
// topic: it still shows under "All topics".
const TOPIC_WORDS: [Topic, RegExp][] = [
  ["governance", /(^|-)(security|governance|regulation|ethics|risk|compliance|privacy)(-|$)/],
  ["data", /(^|-)(data|visuali[sz]ation|tableau|analytics|statistics)(-|$)/],
  ["building", /(^|-)(python|ml|machine-learning|deep-learning|programming|engineering|deployment|design)(-|$)/],
  ["foundations", /(^|-)(fundamentals?|foundations?|literacy|basics|introduction|intro|concepts)(-|$)/],
];

export function topicOf(slug: string): Topic | null {
  return TOPIC_WORDS.find(([, re]) => re.test(slug.toLowerCase()))?.[0] ?? null;
}

// Decimal columns arrive as strings.
export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Latin digits in every language, so server and browser always agree. */
export function formatNumber(n: number, locale: string, decimals = 0): string {
  return new Intl.NumberFormat(`${locale}-u-nu-latn`, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: 2,
  }).format(n);
}

// A PDU is one hour of learning, so a course can't carry more PDUs than it
// has hours. When it does, one of the two was mistyped: leave the PDUs off
// rather than advertise a number that may be wrong.
export function crediblePdus(hours: number, pdus: number): number {
  return pdus > 0 && pdus <= hours ? pdus : 0;
}

export function coursePrice(c: CourseListItem): { amount: number; compareAt: number | null; symbol: string; code: string } {
  const r = c.resolved_price;
  const amount = r ? num(r.price) : num(c.price);
  const compare = r ? r.compare_at_price : c.compare_at_price;
  return {
    amount,
    compareAt: compare != null && num(compare) > amount ? num(compare) : null,
    symbol: r?.symbol ?? "$",
    code: r?.currency_code ?? "USD",
  };
}

/** "$99", "$68.44", "CA $79": cents only when there are some. Same format in
 *  every language, as on the course page and at checkout. */
export function formatMoney(amount: number, symbol: string): string {
  return `${symbol}${formatNumber(amount, "en", Number.isInteger(amount) ? 0 : 2)}`;
}

/** The visitor's currency choice, for sections that load their own data in the
 *  browser. Server pages read the same cookie through lib/currency.ts. */
export function currencyFromCookie(): string | undefined {
  const m = document.cookie.match(/(?:^|; )paii_currency=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : undefined;
}

/** A bare "$" needs its currency named; "CA $" already says it. */
export function needsCurrencyCode(symbol: string): boolean {
  return !/[A-Za-z]/.test(symbol);
}
