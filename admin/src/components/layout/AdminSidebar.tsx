"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  LayoutDashboard, Users, Users2, BookOpen, Award, GraduationCap,
  ClipboardList, LogOut, Settings,
  Paintbrush, LayoutTemplate, Navigation, ChevronDown, PanelBottom, FileText, Rss, Tag, Wrench, CalendarDays, Key, CreditCard, BarChart3, ReceiptText, Mail, ListChecks, UserCheck, DollarSign, TrendingUp, ChevronsLeft, ChevronsRight, Presentation, Building2, Magnet, Palette, Package, PieChart, ShieldCheck, Landmark, ClipboardCheck, FileSearch, Activity,
  IdCard, Star, UploadCloud, BookMarked, Gift, Crown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";

// ── Tab keys ──────────────────────────────────────────────────────────────────
export const ADMIN_TAB_KEYS = [
  "dashboard", "applications", "exam_sessions",
  "users", "students", "professors", "blog", "pages", "leadership", "online_tools", "programs", "events", "leads",
  "sales", "payments", "prep_courses", "certificates", "design", "compliance", "settings", "membership_management",
] as const;

export type AdminTabKey = typeof ADMIN_TAB_KEYS[number];

export const ADMIN_TAB_META: Record<AdminTabKey, { label: string; description: string }> = {
  dashboard:     { label: "Overview",         description: "Dashboard stats & metrics" },
  applications:  { label: "Applications",     description: "Certification applications" },
  exam_sessions: { label: "Exam Sessions",    description: "Schedule & manage exams" },
  users:         { label: "Users",            description: "User management" },
  students:      { label: "Students",         description: "Full student profiles — courses, certificates, renewals, payments" },
  professors:    { label: "Professors",       description: "Professor roster, courses, invitations & recommendations" },
  blog:          { label: "Blog",             description: "Blog posts" },
  pages:         { label: "Pages",            description: "Static pages" },
  leadership:    { label: "Leadership",       description: "Leadership & Governance roster" },
  online_tools:  { label: "Online Tools",     description: "Online tools catalog" },
  programs:      { label: "Programs",         description: "Multi-course programs, curriculum, capstones & completion certificates" },
  events:        { label: "Events",           description: "Live training events, workshops & seminars" },
  leads:         { label: "Leads",            description: "Email leads captured from the blog subscribe popup" },
  sales:         { label: "Sales",            description: "Sales reps, commissions, promo codes, organizations" },
  payments:      { label: "Payments",         description: "Transactions & reports" },
  prep_courses:  { label: "Prep Courses",     description: "Course management" },
  certificates:  { label: "Certificates",     description: "Certifications & issued certificates" },
  design:        { label: "Design",           description: "Site design & templates" },
  compliance:    { label: "Compliance",       description: "Access reviews, data subject requests, status & incidents" },
  settings:      { label: "Site Settings",    description: "Site settings & API keys" },
  membership_management: { label: "Membership Management", description: "Membership plans, benefits, members, bulk assignment & reports" },
};

// ── Nav definitions ───────────────────────────────────────────────────────────

const NAV = [
  { href: "/dashboard",    label: "Overview",      icon: LayoutDashboard, exact: true, tab: "dashboard"     },
  { href: "/applications", label: "Applications",  icon: ClipboardList,               tab: "applications"   },
  { href: "/exam-sessions",label: "Exam Sessions", icon: CalendarDays,                tab: "exam_sessions"  },
  { href: "/users",        label: "Users",         icon: Users,                       tab: "users"          },
  { href: "/students",     label: "Students",      icon: GraduationCap,               tab: "students"       },
  { href: "/support-tickets", label: "Support Tickets", icon: Mail,                    tab: "students"       },
  { href: "/professors",   label: "Professors",    icon: Users2,                      tab: "professors"     },
  { href: "/blog",         label: "Blog",          icon: Rss,                         tab: "blog"           },
  { href: "/leads",        label: "Leads",         icon: Magnet,                      tab: "leads"          },
  { href: "/pages",        label: "Pages",         icon: FileText,                    tab: "pages"          },
  { href: "/leadership",   label: "Leadership",    icon: Landmark,                    tab: "leadership"     },
  { href: "/online-tools", label: "Online Tools",  icon: Wrench,                      tab: "online_tools"   },
  { href: "/events",       label: "Events",        icon: Presentation,                tab: "events"         },
];

