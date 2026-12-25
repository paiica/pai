"use client";

import { Fragment, useState, useEffect, useRef, useId } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Users, Search, Download, MoreHorizontal, Shield, Ban, KeyRound,
  Trash2, Check, ChevronLeft, ChevronRight, Loader2, UserCheck, X,
  ShieldCheck, UserPlus, Lock, ChevronDown, MapPin, Briefcase, GraduationCap,
  Eye, FileText,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { ADMIN_TAB_KEYS, ADMIN_TAB_META } from "@/components/layout/AdminSidebar";

// ── Config ────────────────────────────────────────────────────────────────────

const ROLES = ["student", "professor", "admin", "super_admin", "sales_rep", "org_admin"] as const;
type RoleKey = typeof ROLES[number];

const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super Admin",
  admin:       "Admin",
  professor:   "Professor",
  student:     "Student",
  sales_rep:   "Sales Rep",
  org_admin:   "Org Admin",
};

const ROLE_COLORS: Record<string, string> = {
  super_admin: "bg-red-100 text-red-700",
  admin:       "bg-purple-100 text-purple-700",
  professor:   "bg-blue-100 text-blue-700",
  student:     "bg-slate-100 text-slate-600",
  sales_rep:   "bg-teal-100 text-teal-700",
  org_admin:   "bg-indigo-100 text-indigo-700",
};

type AddressEntry = { id?: string; label?: string; line1?: string; line2?: string; city?: string; state?: string; zip?: string; country?: string };
type EducationEntry = { institution?: string; degree?: string; field?: string; start_year?: string; end_year?: string };
type ExperienceEntry = { title?: string; company?: string; location?: string; start_date?: string; end_date?: string; is_current?: boolean; description?: string };

interface User {
  id: string;
  email: string;
  role: string;
  is_active: boolean;
  email_verified: boolean;
  created_at: string;
  last_login_at: string | null;
  first_name: string | null;
  last_name: string | null;
  pai_id: string | null;
  phone: string | null;
  country: string | null;
  date_of_birth: string | null;
  has_affiliate: boolean;
  industry: string | null;
  job_title: string | null;
  company: string | null;
  university: string | null;
  degree_program: string | null;
  addresses: AddressEntry[] | null;
  education_entries: EducationEntry[] | null;
  experience_entries: ExperienceEntry[] | null;
  can_view_exam_answers?: boolean;
  organization_admin_org_id?: string | null;
  enrolled_via_organization?: string | null;
  previously_organization_id?: string | null;
  previously_organization_name?: string | null;
}

const LIMIT = 25;
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

