import NextLink from "next/link";
import type { ComponentProps } from "react";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

type LocaleLinkProps = ComponentProps<typeof Link>;

// "/ar", "/fr/blog", "/en?x=1" — an href that already carries a locale
// segment must not be prefixed a second time ("/ar/ar/blog").
const LOCALE_SEGMENT = new RegExp(`^/(${routing.locales.join("|")})(?=$|[/?#])`);

const FILE = /^[^?#]*\.(png|jpe?g|webp|svg|gif|ico|pdf|zip|docx?|pptx?|xlsx?|mp4|txt|xml)(?=$|[?#])/i;

/**
 * True for a same-site path that should get the active locale's prefix:
 * starts with a single "/" (not "//host", which is protocol-relative), does
 * not already start with a locale segment, and is not a file such as
 * "/paii.logo.png", which has no language version.
 */
export function isLocalizableInternalHref(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//") && !LOCALE_SEGMENT.test(href) && !FILE.test(href);
}

/**
 * Drop-in replacement for `next/link` that keeps visitors in their language.
 *
 * Internal paths (including hrefs typed into the CMS, like hero or CTA
 * buttons) go through next-intl's locale-aware Link, so "/certifications"
 * becomes "/ar/certifications" for an Arabic visitor and stays bare for
 * English. Everything else — external URLs, "//host" links, mailto:/tel:,
 * "#anchors" and paths that already name a locale — is rendered unchanged.
 */
export default function LocaleLink({ href, locale, ...rest }: LocaleLinkProps) {
  if (typeof href === "string" && !isLocalizableInternalHref(href)) {
    return <NextLink href={href} {...rest} />;
  }
  return <Link href={href} locale={locale} {...rest} />;
}
