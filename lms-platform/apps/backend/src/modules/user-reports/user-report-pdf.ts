// PAII's existing "PDF" convention everywhere else is window.print() on a
// styled HTML popup (invoices, certificates, transcripts) — none of that
// works for a server-generated, downloadable, paginated admin report with
// a table of contents and page numbers, so this is the first real PDF
// library in the codebase. @react-pdf/renderer chosen over Puppeteer to
// avoid adding a Chromium dependency to the Render deployment.
//
// Written with React.createElement directly (no JSX) so the backend's
// tsconfig doesn't need a JSX transform added just for this one feature.
import * as React from "react";
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer";

const e = React.createElement;

const TEAL = "#0d9488";
const TEAL_LIGHT = "#ccfbf1";
const INK = "#171527";
const INK_MUTED = "#55516f";
const SAND = "#ece8e2";
const SAND_BORDER = "#ddd8d0";

const styles = StyleSheet.create({
  page: { paddingTop: 70, paddingBottom: 56, paddingHorizontal: 40, fontSize: 9, fontFamily: "Helvetica", color: INK },
  coverPage: { backgroundColor: INK, color: "#fff", padding: 0 },
  coverInner: { flex: 1, justifyContent: "center", alignItems: "center", padding: 60 },
  wordmark: { fontSize: 34, fontFamily: "Helvetica-Bold", color: "#fff", letterSpacing: 2, marginBottom: 6 },
  wordmarkSub: { fontSize: 9, color: TEAL_LIGHT, letterSpacing: 3, textTransform: "uppercase", marginBottom: 50 },
  coverTitle: { fontSize: 20, fontFamily: "Helvetica-Bold", color: "#fff", marginBottom: 10, textAlign: "center" },
  coverSubtitle: { fontSize: 11, color: "rgba(255,255,255,0.65)", marginBottom: 40, textAlign: "center" },
  coverMetaBox: { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", borderRadius: 8, padding: 18, width: 340 },
  coverMetaRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 6 },
  coverMetaLabel: { fontSize: 8, color: "rgba(255,255,255,0.45)", textTransform: "uppercase", letterSpacing: 1 },
  coverMetaValue: { fontSize: 9, color: "#fff", fontFamily: "Helvetica-Bold" },

  fixedHeader: { position: "absolute", top: 0, left: 0, right: 0, height: 50, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 40, borderBottomWidth: 1, borderBottomColor: SAND_BORDER },
  fixedHeaderBrand: { fontSize: 11, fontFamily: "Helvetica-Bold", color: INK },
  fixedHeaderTag: { fontSize: 8, color: TEAL, textTransform: "uppercase", letterSpacing: 1 },
  fixedFooter: { position: "absolute", bottom: 0, left: 0, right: 0, height: 40, justifyContent: "center", paddingHorizontal: 40, borderTopWidth: 1, borderTopColor: SAND_BORDER },
  fixedFooterRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  fixedFooterText: { fontSize: 7, color: INK_MUTED },

  sectionHeading: { fontSize: 13, fontFamily: "Helvetica-Bold", color: INK, marginTop: 18, marginBottom: 8, paddingBottom: 4, borderBottomWidth: 2, borderBottomColor: TEAL },
  subHeading: { fontSize: 10, fontFamily: "Helvetica-Bold", color: INK, marginTop: 10, marginBottom: 4 },
  paragraph: { fontSize: 9, color: INK_MUTED, lineHeight: 1.5, marginBottom: 6 },
  label: { fontSize: 7.5, color: INK_MUTED, textTransform: "uppercase", letterSpacing: 0.5 },
  value: { fontSize: 9, color: INK, marginBottom: 6 },

  fieldGrid: { flexDirection: "row", flexWrap: "wrap" },
  fieldCell: { width: "33%", marginBottom: 8, paddingRight: 8 },

  table: { borderWidth: 1, borderColor: SAND_BORDER, borderRadius: 4, marginBottom: 10 },
  tableHeaderRow: { flexDirection: "row", backgroundColor: SAND, borderBottomWidth: 1, borderBottomColor: SAND_BORDER, paddingVertical: 5 },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: SAND_BORDER, paddingVertical: 5 },
  tableHeaderCell: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: INK_MUTED, textTransform: "uppercase", paddingHorizontal: 6 },
  tableCell: { fontSize: 8.5, color: INK, paddingHorizontal: 6 },

  badge: { fontSize: 7.5, fontFamily: "Helvetica-Bold", paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 8, alignSelf: "flex-start" },

  progressTrack: { height: 6, backgroundColor: SAND, borderRadius: 3, overflow: "hidden", marginTop: 3, marginBottom: 2 },
  progressFill: { height: 6, backgroundColor: TEAL, borderRadius: 3 },

  metricCardRow: { flexDirection: "row", marginBottom: 10 },
  metricCard: { flex: 1, borderWidth: 1, borderColor: SAND_BORDER, borderRadius: 6, padding: 10, marginRight: 8 },
  metricValue: { fontSize: 16, fontFamily: "Helvetica-Bold", color: INK },
  metricLabel: { fontSize: 7.5, color: INK_MUTED, marginTop: 2 },

  timelineRow: { flexDirection: "row", marginBottom: 6, paddingBottom: 6, borderBottomWidth: 0.5, borderBottomColor: SAND_BORDER },
  timelineDate: { width: 75, fontSize: 7.5, color: INK_MUTED },
  timelineBody: { flex: 1 },
  timelineType: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: TEAL, textTransform: "uppercase", marginBottom: 1 },

  notice: { backgroundColor: "#fffbeb", borderWidth: 1, borderColor: "#fde68a", borderRadius: 4, padding: 8, marginBottom: 8 },
  noticeText: { fontSize: 8, color: "#78350f", lineHeight: 1.4 },

  tocRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: SAND_BORDER },
  tocLabel: { fontSize: 10, color: INK },
  tocNum: { fontSize: 9, color: INK_MUTED, fontFamily: "Helvetica-Bold" },
});

