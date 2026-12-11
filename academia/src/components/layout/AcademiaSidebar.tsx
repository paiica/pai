"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard, Users2, UserPlus, GraduationCap, BookOpen, Settings, LogOut, ChevronLeft, ChevronRight, Menu, X, CreditCard, CalendarRange, UsersRound, History, ChevronsUpDown, BarChart3, Ticket,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";

// `paths` scopes a nav item to one partnership path — omitted means it's
// relevant regardless of which path(s) an institution has enabled. An
// Access-Pass-only institution never authored anything of its own, so
// Staff/Courses/Terms/Cohorts/Analytics (all about running your own
// program) don't apply; a Partnership-only one never bought seats, so
// Access Pass doesn't apply either.
const NAV: { href: string; label: string; icon: any; paths?: ("partnership" | "access_pass")[] }[] = [
  { href: "/dashboard",    label: "Dashboard",    icon: LayoutDashboard },
  { href: "/staff",        label: "Staff",        icon: Users2          },
  { href: "/students",     label: "Students",     icon: GraduationCap  },
  { href: "/courses",      label: "Courses",      icon: BookOpen,       paths: ["partnership"] },
  { href: "/terms",        label: "Terms",        icon: CalendarRange,  paths: ["partnership"] },
  { href: "/cohorts",      label: "Cohorts",      icon: UsersRound,     paths: ["partnership"] },
  { href: "/access-pass",  label: "Access Pass",  icon: Ticket,         paths: ["access_pass"] },
  { href: "/analytics",    label: "Analytics",    icon: BarChart3,      paths: ["partnership"] },
  { href: "/activity",     label: "Activity",     icon: History         },
  { href: "/billing",      label: "Billing",      icon: CreditCard,     paths: ["partnership"] },
  { href: "/settings",     label: "Settings",     icon: Settings         },
];

export default function AcademiaSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { memberships, currentInstitutionId, setCurrentInstitution, logout } = useAuthStore();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const current = memberships.find((m) => m.institution.id === currentInstitutionId) ?? memberships[0];
  const hasPartnership = current?.institution.has_partnership ?? true;
  const hasAccessPass = current?.institution.has_access_pass ?? false;
  const visibleNav = NAV.filter(({ paths }) => !paths || (paths.includes("partnership") && hasPartnership) || (paths.includes("access_pass") && hasAccessPass));

  function switchInstitution(institutionId: string) {
    setCurrentInstitution(institutionId);
    setSwitcherOpen(false);
    router.push("/dashboard");
  }

  async function handleLogout() {
    await logout();
    router.push("/login");
  }

  function isActive(href: string) {
    return pathname === href || pathname.startsWith(href + "/");
  }

  return (
    <>
      <button
        onClick={() => setMobileOpen(true)}
        aria-label="Open menu"
        className="lg:hidden fixed top-3 left-3 z-30 p-2 rounded-lg bg-navy-900 text-white shadow-lg"
      >
        <Menu size={20} />
      </button>

      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className={cn(
        "flex flex-col h-screen bg-navy-900 transition-all duration-300",
        "fixed inset-y-0 left-0 z-50 w-[240px]",
        "lg:sticky lg:top-0 lg:translate-x-0 lg:z-auto",
        mobileOpen ? "translate-x-0" : "-translate-x-full",
        collapsed ? "lg:w-[68px]" : "lg:w-[240px]"
      )}>
        <div className={cn("h-16 flex items-center border-b border-navy-700/50", collapsed ? "lg:justify-center lg:px-2 px-4" : "px-4")}>
          <div className={cn("flex items-center gap-2 min-w-0", collapsed && "lg:hidden")}>
            <img src="/paii.logo.png" alt="PAII" className="h-6 w-auto object-contain flex-shrink-0" style={{ filter: "brightness(0) invert(1)" }} />
            <div className="text-[9px] text-gold-400 uppercase tracking-widest truncate">Academic Cloud</div>
          </div>
          <button
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn("hidden lg:block text-navy-400 hover:text-white hover:bg-navy-800 transition-colors p-1.5 rounded-lg flex-shrink-0", !collapsed && "ml-auto")}
          >
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
          <button
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
            className="lg:hidden ml-auto text-navy-400 hover:text-white hover:bg-navy-800 transition-colors p-1.5 rounded-lg flex-shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
          {visibleNav.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? label : undefined}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors",
                collapsed && "lg:justify-center",
                isActive(href)
                  ? "bg-gold-500/20 text-gold-300"
                  : "text-navy-300 hover:bg-navy-800 hover:text-white"
              )}
            >
              <Icon size={17} className="flex-shrink-0" />
              <span className={cn(collapsed && "lg:hidden")}>{label}</span>
            </Link>
          ))}
        </nav>

        <div className="p-2 border-t border-navy-700/50">
          {current && memberships.length > 1 ? (
            <div className={cn("relative mb-1", collapsed && "lg:hidden")}>
              <button
                onClick={() => setSwitcherOpen((v) => !v)}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-navy-800 transition-colors text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">{current.institution.name}</div>
                  <div className="text-[9px] text-gold-400 uppercase tracking-widest truncate">{current.role}</div>
                </div>
                <ChevronsUpDown size={13} className="text-navy-400 shrink-0" />
              </button>
              {switcherOpen && (
                <div className="absolute bottom-full left-0 right-0 mb-1 bg-navy-800 rounded-xl border border-navy-700 shadow-xl overflow-hidden max-h-64 overflow-y-auto">
                  {memberships.map((m) => (
                    <button
                      key={m.institution.id}
                      onClick={() => switchInstitution(m.institution.id)}
                      className={cn(
                        "w-full text-left px-3 py-2.5 hover:bg-navy-700 transition-colors",
                        m.institution.id === currentInstitutionId ? "text-gold-300" : "text-navy-200"
                      )}
                    >
                      <div className={cn("text-xs truncate", m.institution.id === currentInstitutionId && "font-semibold")}>{m.institution.name}</div>
                      {/* Switching institutions can silently reshuffle the whole
                          nav (Courses/Billing vs. Access Pass) — naming each
                          one's path(s) here means that's never a surprise. */}
                      <div className="flex items-center gap-1 mt-1">
                        {m.institution.has_partnership && <span className="text-[8px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-navy-600 text-navy-200">Partnership</span>}
                        {m.institution.has_access_pass && <span className="text-[8px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-teal-900/50 text-teal-300">Access Pass</span>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : current && (
            <div className={cn("px-3 py-2 mb-1", collapsed && "lg:hidden")}>
              <div className="text-xs font-semibold text-white truncate">{current.institution.name}</div>
              <div className="text-[9px] text-gold-400 uppercase tracking-widest truncate">{current.role}</div>
            </div>
          )}
          <button
            onClick={handleLogout}
            title={collapsed ? "Sign Out" : undefined}
            className={cn(
              "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-400 hover:bg-red-900/20 hover:text-red-300 transition-colors w-full",
              collapsed && "lg:justify-center"
            )}
          >
            <LogOut size={16} className="flex-shrink-0" />
            <span className={cn(collapsed && "lg:hidden")}>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
