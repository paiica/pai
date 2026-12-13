// ── Auth ──────────────────────────────────────────────────────────────────────

export interface AcademiaUser {
  id: string;
  email: string;
  role: string;
  profile: { first_name: string | null; last_name: string | null; avatar_url?: string | null } | null;
  created_at: string;
}

export type InstitutionRole = "owner" | "admin" | "professor" | "student";

export interface Institution {
  id: string;
  name: string;
  code: string;
  slug: string;
  logo_url: string | null;
  has_access_pass: boolean;
}

export interface InstitutionMembership {
  institution: Institution;
  role: InstitutionRole;
}

// ── Dashboard / Activity ────────────────────────────────────────────────────

export interface AuditLogEntry {
  id: string;
  action: string;
  old_value: unknown;
  new_value: unknown;
  created_at: string;
  user: { email: string; profile: { first_name: string | null; last_name: string | null } | null } | null;
}

export interface InstitutionDashboard {
  institution: Institution & { description: string | null; website: string | null; contact_email: string | null; status: string };
  staff_count: number;
  student_count: number;
  pending_invite_count: number;
  onboarding: { has_staff: boolean; sso_enabled: boolean };
  recent_activity: AuditLogEntry[];
}

// ── Professors / Students ────────────────────────────────────────────────────

export interface InstitutionPerson {
  membership_id: string;
  user_id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  role?: InstitutionRole;
  status: "invited" | "active" | "suspended";
  course_count?: number;
  joined_at: string;
}

// ── API Response ──────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}