function fmtDate(d: unknown): string {
  if (!d) return "Not Provided";
  const date = new Date(d as string);
  if (isNaN(date.getTime())) return "Not Provided";
  return date.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}
function fmtDateTime(d: unknown): string {
  if (!d) return "Not Provided";
  const date = new Date(d as string);
  if (isNaN(date.getTime())) return "Not Provided";
  return date.toLocaleString("en-CA", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function nd(v: unknown): string {
  if (v === null || v === undefined || v === "") return "Not Provided";
  return String(v);
}
function money(amount: unknown, currency = "USD"): string {
  const n = Number(amount);
  if (isNaN(n)) return "Not Provided";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: (currency || "USD").toUpperCase() }).format(n);
}

function FixedHeader(title: string) {
  return e(View, { style: styles.fixedHeader, fixed: true }, [
    e(Text, { key: "b", style: styles.fixedHeaderBrand }, "PAII"),
    e(Text, { key: "t", style: styles.fixedHeaderTag }, title),
  ]);
}

function FixedFooter(opts: { generatedByName: string; generatedAt: Date; referenceId: string }) {
  return e(View, { style: styles.fixedFooter, fixed: true }, [
    e(View, { key: "r", style: styles.fixedFooterRow }, [
      e(Text, { key: "l", style: styles.fixedFooterText }, `Confidential — PAII internal use only · Generated by ${opts.generatedByName} on ${fmtDateTime(opts.generatedAt)} · Ref ${opts.referenceId}`),
      e(Text, {
        key: "p", style: styles.fixedFooterText,
        render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => `Page ${pageNumber} of ${totalPages}`,
      }),
    ]),
  ]);
}

function SectionHeading(text: string) {
  return e(Text, { style: styles.sectionHeading }, text);
}

