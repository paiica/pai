// The button at the end of the header ("Get Certified"), set in the admin
// under Design > Navigation and stored as site settings:
//   header_button_enabled   "false" hides it; anything else shows it
//   header_button_href      where it goes
//   header_button_label     its text (the API returns the visitor's language)
// Anything missing or unusable falls back to the built-in button.

export const DEFAULT_HEADER_BUTTON_HREF = "/certifications";

export type HeaderButton = {
  /** Null means "use the built-in translated text". */
  label: string | null;
  href: string;
  external: boolean;
};

// A page on this site, or a full http(s) address. Not "//host" or "/\host",
// which browsers read as another site, and never "javascript:".
const INTERNAL = /^\/(?![/\\])/;
const EXTERNAL = /^https?:\/\/[^\s/]/i;

export function resolveHeaderButton(settings: Record<string, any> | null): HeaderButton | null {
  if (settings?.header_button_enabled === "false") return null;
  const raw = String(settings?.header_button_href ?? "").trim();
  const href = INTERNAL.test(raw) || EXTERNAL.test(raw) ? raw : DEFAULT_HEADER_BUTTON_HREF;
  return {
    label: String(settings?.header_button_label ?? "").trim() || null,
    href,
    external: EXTERNAL.test(href),
  };
}
