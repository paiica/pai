import { getLocale, getTranslations } from "next-intl/server";
import NavbarClient from "@/components/layout/NavbarClient";
import { resolveHeaderButton } from "@/lib/header-button";

type NavChild = { id: string; label: string; href: string; open_new_tab: boolean; group_label: string };
type NavItem  = { id: string; label: string; href: string; open_new_tab: boolean; children: NavChild[] };
export type NavCertification = {
  id: string; slug: string; acronym: string; title: string;
  level: "pre_certificate" | "foundation" | "advanced" | "executive" | "specialist" | "other";
  status: "active" | "coming_soon";
};

// Only used if /navigation/public fails or hasn't been seeded — the DB-backed
// NavItem rows it normally returns are already translated via `translations`.
function getFallbackNav(t: (key: string) => string): NavItem[] {
  return [
    { id: "1", label: t("navCertifications"),    href: "/certifications", open_new_tab: false, children: [] },
    { id: "2", label: t("navPrograms"),          href: "/programs",  open_new_tab: false, children: [] },
    { id: "3", label: t("navLearning"),          href: "/blog",      open_new_tab: false, children: [] },
    { id: "4", label: t("navResources"),         href: "/faq",       open_new_tab: false, children: [] },
    { id: "5", label: t("navForOrganizations"), href: "/corporate", open_new_tab: false, children: [] },
    { id: "6", label: t("navAcademicPartnerships"), href: "/institutions", open_new_tab: false, children: [] },
    { id: "7", label: t("navForEmployers"),     href: "/employers", open_new_tab: false, children: [] },
    { id: "8", label: t("navAboutPaii"),        href: "/about",     open_new_tab: false, children: [] },
  ];
}

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

async function getNavItems(locale: string, fallback: NavItem[]): Promise<NavItem[]> {
  try {
    const res = await fetch(`${API}/navigation/public?lang=${locale}`, { next: { revalidate: 30 } });
    if (!res.ok) return fallback;
    const json = await res.json();
    return json?.data?.length ? json.data : fallback;
  } catch {
    return fallback;
  }
}

async function getCertifications(locale: string): Promise<NavCertification[]> {
  try {
    const res = await fetch(`${API}/courses/catalog?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return [];
    const json = await res.json();
    return json?.data ?? json ?? [];
  } catch {
    return [];
  }
}

async function getSiteSettings(locale: string): Promise<Record<string, any> | null> {
  try {
    const res = await fetch(`${API}/site-settings/public?lang=${locale}`, { next: { revalidate: 60 } });
    if (!res.ok) {
      console.error(`[site-settings] fetch returned ${res.status} from ${API}/site-settings/public`);
      return null;
    }
    const json = await res.json();
    return json?.data ?? json ?? null;
  } catch (err) {
    console.error("[site-settings] fetch failed", err);
    return null;
  }
}

// Fetched server-side so the logo/bar render at the right size on first
// paint — a client-only fetch would default to a placeholder size, then
// visibly jump once the request resolved after mount.
export default async function Navbar() {
  const locale = await getLocale();
  const t = await getTranslations("Navbar");
  const [navItems, certifications, settings] = await Promise.all([
    getNavItems(locale, getFallbackNav(t)),
    getCertifications(locale),
    getSiteSettings(locale),
  ]);

  const logoUrl = settings?.site_logo_url ?? null;
  const logoHeight = Math.max(16, parseInt(settings?.logo_height) || 22);

  return <NavbarClient initialNavItems={navItems} certifications={certifications} logoUrl={logoUrl} logoHeight={logoHeight} headerButton={resolveHeaderButton(settings)} />;
}