const SALES_NAV = [
  { href: "/affiliates",    label: "Sales Reps",   icon: UserCheck  },
  { href: "/commissions",   label: "Commissions",  icon: DollarSign },
  { href: "/promo-codes",   label: "Promo Codes",  icon: Tag        },
  { href: "/organizations", label: "Organizations",icon: Building2  },
  { href: "/institutions",  label: "Institutions", icon: GraduationCap },
  { href: "/institution-applications", label: "Institution Applications", icon: ClipboardList },
  { href: "/seat-pricing",  label: "Seat Pricing", icon: Package        },
  { href: "/revenue",       label: "Revenue Share",icon: PieChart       },
  { href: "/audit-log",     label: "Audit Log",    icon: ListChecks     },
];

const PAYMENTS_NAV = [
  { href: "/payments",         label: "Transactions", icon: ReceiptText },
  { href: "/payments/reports", label: "Reports",      icon: BarChart3   },
];

const MEMBERSHIP_NAV = [
  { href: "/membership",             label: "Overview",      icon: LayoutDashboard },
  { href: "/membership/plans",       label: "Plans",         icon: CreditCard      },
  { href: "/membership/benefits",    label: "Benefits",      icon: Star            },
  { href: "/membership/members",     label: "Members",       icon: IdCard          },
  { href: "/membership/bulk-assign", label: "Bulk Assign",   icon: UploadCloud     },
  { href: "/membership/resources",   label: "Resources",     icon: BookMarked      },
  { href: "/membership/offers",      label: "Offers",        icon: Gift            },
  { href: "/membership/reports",     label: "Reports",       icon: BarChart3       },
];

const COMPLIANCE_NAV = [
  { href: "/compliance/access-review", label: "Access Review", icon: ClipboardCheck },
  { href: "/compliance/data-requests",  label: "Data Requests", icon: FileSearch     },
  { href: "/compliance/status",         label: "Status & Incidents", icon: Activity },
];

const SETTINGS_NAV = [
  { href: "/settings",          label: "General",  icon: Settings     },
  { href: "/settings/apis",     label: "APIs",     icon: Key          },
  { href: "/settings/currency", label: "Currency", icon: DollarSign   },
  { href: "/settings/security", label: "Security", icon: ShieldCheck  },
];

const COURSE_NAV = [
  { href: "/courses?tab=manage",      label: "Manage Courses", icon: BookOpen },
  { href: "/courses?tab=enrollments", label: "Enrollments",    icon: Users    },
];

const CERT_NAV = [
  { href: "/certifications", label: "Manage Certifications", icon: BookOpen },
  { href: "/certificates",   label: "Issued Certificates",   icon: Award    },
  { href: "/certificates/external-pdus", label: "External PDU Requests", icon: ListChecks },
];

const PROGRAMS_NAV = [
  { href: "/programs",             label: "Manage Programs",    icon: BookOpen },
  { href: "/programs/enrollments", label: "Program Enrollments",icon: Users    },
  { href: "/transcripts",          label: "Transcripts",        icon: FileText },
];

const DESIGN_NAV = [
  { href: "/design/blocks",              label: "Page Blocks",         icon: LayoutTemplate },
  { href: "/design/navigation",          label: "Navigation",          icon: Navigation     },
  { href: "/design/footer",              label: "Footer",              icon: PanelBottom    },
  { href: "/design/email-templates",     label: "Email Templates",     icon: Mail           },
  { href: "/design/certificate-template",label: "Certificate Template",icon: Palette        },
];

// ── Sidebar ───────────────────────────────────────────────────────────────────

