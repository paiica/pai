"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { ChevronDown, Menu, X, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import LocaleLink from "@/components/LocaleLink";
import type { HeaderButton } from "@/lib/header-button";
import TopBar from "@/components/layout/TopBar";
import CertificationsMegaMenu, { groupCertificationsByCategory, type NavCertification } from "@/components/layout/CertificationsMegaMenu";
import GroupedMegaMenu, { groupChildren } from "@/components/layout/GroupedMegaMenu";

type NavChild = { id: string; label: string; href: string; open_new_tab: boolean; group_label: string };
type NavItem  = { id: string; label: string; href: string; open_new_tab: boolean; children: NavChild[] };

export default function NavbarClient({
  initialNavItems, certifications, logoUrl, logoHeight, headerButton,
}: {
  initialNavItems: NavItem[];
  certifications: NavCertification[];
  logoUrl: string | null;
  logoHeight: number;
  /** Null when an admin has hidden it. */
  headerButton: HeaderButton | null;
}) {
  const t = useTranslations("Common");
  const [navItems]   = useState<NavItem[]>(initialNavItems);
  const certCategories = groupCertificationsByCategory(certifications);
  const [mobileOpen,   setMobileOpen]   = useState(false);
  const [openId,      setOpenId]      = useState<string | null>(null);
  // Separate from `openId` (desktop hover state) — mobile is tap-driven, not
  // hover-driven, and a top-level item can be expanded here independent of
  // whatever's hovered on desktop.
  const [mobileOpenId, setMobileOpenId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled,   setScrolled]   = useState(false);
  const pathname   = usePathname();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One ref per top-level trigger, so an open grouped mega-menu can be
  // measured against *its own* trigger's position rather than always
  // rendered flush to the left edge — see panelLeft below.
  const triggerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const panelRef     = useRef<HTMLDivElement>(null);
  const [panelLeft, setPanelLeft] = useState<number | null>(null);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, []);

  useEffect(() => { setMobileOpen(false); setOpenId(null); setMobileOpenId(null); }, [pathname]);

  // Some panels are simply wider than the gap to the next trigger (the
  // Certifications category grid + resource sidebar runs ~800px; Events'
  // second column runs past its neighbor). Anchoring under the trigger
  // (panelLeft above) isn't enough on its own in those cases — reaching the
  // far side of a wide panel still means crossing the next trigger's own
  // hover zone first. Rather than instantly handing control to whichever
  // trigger the cursor is currently over, switching to a *different* item
  // while one is already open goes through a short dwell — the same "hover
  // intent" buffer real mega-menus use — so a pass-through on the way to the
  // open panel's own content doesn't hijack it.
  const openTimer     = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOpenId = useRef<string | null>(null);

  const openDropdown = (id: string) => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    if (openId === null || openId === id) {
      if (openTimer.current) { clearTimeout(openTimer.current); openTimer.current = null; pendingOpenId.current = null; }
      setOpenId(id);
      return;
    }
    if (pendingOpenId.current === id) return;
    if (openTimer.current) clearTimeout(openTimer.current);
    pendingOpenId.current = id;
    // Short enough that deliberately landing on a different tab still feels
    // instant, long enough to swallow a single stray mouse-move event from a
    // fast pass-through on the way to an already-open wide panel's content.
    // This was 180ms, which is long enough for ordinary tab-to-tab hovering
    // to read as "the dropdown just isn't showing up."
    openTimer.current = setTimeout(() => { setOpenId(id); openTimer.current = null; pendingOpenId.current = null; }, 60);
  };
  const closeDropdown = () => { closeTimer.current = setTimeout(() => setOpenId(null), 120); };
  // A brief graze over a trigger that never actually got its turn shouldn't
  // leave a time-bomb that flips the menu after the cursor has moved on.
  const cancelPendingOpen = (id: string) => {
    if (pendingOpenId.current === id && openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
      pendingOpenId.current = null;
    }
  };

  // Anchors a grouped mega-menu under its own trigger instead of always
  // pinning it to the left edge of the screen. A trigger on the right half
  // of the bar (e.g. "About PAII") used to open a panel rendered hundreds of
  // pixels away — crossing that gap meant crossing every sibling trigger's
  // own hover zone first, which reassigned the open menu before the cursor
  // ever arrived. Anchoring under the real trigger, then nudging left only
  // as far as needed to stay on-screen, keeps the gap near zero for every
  // item instead of only the ones that happened to sit on the left.
  useLayoutEffect(() => {
    if (!openId) { setPanelLeft(null); return; }
    const recompute = () => {
      const trigger = triggerRefs.current[openId];
      const panel = panelRef.current;
      if (!trigger || !panel) return;
      const tRect = trigger.getBoundingClientRect();
      const margin = 16;
      const panelWidth = panel.offsetWidth || tRect.width;
      let left = tRect.left;
      if (left + panelWidth > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - margin - panelWidth);
      }
      setPanelLeft(left);
    };
    recompute();
    window.addEventListener("resize", recompute);
    return () => window.removeEventListener("resize", recompute);
  }, [openId]);

  return (
    <header className={cn(
      "fixed top-0 start-0 end-0 z-50 bg-white border-b border-sand-300 transition-shadow duration-200",
      scrolled && "shadow-sm"
    )}>
      <TopBar logoUrl={logoUrl} logoHeight={logoHeight} />
      <div className="h-14 flex items-center">

        {/* Desktop nav — flush against the viewport edge, mirroring the TopBar logo above it */}
        <nav className="hidden lg:flex items-center gap-0 flex-shrink-0 ps-4 sm:ps-6">
            {navItems.map((item) => {
              const isCertifications = item.href === "/certifications";
              const isGrouped = !isCertifications && item.children.some((c) => c.group_label);
              const hasDropdown = isCertifications ? certCategories.length > 0 : item.children.length > 0;
              return hasDropdown ? (
                <div
                  key={item.id}
                  ref={(el) => { triggerRefs.current[item.id] = el; }}
                  className="relative"
                  onMouseEnter={() => openDropdown(item.id)}
                  onMouseLeave={() => { closeDropdown(); cancelPendingOpen(item.id); }}
                >
                  <button className={cn(
                    "flex items-center gap-1 px-4 py-2 text-[13.5px] font-bold transition-colors border-b-2 h-14 hover:bg-teal-100",
                    pathname.startsWith(item.href) ? "text-ink-900 border-ink-900" : "text-ink-900 border-transparent"
                  )}>
                    {item.label}
                    <ChevronDown size={13} className={cn("text-ink-900 transition-transform", openId === item.id && "rotate-180")} />
                  </button>
                  {openId === item.id && isGrouped && (
                    // Anchored under this item's own trigger (measured in the
                    // useLayoutEffect above), nudged left only as far as needed
                    // to stay on-screen — not pinned to the left edge regardless
                    // of trigger position. Keeping the panel close to the cursor
                    // is what keeps the hover gap small enough to cross reliably;
                    // see the comment on panelLeft's effect for why that matters.
                    <div
                      ref={panelRef}
                      className="fixed mt-0"
                      style={{ top: "var(--header-height, 88px)", left: panelLeft ?? 0 }}
                      onMouseEnter={() => openDropdown(item.id)}
                      onMouseLeave={closeDropdown}
                    >
                      <div className="bg-white rounded-xl shadow-card-hover border border-sand-300 overflow-hidden">
                        <GroupedMegaMenu children={item.children} />
                      </div>
                    </div>
                  )}
                  {openId === item.id && !isGrouped && (
                    <div
                      className={cn(
                        "absolute top-full start-0 mt-0 bg-white rounded-xl shadow-card-hover border border-sand-300 overflow-hidden",
                        !isCertifications && "w-72 py-2"
                      )}
                      onMouseEnter={() => openDropdown(item.id)}
                      onMouseLeave={closeDropdown}
                    >
                      {isCertifications ? (
                        <>
                          <CertificationsMegaMenu categories={certCategories} resourceLinks={item.children} />
                          <div className="mx-5 mb-4 pt-3 border-t border-sand-200">
                            <Link href={item.href} className="inline-block text-xs font-semibold text-ink-900 hover:text-ink-900 transition-colors">
                              {t("viewAll")} <span aria-hidden="true" className="inline-block rtl:-scale-x-100">→</span>
                            </Link>
                          </div>
                        </>
                      ) : (
                        <>
                          {item.children.map((child) => (
                            <Link
                              key={child.id}
                              href={child.href}
                              target={child.open_new_tab ? "_blank" : undefined}
                              rel={child.open_new_tab ? "noopener noreferrer" : undefined}
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-teal-100 transition-colors mx-1"
                            >
                              <div className="w-8 h-8 rounded-md bg-ink-900 text-white flex items-center justify-center flex-shrink-0 text-[9px] font-black">
                                {child.label.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="text-[13px] font-semibold text-ink-900 leading-tight truncate">{child.label}</div>
                            </Link>
                          ))}
                          <div className="mx-3 mt-1 pt-2 border-t border-sand-200">
                            <Link href={item.href} className="block text-xs font-semibold text-ink-900 py-2 hover:text-ink-900 transition-colors">
                              {t("viewAll")} <span aria-hidden="true" className="inline-block rtl:-scale-x-100">→</span>
                            </Link>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <Link
                  key={item.id}
                  href={item.href}
                  target={item.open_new_tab ? "_blank" : undefined}
                  rel={item.open_new_tab ? "noopener noreferrer" : undefined}
                  className={cn(
                    "px-4 py-2 text-[13.5px] font-bold transition-colors border-b-2 h-14 flex items-center hover:bg-teal-100",
                    pathname === item.href || pathname.startsWith(item.href + "/")
                      ? "text-ink-900 border-ink-900"
                      : "text-ink-900 border-transparent"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right side — bounded to the centered column, mirroring the TopBar's right-aligned cart/account */}
          <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:pe-4 xl:px-10 w-full min-w-0 flex items-center justify-end gap-1">
            <div className="hidden lg:flex items-center gap-1 min-w-0">
              {searchOpen ? (
                <div className="flex items-center border border-sand-300 rounded-lg overflow-hidden bg-white">
                  <input
                    autoFocus
                    type="text"
                    placeholder={t("search")}
                    className="w-44 ps-3 pe-2 py-1.5 text-sm text-ink-900 focus:outline-none"
                    onBlur={() => setSearchOpen(false)}
                  />
                  <button aria-label={t("closeSearch")} className="px-2 text-ink-900 hover:text-ink-900" onClick={() => setSearchOpen(false)}>
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button aria-label={t("openSearch")} onClick={() => setSearchOpen(true)}
                  className="p-2 flex-shrink-0 text-ink-900 hover:text-ink-900 hover:bg-teal-100 rounded-lg transition-colors">
                  <Search size={17} />
                </button>
              )}
              {headerButton && (
                <LocaleLink
                  href={headerButton.href}
                  {...(headerButton.external && { target: "_blank", rel: "noopener noreferrer" })}
                  className="ms-1 px-3 xl:px-5 py-2 bg-ink-900 hover:bg-ink-800 text-white text-[13px] font-semibold rounded-lg transition-colors truncate"
                >
                  {headerButton.label ?? t("getCertified")}
                </LocaleLink>
              )}
            </div>

            {/* Mobile hamburger */}
            <button aria-label={mobileOpen ? t("closeMenu") : t("openMenu")} onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden p-2 text-ink-900 hover:text-ink-900 hover:bg-teal-100 rounded-lg">
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
      {/* Mobile menu — a collapsed accordion of top-level sections (only one
          open at a time), not everything flattened and expanded at once.
          With ~50 certifications alone, showing every section's full content
          simultaneously made the menu so long that anything past
          Certifications was effectively unreachable without a long scroll —
          which is what actually made it look like "only Certifications"
          was there. */}
      {mobileOpen && (
        <div className="lg:hidden bg-white border-t border-sand-200 max-h-[calc(100vh-var(--header-height,88px))] overflow-y-auto">
          <div className="max-w-[1400px] mx-auto px-4 py-2">
            {navItems.map((item) => {
              const isCertifications = item.href === "/certifications";
              const hasContent = isCertifications ? certCategories.length > 0 : item.children.length > 0;
              const isOpen = mobileOpenId === item.id;
              const closeMenu = () => { setMobileOpen(false); setMobileOpenId(null); };

              if (!hasContent) {
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    target={item.open_new_tab ? "_blank" : undefined}
                    rel={item.open_new_tab ? "noopener noreferrer" : undefined}
                    onClick={closeMenu}
                    className="flex items-center justify-between px-3 py-3.5 text-[15px] font-bold text-ink-900 border-b border-sand-100 hover:bg-teal-100 transition-colors"
                  >
                    {item.label}
                  </Link>
                );
              }

              return (
                <div key={item.id} className="border-b border-sand-100">
                  <button
                    type="button"
                    onClick={() => setMobileOpenId(isOpen ? null : item.id)}
                    aria-expanded={isOpen}
                    className="w-full flex items-center justify-between px-3 py-3.5 text-[15px] font-bold text-ink-900 hover:bg-teal-100 transition-colors"
                  >
                    {item.label}
                    <ChevronDown size={16} className={cn("text-ink-900/60 transition-transform flex-shrink-0", isOpen && "rotate-180")} />
                  </button>

                  {isOpen && (
                    <div className="pb-3 space-y-0.5">
                      {isCertifications ? (
                        <>
                          {certCategories.map((group) => (
                            <div key={group.key} className="mb-1">
                              <p className="text-[10px] font-semibold text-slate-400 px-3 pt-1 pb-0.5">{t(group.labelKey)}</p>
                              {group.certs.map((cert) => (
                                <Link
                                  key={cert.id}
                                  href={`/certifications/${cert.slug}`}
                                  onClick={closeMenu}
                                  className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-teal-100 transition-colors"
                                >
                                  <span className="text-sm font-semibold text-ink-900">{cert.title}</span>
                                  {cert.status === "coming_soon" && (
                                    <span className="flex-shrink-0 text-[8.5px] font-bold px-1.5 py-0.5 rounded-full bg-teal-700 text-white">
                                      {t("comingSoon")}
                                    </span>
                                  )}
                                </Link>
                              ))}
                            </div>
                          ))}
                          {item.children.length > 0 && (
                            <>
                              <p className="text-[10px] font-semibold text-slate-400 px-3 pt-2 pb-0.5">{t("certResources")}</p>
                              {item.children.map((link) => (
                                <Link key={link.id} href={link.href} target={link.open_new_tab ? "_blank" : undefined}
                                  onClick={closeMenu}
                                  className="block px-3 py-2 text-sm font-medium text-ink-900/80 hover:bg-teal-100 hover:text-ink-900 rounded-lg transition-colors">
                                  {link.label}
                                </Link>
                              ))}
                            </>
                          )}
                          <Link href={item.href} onClick={closeMenu} className="block px-3 py-2 text-sm font-bold text-ink-900 hover:bg-teal-100 rounded-lg transition-colors">
                            {t("viewAll")} <span aria-hidden="true" className="inline-block rtl:-scale-x-100">→</span>
                          </Link>
                        </>
                      ) : item.children.some((c) => c.group_label) ? (
                        groupChildren(item.children).map((group) => (
                          <div key={group.label || "_"} className="mb-1">
                            {group.label && <p className="text-[10px] font-semibold text-slate-400 px-3 pt-1 pb-0.5">{group.label}</p>}
                            {group.children.map((child) => (
                              <Link key={child.id} href={child.href} target={child.open_new_tab ? "_blank" : undefined}
                                onClick={closeMenu}
                                className="block px-3 py-2 text-sm font-medium text-ink-900 hover:bg-teal-100 rounded-lg transition-colors">
                                {child.label}
                              </Link>
                            ))}
                          </div>
                        ))
                      ) : (
                        item.children.map((child) => (
                          <Link
                            key={child.id}
                            href={child.href}
                            target={child.open_new_tab ? "_blank" : undefined}
                            onClick={closeMenu}
                            className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-teal-100 transition-colors"
                          >
                            <div className="w-7 h-7 rounded-md bg-ink-900 text-white flex items-center justify-center text-[9px] font-black flex-shrink-0">
                              {child.label.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="text-sm font-semibold text-ink-900">{child.label}</div>
                          </Link>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {headerButton && (
              <div className="pt-3 pb-2">
                <LocaleLink
                  href={headerButton.href}
                  {...(headerButton.external && { target: "_blank", rel: "noopener noreferrer" })}
                  onClick={() => { setMobileOpen(false); setMobileOpenId(null); }}
                  className="block text-center py-3 bg-ink-900 text-white text-sm font-semibold rounded-lg hover:bg-ink-800 transition-colors"
                >
                  {headerButton.label ?? t("getCertified")}
                </LocaleLink>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