function Field(label: string, value: string | null | undefined) {
  return e(View, { style: styles.fieldCell }, [
    e(Text, { key: "l", style: styles.label }, label),
    e(Text, { key: "v", style: styles.value }, nd(value)),
  ]);
}

// id prefixes every key react-pdf sees for this table's rows — needed
// because every Table() call in this file is a sibling within the same
// flat `body` array passed to one <Page>, where React requires keys to be
// unique across ALL siblings, not just within each table.
function Table(id: string, headers: string[], widths: number[], rows: string[][]) {
  return e(View, { key: id, style: styles.table }, [
    e(View, { key: `${id}-h`, style: styles.tableHeaderRow }, headers.map((h, i) =>
      e(Text, { key: `${id}-h-${i}`, style: [styles.tableHeaderCell, { width: `${widths[i]}%` }] }, h),
    )),
    ...rows.map((row, ri) =>
      e(View, { key: `${id}-r-${ri}`, style: styles.tableRow, wrap: false }, row.map((cell, ci) =>
        e(Text, { key: `${id}-r-${ri}-${ci}`, style: [styles.tableCell, { width: `${widths[ci]}%` }] }, cell),
      )),
    ),
  ]);
}

function ProgressBar(pct: number) {
  return e(View, { style: styles.progressTrack }, e(View, { style: [styles.progressFill, { width: `${Math.max(0, Math.min(100, pct))}%` }] }));
}

export type UserReportData = {
  sections: string[];
  referenceId: string;
  generatedByName: string;
  generatedAt: Date;
  user: any; // adminGetStudentDetail payload
  auditEntries: any[];
};