export default function AdminSidebar({ mobileOpen = false, onCloseMobile }: { mobileOpen?: boolean; onCloseMobile?: () => void } = {}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, logout } = useAuthStore();

  const isSuperAdmin = user?.role === "super_admin";
  const adminTabs: string[] = user?.admin_tabs ?? [];

  function canAccess(tabKey: AdminTabKey) {
    if (isSuperAdmin) return true;
    return adminTabs.includes(tabKey);
  }

  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("adminSidebarCollapsed") === "true";
    }
    return false;
  });

  const [designOpen,   setDesignOpen]   = useState(pathname.startsWith("/design"));
  const [courseOpen,   setCourseOpen]   = useState(pathname.startsWith("/courses"));
  const [certOpen,     setCertOpen]     = useState(pathname.startsWith("/certificates") || pathname.startsWith("/certifications"));
  const [programsOpen, setProgramsOpen] = useState(pathname.startsWith("/programs"));
  const [settingsOpen, setSettingsOpen] = useState(pathname.startsWith("/settings"));
  const [complianceOpen, setComplianceOpen] = useState(pathname.startsWith("/compliance"));
  const [paymentsOpen, setPaymentsOpen] = useState(pathname.startsWith("/payments"));
  const [salesOpen,    setSalesOpen]    = useState(pathname.startsWith("/affiliates") || pathname.startsWith("/commissions") || pathname.startsWith("/promo-codes") || pathname.startsWith("/organizations") || pathname.startsWith("/institutions") || pathname.startsWith("/institution-applications") || pathname.startsWith("/seat-pricing") || pathname.startsWith("/revenue") || pathname.startsWith("/audit-log"));
  const [membershipOpen, setMembershipOpen] = useState(pathname.startsWith("/membership"));

  // Navigating should close the mobile drawer the same way clicking outside
  // it does — otherwise every link tap leaves it open over the new page.
  useEffect(() => {
    onCloseMobile?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("adminSidebarCollapsed", String(next));
  }

  async function handleLogout() {
    await logout();
    router.push("/login");
  }

  function isActive(href: string, exact = false) {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(href + "/");
  }

  function isProgramsTabActive(href: string) {
    if (href === "/programs/enrollments") return pathname.startsWith("/programs/enrollments");
    return pathname === "/programs" || (pathname.startsWith("/programs/") && !pathname.startsWith("/programs/enrollments"));
  }

  function isCourseTabActive(href: string) {
    if (!pathname.startsWith("/courses")) return false;
    const tab = href.includes("?tab=") ? href.split("?tab=")[1] : "manage";
    const currentTab = searchParams.get("tab") || "manage";
    return currentTab === tab;
  }

  const designActive = pathname.startsWith("/design");

  const linkCls = (active: boolean) => cn(
    "flex items-center gap-3 rounded-xl text-sm font-medium transition-colors",
    collapsed ? "justify-center px-0 py-2.5 w-full" : "px-3 py-2.5",
    active ? "bg-gold-500/20 text-gold-300" : "text-navy-300 hover:bg-navy-800 hover:text-white"
  );

  const subLinkCls = (active: boolean) => cn(
    "flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-colors",
    active ? "bg-gold-500/20 text-gold-300" : "text-navy-400 hover:bg-navy-800 hover:text-white"
  );

  const groupBtnCls = (active: boolean) => cn(
    "flex items-center rounded-xl text-sm font-medium transition-colors w-full",
    collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-3 py-2.5",
    active ? "bg-gold-500/20 text-gold-300" : "text-navy-300 hover:bg-navy-800 hover:text-white"
  );

  return (
    <>
      {/* Mobile backdrop — tapping it closes the drawer, same as navigating */}
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/40 z-30 md:hidden"
          aria-hidden="true"
        />
      )}
      <aside className={cn(
        "flex flex-col h-screen bg-navy-900 flex-shrink-0 transition-all duration-200 overflow-hidden",
        "fixed inset-y-0 left-0 z-40 md:static md:sticky md:top-0",
        mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
        collapsed ? "md:w-[64px] w-[240px]" : "w-[240px]"
      )}>
      {/* Header */}
      <div className={cn(
        "h-16 flex items-center border-b border-navy-700/50 flex-shrink-0",
        collapsed ? "justify-center px-0" : "px-5"
      )}>
        {collapsed ? (
          <button onClick={toggleCollapsed} title="Expand sidebar" className="p-1.5 rounded-lg hover:bg-navy-800 transition-colors">
            <img src="/paii.logo.png" alt="PAII" className="h-6 w-auto object-contain" style={{ filter: "brightness(0) invert(1)" }} />
          </button>
        ) : (
          <div className="flex items-center justify-between w-full min-w-0">
            <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
              <img src="/paii.logo.png" alt="PAII" className="h-6 w-auto object-contain flex-shrink-0" style={{ filter: "brightness(0) invert(1)" }} />
              <div className="text-[9px] text-gold-400 uppercase tracking-widest truncate">Admin Portal</div>
            </Link>
            <button
              onClick={toggleCollapsed}
              title="Collapse sidebar"
              className="ml-2 flex-shrink-0 p-1.5 rounded-lg text-navy-400 hover:text-white hover:bg-navy-800 transition-colors"
            >
              <ChevronsLeft size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto overflow-x-hidden">
        {NAV.filter(({ tab }) => canAccess(tab as AdminTabKey)).map(({ href, label, icon: Icon, exact }) => (
          <Link key={href} href={href} title={collapsed ? label : undefined} className={linkCls(isActive(href, exact))}>
            <Icon size={17} className="flex-shrink-0" />
            {!collapsed && label}
          </Link>
        ))}

        {/* Sales */}
        {canAccess("sales") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setSalesOpen(!salesOpen)}
              title={collapsed ? "Sales" : undefined}
              className={groupBtnCls(pathname.startsWith("/affiliates") || pathname.startsWith("/commissions") || pathname.startsWith("/promo-codes") || pathname.startsWith("/organizations") || pathname.startsWith("/institutions") || pathname.startsWith("/institution-applications") || pathname.startsWith("/seat-pricing") || pathname.startsWith("/revenue") || pathname.startsWith("/audit-log"))}
            >
              <TrendingUp size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Sales</span><ChevronDown size={14} className={cn("transition-transform", salesOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && salesOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {SALES_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(isActive(href))}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Membership Management */}
        {canAccess("membership_management") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setMembershipOpen(!membershipOpen)}
              title={collapsed ? "Membership Management" : undefined}
              className={groupBtnCls(pathname.startsWith("/membership"))}
            >
              <Crown size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Membership Management</span><ChevronDown size={14} className={cn("transition-transform", membershipOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && membershipOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {MEMBERSHIP_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(isActive(href, href === "/membership"))}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Payments */}
        {canAccess("payments") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setPaymentsOpen(!paymentsOpen)}
              title={collapsed ? "Payments" : undefined}
              className={groupBtnCls(pathname.startsWith("/payments"))}
            >
              <CreditCard size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Payments</span><ChevronDown size={14} className={cn("transition-transform", paymentsOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && paymentsOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {PAYMENTS_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(pathname === href)}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Compliance */}
        {canAccess("compliance") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setComplianceOpen(!complianceOpen)}
              title={collapsed ? "Compliance" : undefined}
              className={groupBtnCls(pathname.startsWith("/compliance"))}
            >
              <ClipboardCheck size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Compliance</span><ChevronDown size={14} className={cn("transition-transform", complianceOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && complianceOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {COMPLIANCE_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(pathname === href)}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Site Settings */}
        {canAccess("settings") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setSettingsOpen(!settingsOpen)}
              title={collapsed ? "Site Settings" : undefined}
              className={groupBtnCls(pathname.startsWith("/settings"))}
            >
              <Settings size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Site Settings</span><ChevronDown size={14} className={cn("transition-transform", settingsOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && settingsOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {SETTINGS_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(pathname === href)}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Prep Courses */}
        {canAccess("prep_courses") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setCourseOpen(!courseOpen)}
              title={collapsed ? "Prep Courses" : undefined}
              className={groupBtnCls(pathname.startsWith("/courses"))}
            >
              <BookOpen size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Prep Courses</span><ChevronDown size={14} className={cn("transition-transform", courseOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && courseOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {COURSE_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(isCourseTabActive(href))}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Certificates */}
        {canAccess("certificates") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setCertOpen(!certOpen)}
              title={collapsed ? "Certificates" : undefined}
              className={groupBtnCls(pathname.startsWith("/certificates") || pathname.startsWith("/design/certifications"))}
            >
              <Award size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Certificates</span><ChevronDown size={14} className={cn("transition-transform", certOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && certOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {CERT_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(isActive(href))}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Programs */}
        {canAccess("programs") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setProgramsOpen(!programsOpen)}
              title={collapsed ? "Programs" : undefined}
              className={groupBtnCls(pathname.startsWith("/programs") || pathname.startsWith("/transcripts"))}
            >
              <GraduationCap size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Programs</span><ChevronDown size={14} className={cn("transition-transform", programsOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && programsOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {PROGRAMS_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(isProgramsTabActive(href))}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Design */}
        {canAccess("design") && (
          <div>
            <button
              onClick={collapsed ? toggleCollapsed : () => setDesignOpen(!designOpen)}
              title={collapsed ? "Design" : undefined}
              className={groupBtnCls(designActive)}
            >
              <Paintbrush size={17} className="flex-shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Design</span><ChevronDown size={14} className={cn("transition-transform", designOpen && "rotate-180")} /></>}
            </button>
            {!collapsed && designOpen && (
              <div className="ml-3 mt-1 space-y-0.5 pl-3 border-l border-navy-700/50">
                {DESIGN_NAV.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={subLinkCls(isActive(href))}>
                    <Icon size={14} />{label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Footer */}
      <div className={cn("p-3 border-t border-navy-700/50 flex-shrink-0", collapsed && "flex flex-col items-center gap-1")}>
        {user && !collapsed && (
          <div className="px-3 py-2 mb-2">
            <div className="text-xs font-semibold text-white truncate">
              {user.profile?.first_name} {user.profile?.last_name}
            </div>
            <div className="text-[10px] text-gold-400 uppercase tracking-widest">{user.role.replace("_", " ")}</div>
          </div>
        )}
        <button
          onClick={handleLogout}
          title={collapsed ? "Sign Out" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-xl text-sm font-medium text-red-400 hover:bg-red-900/20 hover:text-red-300 transition-colors w-full",
            collapsed ? "justify-center px-0 py-2.5" : "px-3 py-2.5"
          )}
        >
          <LogOut size={17} />
          {!collapsed && "Sign Out"}
        </button>
      </div>
      </aside>
    </>
  );
}
