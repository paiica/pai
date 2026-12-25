// A `?redirect=` value is only followed when it's a path on this site
// ("/cart", "/apply/caip?x=1"), never a full or protocol-relative address
// ("https://…", "//evil.example"), so a link can't use the sign-in page to
// send someone elsewhere.
export function safeRedirect(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

export function withRedirect(path: string, redirect: string | null | undefined): string {
  const safe = safeRedirect(redirect);
  return safe ? `${path}?redirect=${encodeURIComponent(safe)}` : path;
}