function fullName(u: User) {
  const n = `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim();
  return n || u.email;
}

function initial(u: User) {
  return (u.first_name || u.email).charAt(0).toUpperCase();
}

// Routes to whichever existing admin detail page is actually shaped for this
// role, rather than dumping every row into the student-specific page.
// admin/super_admin have no profile view — these are internal staff accounts.
function profileHref(u: User): string | null {
  if (u.role === "student") return `/students/${u.id}`;
  if (u.role === "professor") return `/professors/${u.id}`;
  if (u.role === "sales_rep" || u.has_affiliate) return `/affiliates/${u.id}`;
  if (u.role === "org_admin" && u.organization_admin_org_id) return `/organizations/${u.organization_admin_org_id}`;
  return null;
}

function primaryAddress(u: User): AddressEntry | null {
  return Array.isArray(u.addresses) && u.addresses.length > 0 ? u.addresses[0] : null;
}

function formatFullAddress(u: User): string {
  const a = primaryAddress(u);
  if (!a) return "No address on file.";
  return [a.line1, a.line2, a.city, a.state, a.zip, a.country].filter(Boolean).join(", ") || "No address on file.";
}

function educationSummary(u: User): string {
  const entries = Array.isArray(u.education_entries) ? u.education_entries : [];
  const first = entries[0];
  const institution = u.university || first?.institution;
  const degree = u.degree_program || first?.degree;
  if (!institution && !degree) return "—";
  return [institution, degree].filter(Boolean).join(" — ");
}

function jobSummary(u: User): string {
  const entries = Array.isArray(u.experience_entries) ? u.experience_entries : [];
  return u.job_title || entries[0]?.title || "—";
}

// Three-state checkbox (supports indeterminate)
function Checkbox({ checked, indeterminate, onChange, className = "" }: {
  checked: boolean; indeterminate?: boolean; onChange: () => void; className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className={`w-4 h-4 rounded border-slate-300 text-navy-700 accent-navy-700 cursor-pointer ${className}`}
    />
  );
}

// ── Tab Permission Picker ─────────────────────────────────────────────────────

function TabPermissionPicker({ value, onChange }: {
  value: string[];
  onChange: (tabs: string[]) => void;
}) {
  function toggle(key: string) {
    onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  }
  function selectAll() { onChange([...ADMIN_TAB_KEYS]); }
  function clearAll() { onChange([]); }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-slate-500">Select which sections this admin can access</p>
        <div className="flex gap-2">
          <button type="button" onClick={selectAll} className="text-xs text-navy-600 hover:underline">All</button>
          <span className="text-xs text-slate-300">|</span>
          <button type="button" onClick={clearAll} className="text-xs text-slate-500 hover:underline">None</button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
        {ADMIN_TAB_KEYS.map((key) => {
          const meta = ADMIN_TAB_META[key];
          const selected = value.includes(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => toggle(key)}
              className={`flex items-start gap-2.5 p-2.5 rounded-xl border-2 text-left transition-all ${
                selected ? "border-navy-700 bg-navy-50" : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <div className={`w-4 h-4 rounded shrink-0 mt-0.5 flex items-center justify-center border-2 ${
                selected ? "border-navy-700 bg-navy-700" : "border-slate-300"
              }`}>
                {selected && <Check size={10} className="text-white" />}
              </div>
              <div className="min-w-0">
                <div className={`text-xs font-semibold truncate ${selected ? "text-navy-900" : "text-slate-700"}`}>
                  {meta.label}
                </div>
                <div className="text-[10px] text-slate-400 truncate">{meta.description}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Action-level permissions (e.g. "can grant exam exemptions") are stored in
// the same AdminPermission.tabs[] array as the page-level entries above, but
// rendered as a visually separate group — these don't correspond to a
// sidebar section, so they don't belong in ADMIN_TAB_KEYS/TabPermissionPicker.
const GRANULAR_PERMISSIONS = [
  { key: "certification_exemptions", label: "Certification Exemptions", description: "Grant/revoke exam exemptions, waive certification fees, mark payments paid" },
] as const;

function GranularPermissionPicker({ value, onChange }: {
  value: string[];
  onChange: (tabs: string[]) => void;
}) {
  function toggle(key: string) {
    onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  }

  return (
    <div className="mt-4 pt-4 border-t border-slate-100">
      <p className="text-xs text-slate-500 mb-3">Additional permissions</p>
      <div className="space-y-2">
        {GRANULAR_PERMISSIONS.map((perm) => {
          const selected = value.includes(perm.key);
          return (
            <button
              key={perm.key}
              type="button"
              onClick={() => toggle(perm.key)}
              className={`flex items-start gap-2.5 p-2.5 rounded-xl border-2 text-left transition-all w-full ${
                selected ? "border-navy-700 bg-navy-50" : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <div className={`w-4 h-4 rounded shrink-0 mt-0.5 flex items-center justify-center border-2 ${
                selected ? "border-navy-700 bg-navy-700" : "border-slate-300"
              }`}>
                {selected && <Check size={10} className="text-white" />}
              </div>
              <div className="min-w-0">
                <div className={`text-xs font-semibold ${selected ? "text-navy-900" : "text-slate-700"}`}>{perm.label}</div>
                <div className="text-[10px] text-slate-400">{perm.description}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function UsersPage() {
  const fieldId = useId();
  const { accessToken, user: currentUser } = useAuthStore();
  const isSuperAdmin = currentUser?.role === "super_admin";

  // Row expansion (full address / education / experience detail)
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Filters & pagination
  const [q, setQ]                 = useState("");
  const [debouncedQ, setDQ]       = useState("");
  const [roleFilter, setRole]     = useState("");
  const [statusFilter, setStatus] = useState("");
  const [page, setPage]           = useState(1);

  // Per-row actions
  const [openMenu, setOpenMenu]         = useState<string | null>(null);
  const [roleModal, setRoleModal]       = useState<User | null>(null);
  const [newRole, setNewRole]           = useState<string>("");
  const [newAffiliate, setNewAffiliate] = useState<boolean>(false);
  const [newExamAnswerAccess, setNewExamAnswerAccess] = useState<boolean>(false);
  const [newOrganizationId, setNewOrganizationId] = useState<string>("");
  const [deleteModal, setDeleteModal]   = useState<User | null>(null);
  const [acting, setActing]             = useState(false);
  const [exporting, setExporting]     = useState(false);
  const [reportDownloadingId, setReportDownloadingId] = useState<string | null>(null);

  // Bulk selection
  const [selectedIds, setSelectedIds]     = useState<Set<string>>(new Set());
  const [bulkRoleModal, setBulkRoleModal]     = useState(false);
  const [bulkDeleteModal, setBulkDeleteModal] = useState(false);
  const [bulkRole, setBulkRole]               = useState<string>("");
  const [bulkAffiliate, setBulkAffiliate]     = useState(false);
  const [bulkActing, setBulkActing]           = useState(false);

  // Permissions modal
  const [permissionsModal, setPermissionsModal] = useState<User | null>(null);
  const [permTabs, setPermTabs]                 = useState<string[]>([]);
  const [permLoading, setPermLoading]           = useState(false);
  const [permSaving, setPermSaving]             = useState(false);

  // Invite admin modal
  const [inviteModal, setInviteModal]   = useState(false);
  const [inviteEmail, setInviteEmail]   = useState("");
  const [inviteFirst, setInviteFirst]   = useState("");
  const [inviteLast, setInviteLast]     = useState("");
  const [inviteTabs, setInviteTabs]     = useState<string[]>([]);
  const [inviting, setInviting]         = useState(false);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => { setDQ(q); setPage(1); }, 400);
    return () => clearTimeout(t);
  }, [q]);

  // Reset page on filter change
  useEffect(() => { setPage(1); }, [roleFilter, statusFilter]);

  // Clear selection on any filter/page change
  useEffect(() => { setSelectedIds(new Set()); }, [page, roleFilter, statusFilter, debouncedQ]);

  // Close row menu when clicking outside — uses data-menu attribute to detect inside clicks
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!(e.target as Element).closest("[data-menu]")) setOpenMenu(null);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Close whichever modal is open on Escape
  useEffect(() => {
    if (!roleModal && !bulkRoleModal && !deleteModal && !bulkDeleteModal && !permissionsModal && !inviteModal) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (roleModal) setRoleModal(null);
      if (bulkRoleModal) setBulkRoleModal(false);
      if (deleteModal) setDeleteModal(null);
      if (bulkDeleteModal) setBulkDeleteModal(false);
      if (permissionsModal) setPermissionsModal(null);
      if (inviteModal) setInviteModal(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [roleModal, bulkRoleModal, deleteModal, bulkDeleteModal, permissionsModal, inviteModal]);

  const qs = new URLSearchParams({ limit: String(LIMIT), page: String(page) });
  if (debouncedQ)  qs.set("q", debouncedQ);
  if (roleFilter)  qs.set("role", roleFilter);
  if (statusFilter) qs.set("status", statusFilter);

  const { data, mutate, isLoading } = useSWR(
    accessToken ? [`/users?${qs}`, accessToken] : null,
    ([url, t]) => api.get<any>(url, t),
  );

  const users: User[] = (data as any)?.data?.data ?? [];
  const meta          = (data as any)?.data?.meta ?? { total: 0, totalPages: 1 };

  const { data: orgsRaw } = useSWR(
    accessToken ? ["/admin/organizations", accessToken] : null,
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r)
  );
  const organizations: { id: string; name: string }[] = Array.isArray(orgsRaw) ? orgsRaw : [];

  // Bulk selection computed
  const allSelected  = users.length > 0 && users.every((u) => selectedIds.has(u.id));
  const someSelected = !allSelected && users.some((u) => selectedIds.has(u.id));
  const selectedCount = selectedIds.size;

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        users.forEach((u) => next.delete(u.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => new Set([...prev, ...users.map((u) => u.id)]));
    }
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  // ── Export ─────────────────────────────────────────────────────────────────
  async function handleExport() {
    setExporting(true);
    try {
      const exportQs = new URLSearchParams();
      if (debouncedQ)  exportQs.set("q", debouncedQ);
      if (roleFilter)  exportQs.set("role", roleFilter);
      if (statusFilter) exportQs.set("status", statusFilter);
      const res = await fetch(`${API_BASE}/users/export?${exportQs}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      a.download = `users-${new Date().toISOString().split("T")[0]}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Export failed");
    } finally {
      setExporting(false);
    }
  }

  async function downloadReport(u: User) {
    setReportDownloadingId(u.id);
    try {
      const res = await fetch(`${API_BASE}/admin/users/${u.id}/report`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Report generation failed");
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match?.[1] || `paii-user-report-${u.id}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Report generation failed");
    } finally {
      setReportDownloadingId(null);
      setOpenMenu(null);
    }
  }

  // ── Single-user actions ────────────────────────────────────────────────────
  async function handleRoleChange() {
    if (!roleModal || !newRole) return;
    setActing(true);
    try {
      await api.patch(`/users/${roleModal.id}/role`, { role: newRole, affiliate_access: newAffiliate, can_view_exam_answers: newExamAnswerAccess, organization_id: newOrganizationId || undefined }, accessToken!);
      toast.success("Role updated");
      setRoleModal(null);
      mutate();
    } catch (e: any) { toast.error(e.message ?? "Failed"); }
    finally { setActing(false); }
  }

  async function toggleActive(u: User) {
    setActing(true); setOpenMenu(null);
    try {
      await api.patch(`/users/${u.id}/${u.is_active ? "deactivate" : "activate"}`, {}, accessToken!);
      toast.success(u.is_active ? "Access disabled" : "Access enabled");
      mutate();
    } catch (e: any) { toast.error(e.message ?? "Failed"); }
    finally { setActing(false); }
  }

  async function requireReset(u: User) {
    setOpenMenu(null); setActing(true);
    try {
      await api.post(`/users/${u.id}/require-password-reset`, {}, accessToken!);
      toast.success(`Reset email sent to ${u.email}`);
    } catch (e: any) { toast.error(e.message ?? "Failed"); }
    finally { setActing(false); }
  }

  async function handleDelete() {
    if (!deleteModal) return;
    setActing(true);
    try {
      await api.delete(`/users/${deleteModal.id}`, accessToken!);
      toast.success("User deleted");
      setDeleteModal(null);
      mutate();
    } catch (e: any) { toast.error(e.message ?? "Cannot delete — user may have enrollments or certificates"); }
    finally { setActing(false); }
  }

  // ── Bulk actions ───────────────────────────────────────────────────────────
  async function bulkActivate() {
    setBulkActing(true);
    try {
      const r = await api.patch<any>("/users/bulk/activate", { ids: [...selectedIds] }, accessToken!);
      toast.success(`${(r as any)?.data?.updated ?? selectedCount} users enabled`);
      setSelectedIds(new Set()); mutate();
    } catch (e: any) { toast.error(e.message ?? "Failed"); }
    finally { setBulkActing(false); }
  }

  async function bulkDeactivate() {
    setBulkActing(true);
    try {
      const r = await api.patch<any>("/users/bulk/deactivate", { ids: [...selectedIds] }, accessToken!);
      toast.success(`${(r as any)?.data?.updated ?? selectedCount} users disabled`);
      setSelectedIds(new Set()); mutate();
    } catch (e: any) { toast.error(e.message ?? "Failed"); }
    finally { setBulkActing(false); }
  }

  async function bulkReset() {
    setBulkActing(true);
    try {
      const r = await api.post<any>("/users/bulk/require-password-reset", { ids: [...selectedIds] }, accessToken!);
      toast.success(`Reset emails sent to ${(r as any)?.data?.sent ?? selectedCount} users`);
      setSelectedIds(new Set());
    } catch (e: any) { toast.error(e.message ?? "Failed"); }
    finally { setBulkActing(false); }
  }

  async function handleBulkRoleChange() {
    if (!bulkRole) return;
    setBulkActing(true);
    try {
      const r = await api.patch<any>("/users/bulk/role", { ids: [...selectedIds], role: bulkRole, affiliate_access: bulkAffiliate }, accessToken!);
      toast.success(`Role updated for ${(r as any)?.data?.updated ?? selectedCount} users`);
      setBulkRoleModal(false); setSelectedIds(new Set()); mutate();
    } catch (e: any) { toast.error(e.message ?? "Failed"); }
    finally { setBulkActing(false); }
  }

  async function handleBulkDelete() {
    setBulkActing(true);
    try {
      const r = await api.delete<any>("/users/bulk", accessToken!, { ids: [...selectedIds] });
      toast.success(`${(r as any)?.data?.deleted ?? selectedCount} users deleted`);
      setBulkDeleteModal(false); setSelectedIds(new Set()); mutate();
    } catch (e: any) { toast.error(e.message ?? "Some users could not be deleted — they may have enrollments"); }
    finally { setBulkActing(false); }
  }

  // ── Permissions modal ──────────────────────────────────────────────────────
  async function openPermissions(u: User) {
    setOpenMenu(null);
    setPermissionsModal(u);
    setPermTabs([]);
    setPermLoading(true);
    try {
      const r = await api.get<any>(`/users/${u.id}/admin-permissions`, accessToken!);
      setPermTabs((r as any)?.data?.tabs ?? []);
    } catch { toast.error("Could not load permissions"); }
    finally { setPermLoading(false); }
  }

  async function savePermissions() {
    if (!permissionsModal) return;
    setPermSaving(true);
    try {
      await api.put(`/users/${permissionsModal.id}/admin-permissions`, { tabs: permTabs }, accessToken!);
      toast.success("Permissions saved");
      setPermissionsModal(null);
    } catch (e: any) { toast.error(e.message ?? "Failed to save permissions"); }
    finally { setPermSaving(false); }
  }

  // ── Invite admin modal ─────────────────────────────────────────────────────
  function openInvite() {
    setInviteEmail(""); setInviteFirst(""); setInviteLast(""); setInviteTabs([]);
    setInviteModal(true);
  }

  async function handleInviteAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteEmail.trim() || !inviteFirst.trim() || !inviteLast.trim()) {
      toast.error("Please fill in all fields");
      return;
    }
    setInviting(true);
    try {
      await api.post("/users/invite-admin", {
        email: inviteEmail.trim(),
        first_name: inviteFirst.trim(),
        last_name: inviteLast.trim(),
        tabs: inviteTabs,
      }, accessToken!);
      toast.success("Admin invited — password setup email sent");
      setInviteModal(false);
      mutate();
    } catch (e: any) { toast.error(e.message ?? "Failed to invite admin"); }
    finally { setInviting(false); }
  }

  return (
    <div className="p-6 lg:p-8 max-w-[1400px]">

      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-6 flex-wrap">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Users</h1>
          <p className="text-slate-500 text-sm mt-0.5">{meta.total} accounts in the system</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isSuperAdmin && (
            <button onClick={openInvite} className="btn-primary">
              <UserPlus size={15} />
              Invite Admin
            </button>
          )}
          <button onClick={handleExport} disabled={exporting} className="btn-outline disabled:opacity-60">
            {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
            Export to Excel
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or email…"
            className="input-base !pl-9 !py-2 text-sm"
          />
        </div>
        <select value={roleFilter} onChange={(e) => setRole(e.target.value)} className="input-base !py-2 text-sm !w-auto">
          <option value="">All Roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatus(e.target.value)} className="input-base !py-2 text-sm !w-auto">
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {/* Table — pared down to the fields an admin actually scans a roster
          by (identity, role, activity, status); everything else (phone,
          location, occupation, job title, DOB) lives one click away in the
          expandable detail row below, alongside address/work/education
          history, rather than all 16 fields fighting for space in one row.
          Fewer columns means each one can be legibly sized instead of
          shrunk to fit — that was the actual "not designed right" problem.
          The scroll region is still height-bounded (so the horizontal
          scrollbar, on narrow screens, sits right under the visible rows)
          and the checkbox/expand/User columns stay pinned so scrolling
          right never hides who the row is about. */}
      <div className="card overflow-auto max-h-[75vh]">
      <table className="w-full text-sm border-separate border-spacing-0">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="sticky top-0 left-0 z-20 bg-slate-50 px-4 py-4 w-12 border-b border-slate-200">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={someSelected}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="sticky top-0 left-12 z-20 bg-slate-50 w-10 border-b border-slate-200" />
                <th className="sticky top-0 left-[88px] z-20 bg-slate-50 text-left px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-200 shadow-[4px_0_6px_-4px_rgba(0,0,0,0.12)]">User</th>
                <th className="sticky top-0 z-10 bg-slate-50 text-left px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wide hidden sm:table-cell border-b border-slate-200">PAII ID</th>
                <th className="sticky top-0 z-10 bg-slate-50 text-left px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-200">Role</th>
                <th className="sticky top-0 z-10 bg-slate-50 text-left px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wide hidden sm:table-cell border-b border-slate-200">Registered</th>
                <th className="sticky top-0 z-10 bg-slate-50 text-left px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wide hidden md:table-cell border-b border-slate-200">Last Login</th>
                <th className="sticky top-0 z-10 bg-slate-50 text-left px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-200">Status</th>
                <th className="sticky top-0 z-10 bg-slate-50 px-4 py-4 w-10 border-b border-slate-200" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                [...Array(8)].map((_, i) => (
                  <tr key={i}>
                    {[...Array(9)].map((_, j) => (
                      <td key={j} className="px-4 py-4">
                        <div className="h-4 bg-slate-100 rounded animate-pulse" style={{ width: `${55 + (j * 17) % 40}%` }} />
                      </td>
                    ))}
                  </tr>
                ))
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-16 text-center">
                    <Users size={28} className="text-slate-200 mx-auto mb-3" />
                    <p className="text-slate-400 text-sm">No users found.</p>
                  </td>
                </tr>
              ) : users.map((u) => {
                const isSelected = selectedIds.has(u.id);
                const isExpanded = expandedId === u.id;
                return (
                <Fragment key={u.id}>
                  <tr
                    onClick={() => setExpandedId(isExpanded ? null : u.id)}
                    className={`group transition-colors cursor-pointer ${
                      isSelected ? "bg-navy-50" : "hover:bg-slate-50/60"
                    } ${!u.is_active ? "opacity-50" : ""}`}
                  >
                    {/* Checkbox — pinned so it stays visible while scrolling right */}
                    <td
                      className={`sticky left-0 z-10 w-12 px-4 py-4 border-b border-slate-100 ${isSelected ? "bg-navy-50" : "bg-white group-hover:bg-slate-50/60"}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox checked={isSelected} onChange={() => toggleOne(u.id)} />
                    </td>

                    {/* Expand toggle — pinned */}
                    <td className={`sticky left-12 z-10 w-10 pl-2 border-b border-slate-100 ${isSelected ? "bg-navy-50" : "bg-white group-hover:bg-slate-50/60"}`}>
                      <ChevronDown size={16} className={`text-slate-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                    </td>

                    {/* User — pinned (this is the column that was getting hidden by horizontal scroll) */}
                    <td className={`sticky left-[88px] z-10 px-4 py-4 border-b border-slate-100 shadow-[4px_0_6px_-4px_rgba(0,0,0,0.08)] ${isSelected ? "bg-navy-50" : "bg-white group-hover:bg-slate-50/60"}`}>
                      <div className="flex items-center gap-3.5">
                        <div className="w-10 h-10 bg-navy-800 rounded-full flex items-center justify-center text-white text-sm font-black shrink-0">
                          {initial(u)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-navy-900 text-[15px] truncate max-w-[220px]">{fullName(u)}</div>
                          <div className="text-sm text-slate-400 truncate max-w-[220px]">{u.email}</div>
                        </div>
                      </div>
                    </td>

                    {/* PAII ID */}
                    <td className="px-4 py-4 hidden sm:table-cell">
                      <span className="text-sm font-mono text-slate-600">{u.pai_id ?? "—"}</span>
                    </td>

                    {/* Role */}
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`badge !text-xs !py-1 !px-3 ${ROLE_COLORS[u.role] ?? "bg-slate-100 text-slate-600"}`}>
                          {ROLE_LABELS[u.role] ?? u.role}
                        </span>
                        {u.role === "admin" && (
                          <ShieldCheck size={14} className="text-purple-400" />
                        )}
                        {u.has_affiliate && u.role !== "sales_rep" && (
                          <span className="badge bg-teal-100 text-teal-700">Sales Rep</span>
                        )}
                        {u.enrolled_via_organization && (
                          <span className="badge bg-indigo-100 text-indigo-700" title={`Enrolled via ${u.enrolled_via_organization}`}>
                            {u.enrolled_via_organization}
                          </span>
                        )}
                        {!u.enrolled_via_organization && u.previously_organization_name && (
                          <Link
                            href={`/organizations/${u.previously_organization_id}`}
                            className="badge bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors"
                            title={`No longer enrolled — was previously with ${u.previously_organization_name}`}
                          >
                            Previously: {u.previously_organization_name}
                          </Link>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-4 text-sm text-slate-500 hidden sm:table-cell">{fmtDate(u.created_at)}</td>
                    <td className="px-4 py-4 text-sm text-slate-500 hidden md:table-cell">{fmtDate(u.last_login_at)}</td>

                    {/* Status */}
                    <td className="px-4 py-4">
                      <span className={`badge !text-xs !py-1 !px-3 ${u.is_active ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-600"}`}>
                        {u.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>

                    {/* Row actions */}
                    <td className="px-4 py-4 relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        data-menu
                        onClick={() => setOpenMenu(openMenu === u.id ? null : u.id)}
                        aria-label="Row actions"
                        className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-slate-100 transition-colors text-slate-400 hover:text-slate-600"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      {openMenu === u.id && (
                        <div data-menu className="absolute right-4 top-full mt-1 w-56 bg-white rounded-xl shadow-lg border border-slate-200 z-20 py-1.5 text-sm">
                          {profileHref(u) && (
                            <Link href={profileHref(u)!} onClick={() => setOpenMenu(null)}
                              className="flex items-center gap-2.5 w-full px-3.5 py-2 text-left hover:bg-slate-50 text-slate-700">
                              <Eye size={14} className="text-slate-500 shrink-0" /> View Complete Profile
                            </Link>
                          )}
                          {u.role === "student" && (
                            <button onClick={() => downloadReport(u)} disabled={reportDownloadingId === u.id}
                              className="flex items-center gap-2.5 w-full px-3.5 py-2 text-left hover:bg-slate-50 text-slate-700 disabled:opacity-60">
                              {reportDownloadingId === u.id
                                ? <Loader2 size={14} className="text-teal-600 shrink-0 animate-spin" />
                                : <FileText size={14} className="text-teal-600 shrink-0" />}
                              {reportDownloadingId === u.id ? "Generating report…" : "Download Complete User Report"}
                            </button>
                          )}
                          {(profileHref(u) || u.role === "student") && <div className="mx-3 my-1 border-t border-slate-100" />}
                          {isSuperAdmin && (
                            <button onClick={() => {
                              const primaryRole = u.role === "sales_rep" && !u.has_affiliate ? "sales_rep" : u.role;
                              setRoleModal(u);
                              setNewRole(u.role === "sales_rep" ? "sales_rep" : u.role);
                              setNewAffiliate(u.has_affiliate || u.role === "sales_rep");
                              setNewExamAnswerAccess(!!u.can_view_exam_answers);
                              setNewOrganizationId(u.organization_admin_org_id ?? "");
                              setOpenMenu(null);
                            }}
                              className="flex items-center gap-2.5 w-full px-3.5 py-2 text-left hover:bg-slate-50 text-slate-700">
                              <Shield size={14} className="text-purple-500 shrink-0" /> Change Role
                            </button>
                          )}
                          {isSuperAdmin && u.role === "admin" && (
                            <button onClick={() => openPermissions(u)}
                              className="flex items-center gap-2.5 w-full px-3.5 py-2 text-left hover:bg-slate-50 text-slate-700">
                              <Lock size={14} className="text-indigo-500 shrink-0" /> Manage Permissions
                            </button>
                          )}
                          <button onClick={() => toggleActive(u)}
                            className="flex items-center gap-2.5 w-full px-3.5 py-2 text-left hover:bg-slate-50 text-slate-700">
                            {u.is_active
                              ? <Ban size={14} className="text-amber-500 shrink-0" />
                              : <UserCheck size={14} className="text-emerald-500 shrink-0" />}
                            {u.is_active ? "Disable Access" : "Enable Access"}
                          </button>
                          <button onClick={() => requireReset(u)}
                            className="flex items-center gap-2.5 w-full px-3.5 py-2 text-left hover:bg-slate-50 text-slate-700">
                            <KeyRound size={14} className="text-blue-500 shrink-0" /> Require Password Reset
                          </button>
                          {isSuperAdmin && (
                            <>
                              <div className="mx-3 my-1 border-t border-slate-100" />
                              <button onClick={() => { setDeleteModal(u); setOpenMenu(null); }}
                                className="flex items-center gap-2.5 w-full px-3.5 py-2 text-left hover:bg-slate-50 text-red-600">
                                <Trash2 size={14} className="shrink-0" /> Delete User
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="bg-slate-50/60">
                      <td colSpan={2}></td>
                      <td colSpan={7} className="px-4 py-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-5">
                          <div>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5"><MapPin size={12} /> Contact</p>
                            <p className="text-slate-700 text-sm leading-relaxed">{u.phone || "No phone on file."}</p>
                            <p className="text-slate-700 text-sm leading-relaxed mt-1">{formatFullAddress(u)}</p>
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5"><Briefcase size={12} /> Work History</p>
                            {Array.isArray(u.experience_entries) && u.experience_entries.length > 0 ? (
                              <ul className="space-y-1.5">
                                {u.experience_entries.map((exp, i) => (
                                  <li key={i} className="text-slate-700 text-sm">
                                    <span className="font-semibold">{exp.title || "—"}</span>
                                    {exp.company && <> · {exp.company}</>}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-slate-700 text-sm">{jobSummary(u)}{u.company ? ` · ${u.company}` : ""}</p>
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5"><GraduationCap size={12} /> Education History</p>
                            {Array.isArray(u.education_entries) && u.education_entries.length > 0 ? (
                              <ul className="space-y-1.5">
                                {u.education_entries.map((ed, i) => (
                                  <li key={i} className="text-slate-700 text-sm">
                                    <span className="font-semibold">{ed.institution || "—"}</span>
                                    {ed.degree && <> · {ed.degree}</>}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-slate-700 text-sm">{educationSummary(u)}</p>
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5"><UserCheck size={12} /> Details</p>
                            <p className="text-slate-700 text-sm leading-relaxed">{u.industry || "No occupation on file."}</p>
                            <p className="text-slate-700 text-sm leading-relaxed mt-1">
                              {u.date_of_birth ? `Born ${new Date(u.date_of_birth).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" })}` : "No date of birth on file."}
                            </p>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
                );
              })}
            </tbody>
          </table>
      </div>

      {/* Pagination */}
      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 mt-2">
          <p className="text-xs text-slate-500">Page {page} of {meta.totalPages} · {meta.total} users</p>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
              aria-label="Previous page"
              className="btn-outline !px-2 !py-1.5 disabled:opacity-40">
              <ChevronLeft size={14} />
            </button>
            <button onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))} disabled={page >= meta.totalPages}
              aria-label="Next page"
              className="btn-outline !px-2 !py-1.5 disabled:opacity-40">
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}


      {/* ── Bulk Action Bar ────────────────────────────────────────────────────── */}
      {selectedCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 bg-navy-900 text-white rounded-2xl shadow-2xl px-4 py-2.5 flex-wrap max-w-[calc(100vw-48px)]">
          <span className="text-sm font-semibold text-white/80 pr-1">
            {selectedCount} selected
          </span>
          <div className="w-px h-5 bg-white/20 mx-1" />

          {isSuperAdmin && (
            <button
              onClick={() => { setBulkRole(""); setBulkAffiliate(false); setBulkRoleModal(true); }}
              disabled={bulkActing || selectedCount !== 1}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <Shield size={13} /> Change Role
            </button>
          )}

          <button
            onClick={bulkActivate}
            disabled={bulkActing}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors disabled:opacity-50 text-emerald-300"
          >
            <UserCheck size={13} /> Enable
          </button>

          <button
            onClick={bulkDeactivate}
            disabled={bulkActing}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors disabled:opacity-50 text-amber-300"
          >
            <Ban size={13} /> Disable
          </button>

          <button
            onClick={bulkReset}
            disabled={bulkActing}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors disabled:opacity-50 text-blue-300"
          >
            <KeyRound size={13} /> Send Reset
          </button>

          {isSuperAdmin && (
            <button
              onClick={() => setBulkDeleteModal(true)}
              disabled={bulkActing}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors disabled:opacity-50 text-red-300"
            >
              <Trash2 size={13} /> Delete
            </button>
          )}

          {bulkActing && <Loader2 size={14} className="animate-spin text-white/60" />}

          <div className="w-px h-5 bg-white/20 mx-1" />

          <button
            onClick={() => setSelectedIds(new Set())}
            className="flex items-center gap-1 text-xs text-white/50 hover:text-white/80 transition-colors px-1"
          >
            <X size={13} /> Clear
          </button>
        </div>
      )}

      {/* ── Single-user Role Modal ─────────────────────────────────────────────── */}
      {roleModal && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 max-h-[85vh] overflow-y-auto">
            <h3 className="font-display font-black text-navy-900 text-lg mb-1">Change Role</h3>
            <p className="text-sm text-slate-500 mb-5 truncate">{roleModal.email}</p>
            <RoleMultiSelector
              primaryRole={newRole}
              affiliateAccess={newAffiliate}
              onPrimaryChange={setNewRole}
              onAffiliateChange={setNewAffiliate}
              organizations={organizations}
              organizationId={newOrganizationId}
              onOrganizationIdChange={setNewOrganizationId}
            />
            {newRole === "admin" && (
              <label className="flex items-start gap-2.5 mt-4 p-3 rounded-xl border-2 border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newExamAnswerAccess}
                  onChange={(e) => setNewExamAnswerAccess(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded border-slate-300 text-navy-700 accent-navy-700 cursor-pointer"
                />
                <span>
                  <span className="block text-xs font-semibold text-slate-700">Can view exam answer keys</span>
                  <span className="block text-[11px] text-slate-400">
                    Grants access to correct answers in the Exam Admin portal. Off by default — the generic Admin role no longer implies this.
                  </span>
                </span>
              </label>
            )}
            <div className="flex gap-3 mt-6">
              <button onClick={() => setRoleModal(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={handleRoleChange} disabled={acting || !newRole}
                className="btn-primary flex-1 justify-center disabled:opacity-60">
                {acting && <Loader2 size={15} className="animate-spin" />} Save Role
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk Role Modal ────────────────────────────────────────────────────── */}
      {bulkRoleModal && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-display font-black text-navy-900 text-lg mb-1">Change Role</h3>
            <p className="text-sm text-slate-500 mb-5">Apply to {selectedCount} selected users</p>
            <RoleMultiSelector
              primaryRole={bulkRole}
              affiliateAccess={bulkAffiliate}
              onPrimaryChange={setBulkRole}
              onAffiliateChange={setBulkAffiliate}
            />
            {!bulkRole && (
              <p className="text-xs text-amber-600 mt-3 font-medium">Select a role above to continue.</p>
            )}
            <div className="flex gap-3 mt-4">
              <button onClick={() => setBulkRoleModal(false)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button
                onClick={handleBulkRoleChange}
                disabled={bulkActing || !bulkRole}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-colors ${
                  !bulkRole
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                    : "bg-navy-800 hover:bg-navy-900 text-white"
                }`}
              >
                {bulkActing && <Loader2 size={15} className="animate-spin" />} Apply to {selectedCount}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Single-user Delete Modal ───────────────────────────────────────────── */}
      {deleteModal && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-display font-black text-navy-900 text-lg mb-1">Delete User?</h3>
            <p className="text-sm text-slate-600 mb-3">
              Permanently delete <strong>{fullName(deleteModal)}</strong>?
            </p>
            <DeleteWarning />
            <div className="flex gap-3">
              <button onClick={() => setDeleteModal(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <DangerButton onClick={handleDelete} loading={acting} label="Delete" />
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk Delete Modal ──────────────────────────────────────────────────── */}
      {bulkDeleteModal && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-display font-black text-navy-900 text-lg mb-1">Delete {selectedCount} Users?</h3>
            <p className="text-sm text-slate-600 mb-3">
              This will permanently delete all {selectedCount} selected accounts and their data.
            </p>
            <DeleteWarning />
            <div className="flex gap-3">
              <button onClick={() => setBulkDeleteModal(false)} className="btn-outline flex-1 justify-center">Cancel</button>
              <DangerButton onClick={handleBulkDelete} loading={bulkActing} label={`Delete ${selectedCount}`} />
            </div>
          </div>
        </div>
      )}

      {/* ── Manage Permissions Modal ───────────────────────────────────────────── */}
      {permissionsModal && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6">
            <div className="flex items-start justify-between mb-1">
              <h3 className="font-display font-black text-navy-900 text-lg">Admin Permissions</h3>
              <button onClick={() => setPermissionsModal(null)} aria-label="Close" className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-slate-500 mb-5 truncate">{permissionsModal.email}</p>

            {permLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 size={24} className="animate-spin text-navy-400" />
              </div>
            ) : (
              <>
                <TabPermissionPicker value={permTabs} onChange={setPermTabs} />
                <GranularPermissionPicker value={permTabs} onChange={setPermTabs} />
              </>
            )}

            <div className="flex gap-3 mt-6">
              <button onClick={() => setPermissionsModal(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button
                onClick={savePermissions}
                disabled={permSaving || permLoading}
                className="btn-primary flex-1 justify-center disabled:opacity-60"
              >
                {permSaving && <Loader2 size={15} className="animate-spin" />}
                Save Permissions
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Invite Admin Modal ─────────────────────────────────────────────────── */}
      {inviteModal && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between mb-1">
              <h3 className="font-display font-black text-navy-900 text-lg">Invite Admin</h3>
              <button onClick={() => setInviteModal(false)} aria-label="Close" className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-slate-500 mb-5">
              Create a new admin account. They'll receive an email to set their password.
            </p>

            <form onSubmit={handleInviteAdmin} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${fieldId}-first-name`} className="block text-xs font-semibold text-slate-700 mb-1">First Name</label>
                  <input
                    id={`${fieldId}-first-name`}
                    type="text"
                    value={inviteFirst}
                    onChange={(e) => setInviteFirst(e.target.value)}
                    placeholder="Jane"
                    required
                    className="input-base text-sm"
                  />
                </div>
                <div>
                  <label htmlFor={`${fieldId}-last-name`} className="block text-xs font-semibold text-slate-700 mb-1">Last Name</label>
                  <input
                    id={`${fieldId}-last-name`}
                    type="text"
                    value={inviteLast}
                    onChange={(e) => setInviteLast(e.target.value)}
                    placeholder="Smith"
                    required
                    className="input-base text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor={`${fieldId}-email-address`} className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                <input
                  id={`${fieldId}-email-address`}
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="admin@example.com"
                  required
                  className="input-base text-sm"
                />
              </div>

              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-semibold text-slate-700 mb-3">Tab Permissions</p>
                <TabPermissionPicker value={inviteTabs} onChange={setInviteTabs} />
                <GranularPermissionPicker value={inviteTabs} onChange={setInviteTabs} />
              </div>

              {inviteTabs.length === 0 && (
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
                  <p className="text-xs text-amber-700 font-medium">
                    No tabs selected — this admin will only see the dashboard.
                  </p>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setInviteModal(false)} className="btn-outline flex-1 justify-center">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviting}
                  className="btn-primary flex-1 justify-center disabled:opacity-60"
                >
                  {inviting ? <Loader2 size={15} className="animate-spin" /> : <UserPlus size={15} />}
                  Send Invite
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

const PRIMARY_ROLES = ["student", "professor", "admin", "super_admin"] as const;
const ROLE_DESCRIPTIONS: Partial<Record<string, string>> = {
  super_admin: "Full unrestricted access",
  admin: "Restricted access (tab permissions apply)",
  professor: "Can manage courses and grade students",
  student: "Can enrol in courses and take exams",
};

function RoleMultiSelector({
  primaryRole, affiliateAccess, onPrimaryChange, onAffiliateChange,
  organizations, organizationId, onOrganizationIdChange,
}: {
  primaryRole: string;
  affiliateAccess: boolean;
  onPrimaryChange: (r: string) => void;
  onAffiliateChange: (v: boolean) => void;
  organizations?: { id: string; name: string }[];
  organizationId?: string;
  onOrganizationIdChange?: (id: string) => void;
}) {
  const orgAccess = !!organizationId;
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Primary Role</p>
      {PRIMARY_ROLES.map((r) => {
        const active = primaryRole === r;
        return (
          <button key={r} type="button" onClick={() => onPrimaryChange(r)}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all ${
              active ? "border-navy-700 bg-navy-50" : "border-slate-200 hover:border-slate-300"
            }`}
          >
            <div className={`w-4 h-4 rounded-full shrink-0 border-2 flex items-center justify-center ${
              active ? "border-navy-700" : "border-slate-300"
            }`}>
              {active && <div className="w-2 h-2 rounded-full bg-navy-700" />}
            </div>
            <div>
              <span className={`text-sm font-semibold ${active ? "text-navy-900" : "text-slate-700"}`}>
                {ROLE_LABELS[r]}
              </span>
              {ROLE_DESCRIPTIONS[r] && (
                <span className="ml-2 text-[10px] text-slate-400">{ROLE_DESCRIPTIONS[r]}</span>
              )}
            </div>
          </button>
        );
      })}

      <div className="border-t border-slate-100 pt-3 mt-1">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Additional Access</p>
        <button
          type="button"
          onClick={() => onAffiliateChange(!affiliateAccess)}
          className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all ${
            affiliateAccess ? "border-teal-600 bg-teal-50" : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <div className={`w-4 h-4 rounded shrink-0 border-2 flex items-center justify-center ${
            affiliateAccess ? "border-teal-600 bg-teal-600" : "border-slate-300"
          }`}>
            {affiliateAccess && <Check size={10} className="text-white" />}
          </div>
          <div>
            <span className={`text-sm font-semibold ${affiliateAccess ? "text-teal-800" : "text-slate-700"}`}>
              Sales Rep / Affiliate Portal
            </span>
            <span className="ml-2 text-[10px] text-slate-400">Can log into sales.paii.ca</span>
          </div>
        </button>

        {organizations && (
          <div className="mt-2">
            <button
              type="button"
              disabled={!orgAccess && organizations.length === 0}
              onClick={() => onOrganizationIdChange?.(orgAccess ? "" : organizations[0]?.id ?? "")}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                orgAccess ? "border-teal-600 bg-teal-50" : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <div className={`w-4 h-4 rounded shrink-0 border-2 flex items-center justify-center ${
                orgAccess ? "border-teal-600 bg-teal-600" : "border-slate-300"
              }`}>
                {orgAccess && <Check size={10} className="text-white" />}
              </div>
              <div>
                <span className={`text-sm font-semibold ${orgAccess ? "text-teal-800" : "text-slate-700"}`}>
                  Organization Admin / Org Portal
                </span>
                <span className="ml-2 text-[10px] text-slate-400">
                  {organizations.length === 0 ? "Create an organization first" : "Can log into org.paii.ca"}
                </span>
              </div>
            </button>
            {orgAccess && (
              <select
                value={organizationId}
                onChange={(e) => onOrganizationIdChange?.(e.target.value)}
                className="input-base mt-2 text-sm"
              >
                {organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
              </select>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function DeleteWarning() {
  return (
    <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 mb-5">
      <p className="text-xs text-amber-700 font-medium">
        Users with enrollments or certificates cannot be deleted. Disable their access instead.
      </p>
    </div>
  );
}

function DangerButton({ onClick, loading, label }: { onClick: () => void; loading: boolean; label: string }) {
  return (
    <button onClick={onClick} disabled={loading}
      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-sm transition-colors disabled:opacity-60">
      {loading ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
      {label}
    </button>
  );
}
