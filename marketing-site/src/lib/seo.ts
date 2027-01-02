import type { Metadata } from "next";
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

// The picture shown when a page is shared, unless it has its own.
export const SHARE_IMAGE = { url: "/og.png", width: 1200, height: 630, alt: "PAII, the Professional Artificial Intelligence Institute" };

const INSTITUTE_SUFFIX = /\s*[|—–-]\s*(PAII|Professional Artificial Intelligence Institute)\s*$/i;

// Plain text, cut at a word near the length search results show. The first
// candidate long enough to be useful wins, otherwise the longest one.
function summary(candidates: (string | null | undefined)[]): string | undefined {
  const texts = candidates
    .map((c) => (c ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const text = texts.find((t) => t.length >= 70) ?? texts.sort((a, b) => b.length - a.length)[0];
  if (!text || text.length <= 165) return text;
  return `${text.slice(0, 160).replace(/\s+\S*$/, "").replace(/[\s,;:.–—-]+$/, "")}…`;
}

// Everything a page needs to look right in search results and when shared.
// Next.js replaces the layout's openGraph object instead of merging it, so a
// page that set only a title there lost its picture.
// `path` is the page's own address without the language; leave it out for
// private pages.
export function pageMetadata({ title, description, image, path, locale }: {
  title: string;
  description?: string | null | (string | null | undefined)[];
  image?: string | null;
  path?: string;
  locale?: string;
}): Metadata {
  const name = title.replace(INSTITUTE_SUFFIX, "");
  const text = summary(Array.isArray(description) ? description : [description]);
  const images = [image || SHARE_IMAGE];
  return {
    // The layout adds "| PAII" to plain titles.
    title: /\bPAII\b/.test(name) ? { absolute: name } : name,
    // Left out when empty, so the layout's own description is used.
    ...(text ? { description: text } : {}),
    ...(path && locale ? { alternates: localizedAlternates(path, locale) } : {}),
    openGraph: { type: "website", siteName: "PAII", title: name, description: text, images },
    twitter: { card: "summary_large_image", title: name, description: text, images },
  };
}

// Escapes `<` so an interpolated string (CMS title/description, etc.) can
// never prematurely close the <script> tag this gets embedded in.
export function jsonLdScript(data: Record<string, unknown>) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