export function buildUserReportDocument(data: UserReportData): React.ReactElement {
  const { user } = data;
  const profile = user.profile ?? {};
  const fullName = `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || user.email;

  const certEnrollments = user.enrollments ?? [];
  const courseEnrollments = user.course_enrollments ?? [];
  const payments = user.payments ?? [];
  const applications = user.applications ?? [];
  const timeline = user.activity_timeline ?? [];
  const notifications = user.notifications ?? [];
  const engagement = user.engagement ?? { label: "Unknown", rule: "" };

  const certsIssued = certEnrollments.filter((en: any) => en.certificate).length;
  const coursesCompletedCount = courseEnrollments.filter((c: any) => c.completed_at).length;
  const totalPaid = payments.filter((p: any) => p.status === "succeeded").reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
  const totalRefunded = payments.reduce((s: number, p: any) => s + Number(p.refund_amount || 0), 0);

  const sectionPages: React.ReactElement[] = [];

  const makePage = (title: string, children: React.ReactElement[]) =>
    e(Page, { key: title, size: "A4", style: styles.page, wrap: true }, [
      FixedHeader(title),
      FixedFooter({ generatedByName: data.generatedByName, generatedAt: data.generatedAt, referenceId: data.referenceId }),
      ...children,
    ]);

  // ── Cover page ───────────────────────────────────────────────────────────
  sectionPages.push(
    e(Page, { key: "cover", size: "A4", style: styles.coverPage }, [
      e(View, { key: "inner", style: styles.coverInner }, [
        e(Text, { key: "wm", style: styles.wordmark }, "PAII"),
        e(Text, { key: "wms", style: styles.wordmarkSub }, "Professional Artificial Intelligence Institute"),
        e(Text, { key: "t", style: styles.coverTitle }, "Complete User Report"),
        e(Text, { key: "s", style: styles.coverSubtitle }, fullName),
        e(View, { key: "meta", style: styles.coverMetaBox }, [
          e(View, { key: "1", style: styles.coverMetaRow }, [e(Text, { key: "l", style: styles.coverMetaLabel }, "User ID"), e(Text, { key: "v", style: styles.coverMetaValue }, user.id)]),
          e(View, { key: "2", style: styles.coverMetaRow }, [e(Text, { key: "l", style: styles.coverMetaLabel }, "Report Reference"), e(Text, { key: "v", style: styles.coverMetaValue }, data.referenceId)]),
          e(View, { key: "3", style: styles.coverMetaRow }, [e(Text, { key: "l", style: styles.coverMetaLabel }, "Generated"), e(Text, { key: "v", style: styles.coverMetaValue }, fmtDateTime(data.generatedAt))]),
          e(View, { key: "4", style: styles.coverMetaRow }, [e(Text, { key: "l", style: styles.coverMetaLabel }, "Generated By"), e(Text, { key: "v", style: styles.coverMetaValue }, data.generatedByName)]),
        ]),
      ]),
    ]),
  );

  // ── Table of contents ────────────────────────────────────────────────────
  const tocLabels: Record<string, string> = {
    personal: "Personal Information", applications: "Applications & Registration",
    courses: "Courses & Learning Progress", behaviour: "Behaviour & Engagement Analytics",
    certificates: "Certificates & Credentials", payments: "Payment & Financial History",
    membership: "Membership & Access", communications: "Communications",
    admin_history: "Administrative History", summary: "Overall Summary",
  };
  sectionPages.push(
    makePage("Table of Contents", [
      SectionHeading("Report Index"),
      e(Text, { style: styles.paragraph }, "Sections included in this report, in order. Sections are grouped by subject matter below rather than by exact page number, since table content expands or contracts with each user's own history."),
      ...data.sections.filter((s) => tocLabels[s]).map((s, i) =>
        e(View, { key: s, style: styles.tocRow }, [
          e(Text, { key: "l", style: styles.tocLabel }, tocLabels[s]),
          e(Text, { key: "n", style: styles.tocNum }, String(i + 1).padStart(2, "0")),
        ]),
      ),
    ]),
  );

  const body: React.ReactElement[] = [];

  // ── Personal information ────────────────────────────────────────────────
  if (data.sections.includes("personal")) {
    body.push(SectionHeading("Personal Information"));
    body.push(e(View, { key: "pf1", style: styles.fieldGrid }, [
      Field("Full Name", fullName),
      Field("User ID", user.id),
      Field("Email Address", user.email),
      Field("Phone Number", profile.phone),
      Field("Country", profile.country),
      Field("City", profile.city),
      Field("Date of Birth", profile.date_of_birth ? fmtDate(profile.date_of_birth) : null),
      Field("Gender", profile.gender),
      Field("Organization / Company", profile.company),
      Field("Professional Title", profile.job_title),
      Field("Account Type / Role", user.role),
      Field("Account Status", user.is_active ? "Active" : "Disabled"),
      Field("Registration Date", fmtDate(user.created_at)),
      Field("Email Verified", user.email_verified ? "Yes" : "No"),
      Field("Last Login", user.last_login_at ? fmtDateTime(user.last_login_at) : "Never"),
      Field("University", profile.university),
      Field("Degree Program", profile.degree_program),
      Field("PAI ID", profile.pai_id),
    ]));
  }

  // ── Applications ─────────────────────────────────────────────────────────
  if (data.sections.includes("applications")) {
    body.push(SectionHeading("Applications & Registration"));
    if (applications.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No certification applications on record for this user."));
    } else {
      body.push(Table("applications",
        ["Certification", "Status", "Submitted", "Reviewed", "Amount Paid"],
        [28, 18, 18, 18, 18],
        applications.map((a: any) => [
          a.certification ? `${a.certification.acronym} — ${a.certification.title}` : "Not Provided",
          a.status, fmtDate(a.created_at), a.reviewed_at ? fmtDate(a.reviewed_at) : "Not yet reviewed",
          a.amount_paid != null ? money(a.amount_paid) : "Not Provided",
        ]),
      ));
      for (const a of applications) {
        if (a.documents?.length) {
          body.push(e(Text, { key: `doc-${a.id}`, style: styles.paragraph }, `Documents submitted for ${a.certification?.acronym ?? "application"}: ${a.documents.map((d: any) => d.file_name).join(", ")}`));
        }
        if (a.rejection_reason) {
          body.push(e(Text, { key: `rej-${a.id}`, style: styles.paragraph }, `Rejection reason (${a.certification?.acronym ?? ""}): ${a.rejection_reason}`));
        }
      }
    }
  }

  // ── Courses & learning ───────────────────────────────────────────────────
  if (data.sections.includes("courses")) {
    body.push(SectionHeading("Courses & Learning Progress"));
    body.push(e(View, { key: "courses-metrics", style: styles.metricCardRow }, [
      e(View, { key: "1", style: styles.metricCard }, [e(Text, { key: "v", style: styles.metricValue }, String(certEnrollments.length + courseEnrollments.length)), e(Text, { key: "l", style: styles.metricLabel }, "Total Enrolled")]),
      e(View, { key: "2", style: styles.metricCard }, [e(Text, { key: "v", style: styles.metricValue }, String(certEnrollments.filter((c: any) => c.status === "completed").length + coursesCompletedCount)), e(Text, { key: "l", style: styles.metricLabel }, "Completed")]),
      e(View, { key: "3", style: styles.metricCard }, [e(Text, { key: "v", style: styles.metricValue }, String(certsIssued)), e(Text, { key: "l", style: styles.metricLabel }, "Certificates Earned")]),
      e(View, { key: "4", style: { ...styles.metricCard, marginRight: 0 } }, [e(Text, { key: "v", style: styles.metricValue }, engagement.label), e(Text, { key: "l", style: styles.metricLabel }, "Engagement")]),
    ]));

    body.push(e(Text, { style: styles.subHeading }, "Certification Programs"));
    if (certEnrollments.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No certification enrollments on record."));
    }
    for (const en of certEnrollments) {
      body.push(e(View, { key: `cert-${en.id}`, style: { marginBottom: 8 }, wrap: false }, [
        e(Text, { key: "t", style: styles.subHeading }, `${en.certification?.acronym ?? "—"} — ${en.certification?.title ?? "Untitled"} (${en.status})`),
        ProgressBar(en.progress_percentage ?? 0),
        e(Text, { key: "p", style: { fontSize: 7.5, color: INK_MUTED } }, `${en.progress_percentage ?? 0}% complete · Enrolled ${fmtDate(en.enrolled_at)}${en.completed_at ? ` · Completed ${fmtDate(en.completed_at)}` : ""}`),
      ]));
    }

    body.push(e(Text, { style: styles.subHeading }, "Self-Paced Courses"));
    if (courseEnrollments.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No self-paced course enrollments on record."));
    } else {
      body.push(Table("courses",
        ["Course", "Progress", "Enrolled", "Completed"],
        [40, 20, 20, 20],
        courseEnrollments.map((c: any) => [
          c.course?.title ?? "Untitled", `${c.progress_percentage ?? 0}%`, fmtDate(c.enrolled_at), c.completed_at ? fmtDate(c.completed_at) : "In progress",
        ]),
      ));
    }
  }

  // ── Behaviour & engagement ───────────────────────────────────────────────
  if (data.sections.includes("behaviour")) {
    body.push(SectionHeading("Behaviour & Engagement Analytics"));
    body.push(e(View, { key: "behaviour-notice", style: styles.notice }, e(Text, { style: styles.noticeText },
      "PAII currently records a single most-recent login timestamp, not individual login events, page views, session history, or video-watch data. The timeline below reflects every timestamped record that does exist (enrollments, completions, exam attempts, payments, certificates, notifications) reorganized newest-first — it is not an inferred behavioural profile.",
    )));
    body.push(e(Text, { style: styles.subHeading }, `Engagement Classification: ${engagement.label}`));
    body.push(e(Text, { style: styles.paragraph }, `Rule applied: ${engagement.rule}`));
    body.push(e(Text, { style: styles.subHeading }, "Activity Timeline"));
    if (timeline.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No timestamped activity on record."));
    } else {
      for (const ev of timeline.slice(0, 150)) {
        body.push(e(View, { key: `${ev.type}-${ev.at}`, style: styles.timelineRow, wrap: false }, [
          e(Text, { key: "d", style: styles.timelineDate }, fmtDate(ev.at)),
          e(View, { key: "b", style: styles.timelineBody }, [
            e(Text, { key: "t", style: styles.timelineType }, ev.type.replace(/_/g, " ")),
            e(Text, { key: "desc", style: { fontSize: 8.5, color: INK } }, ev.description),
          ]),
        ]));
      }
      if (timeline.length > 150) body.push(e(Text, { style: styles.paragraph }, `...and ${timeline.length - 150} more events not shown here for length — full history available in the admin dashboard.`));
    }
  }

  // ── Certificates ─────────────────────────────────────────────────────────
  if (data.sections.includes("certificates")) {
    body.push(SectionHeading("Certificates & Credentials"));
    const issued = certEnrollments.filter((en: any) => en.certificate);
    if (issued.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No certificates issued to this user."));
    } else {
      body.push(Table("certificates",
        ["Certificate", "Number", "Status", "Issued", "Expires", "Score"],
        [26, 20, 14, 14, 14, 12],
        issued.map((en: any) => [
          en.certificate.certification_title ?? en.certification?.title ?? "—",
          en.certificate.certificate_number, en.certificate.status,
          fmtDate(en.certificate.issued_at), fmtDate(en.certificate.expires_at),
          en.certificate.exam_score != null ? `${en.certificate.exam_score}%` : "—",
        ]),
      ));
      for (const en of issued) {
        body.push(e(Text, { key: `verify-${en.id}`, style: { fontSize: 7.5, color: INK_MUTED, marginBottom: 6 } }, `Verification URL (${en.certificate.certificate_number}): ${en.certificate.verification_url}`));
      }
    }
  }

  // ── Payments ─────────────────────────────────────────────────────────────
  if (data.sections.includes("payments")) {
    body.push(SectionHeading("Payment & Financial History"));
    body.push(e(View, { key: "payments-metrics", style: styles.metricCardRow }, [
      e(View, { key: "1", style: styles.metricCard }, [e(Text, { key: "v", style: styles.metricValue }, money(totalPaid)), e(Text, { key: "l", style: styles.metricLabel }, "Total Paid")]),
      e(View, { key: "2", style: styles.metricCard }, [e(Text, { key: "v", style: styles.metricValue }, money(totalRefunded)), e(Text, { key: "l", style: styles.metricLabel }, "Total Refunded")]),
      e(View, { key: "3", style: styles.metricCard }, [e(Text, { key: "v", style: styles.metricValue }, money(totalPaid - totalRefunded)), e(Text, { key: "l", style: styles.metricLabel }, "Net Paid")]),
      e(View, { key: "4", style: { ...styles.metricCard, marginRight: 0 } }, [e(Text, { key: "v", style: styles.metricValue }, String(payments.length)), e(Text, { key: "l", style: styles.metricLabel }, "Transactions")]),
    ]));
    if (payments.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No payment records on file."));
    } else {
      body.push(Table("payments",
        ["Description", "Amount", "Status", "Date", "Refund"],
        [34, 16, 16, 18, 16],
        payments.map((p: any) => [
          p.description || "—", money(p.amount, p.currency), p.status, fmtDate(p.created_at),
          p.refund_amount ? money(p.refund_amount, p.currency) : "—",
        ]),
      ));
    }
  }

  // ── Membership ───────────────────────────────────────────────────────────
  if (data.sections.includes("membership")) {
    body.push(SectionHeading("Membership & Access"));
    const lab = user.lab_sandbox_access;
    const aff = user.affiliation ?? {};
    if (lab) {
      body.push(e(Text, { style: styles.subHeading }, "Labs Sandbox Access"));
      body.push(e(View, { style: styles.fieldGrid }, [
        Field("Status", lab.status), Field("Expires", fmtDate(lab.expires_at)), Field("Auto-renews", lab.cancel_at_period_end ? "No" : "Yes"),
      ]));
    }
    if (aff.institution_name || aff.organization_name) {
      body.push(e(Text, { style: styles.subHeading }, "Institution / Organization Affiliation"));
      body.push(e(View, { style: styles.fieldGrid }, [
        Field("Institution", aff.institution_name), Field("Organization", aff.organization_name),
      ]));
    }
    if (!lab && !aff.institution_name && !aff.organization_name) {
      body.push(e(Text, { style: styles.paragraph }, "No active membership, lab subscription, or institution/organization affiliation — independent student."));
    }
  }

  // ── Communications ───────────────────────────────────────────────────────
  if (data.sections.includes("communications")) {
    body.push(SectionHeading("Communications"));
    body.push(e(View, { key: "comms-notice", style: styles.notice }, e(Text, { style: styles.noticeText },
      "PAII does not currently persist a record of every email actually sent, and has no support-ticket system — the contact form sends an email with no database record. The notifications below are real in-app notifications only, not an email archive.",
    )));
    if (notifications.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No in-app notifications on record."));
    } else {
      body.push(Table("notifications",
        ["Notification", "Type", "Date", "Read"],
        [46, 24, 20, 10],
        notifications.slice(0, 60).map((n: any) => [n.title, n.type, fmtDate(n.created_at), n.read ? "Yes" : "No"]),
      ));
    }
  }

  // ── Admin history ────────────────────────────────────────────────────────
  if (data.sections.includes("admin_history")) {
    body.push(SectionHeading("Administrative History"));
    if (data.auditEntries.length === 0) {
      body.push(e(Text, { style: styles.paragraph }, "No administrative actions recorded against this account."));
    } else {
      body.push(Table("admin-history",
        ["Action", "Administrator", "Date", "Detail"],
        [26, 24, 18, 32],
        data.auditEntries.map((a: any) => [
          a.action.replace(/_/g, " "),
          a.user?.profile ? `${a.user.profile.first_name ?? ""} ${a.user.profile.last_name ?? ""}`.trim() || a.user.email : "System",
          fmtDate(a.created_at),
          a.new_value ? JSON.stringify(a.new_value).slice(0, 60) : (a.old_value ? JSON.stringify(a.old_value).slice(0, 60) : "—"),
        ]),
      ));
    }
  }

  // ── Overall summary ──────────────────────────────────────────────────────
  if (data.sections.includes("summary")) {
    body.push(SectionHeading("Overall User Summary"));
    const summary = [
      `Registered on ${fmtDate(user.created_at)}.`,
      `Enrolled in ${certEnrollments.length} certification program(s) and ${courseEnrollments.length} course(s).`,
      `Completed ${certEnrollments.filter((c: any) => c.status === "completed").length + coursesCompletedCount} of those.`,
      `Earned ${certsIssued} certificate(s).`,
      `Most recent login: ${user.last_login_at ? fmtDateTime(user.last_login_at) : "never logged in"}.`,
      `Total recorded payments: ${money(totalPaid)}${totalRefunded ? ` (${money(totalRefunded)} refunded)` : ""}.`,
      `Current engagement classification: ${engagement.label} (${engagement.rule})`,
    ].join(" ");
    body.push(e(Text, { style: styles.paragraph }, summary));
  }

  if (body.length > 0) sectionPages.push(makePage("Complete User Report", body));

  return e(Document, { title: `PAII User Report — ${fullName}`, author: "PAII Admin Dashboard" }, sectionPages);
}

export async function renderUserReportPdf(data: UserReportData): Promise<Buffer> {
  const doc = buildUserReportDocument(data);
  return renderToBuffer(doc as any);
}
