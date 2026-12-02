import { routing } from "@/i18n/routing";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://paii.ca";

// Every detail page (cert/course/program/blog post) needs its own canonical
// + hreflang alternates pointing at its OWN localized URL, not the site-wide
// default the root layout sets (which only ever points at each locale's
// homepage) — without this, Google gets contradictory signals between what
// sitemap.ts already computes correctly and what each page's own <head> says.
export function localizedAlternates(path: string, currentLocale: string) {
  const languages: Record<string, string> = {};
  for (const locale of routing.locales) {
    const prefix = locale === routing.defaultLocale ? "" : `/${locale}`;
    languages[locale] = `${SITE_URL}${prefix}${path}`;
  }
  return { canonical: languages[currentLocale] ?? languages[routing.defaultLocale], languages };
}

// Escapes `<` so an interpolated string (CMS title/description, etc.) can
// never prematurely close the <script> tag this gets embedded in.
export function jsonLdScript(data: Record<string, unknown>) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
