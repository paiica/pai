// The full certification application as a downloadable PDF for admins:
// every field the applicant filled in, each education and work experience
// entry, payment and review status, and a checklist of attached documents
// that says plainly whether each one is attached.
//
// Same convention as user-report-pdf.ts: @react-pdf/renderer, written with
// React.createElement (no JSX) so the backend needs no JSX transform.
import * as React from "react";
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import {
  STATUS_LABELS, PAYMENT_LABELS, CAREER_LABELS, NOT_PROVIDED,
  nd, fmtDate, fmtDateTime, money, asEntries, formatSpan, buildDocumentChecklist,
} from "./application-pdf-helpers";

const e = React.createElement;

const TEAL = "#0d9488";
const INK = "#171527";
const INK_MUTED = "#55516f";
const SAND = "#ece8e2";
const SAND_BORDER = "#ddd8d0";
const GREEN = "#047857";
const RED = "#b91c1c";

const styles = StyleSheet.create({
  page: { paddingTop: 70, paddingBottom: 56, paddingHorizontal: 40, fontSize: 9, fontFamily: "Helvetica", color: INK },

  fixedHeader: { position: "absolute", top: 0, left: 0, right: 0, height: 50, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 40, borderBottomWidth: 1, borderBottomColor: SAND_BORDER },
  fixedHeaderBrand: { fontSize: 11, fontFamily: "Helvetica-Bold", color: INK },
  fixedHeaderTag: { fontSize: 8, color: TEAL, textTransform: "uppercase", letterSpacing: 1 },
  fixedFooter: { position: "absolute", bottom: 0, left: 0, right: 0, height: 40, justifyContent: "center", paddingHorizontal: 40, borderTopWidth: 1, borderTopColor: SAND_BORDER },
  fixedFooterRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  fixedFooterText: { fontSize: 7, color: INK_MUTED },

  title: { fontSize: 18, fontFamily: "Helvetica-Bold", color: INK, marginBottom: 2 },
  subtitle: { fontSize: 10, color: INK_MUTED, marginBottom: 10 },

  sectionHeading: { fontSize: 12, fontFamily: "Helvetica-Bold", color: INK, marginTop: 16, marginBottom: 8, paddingBottom: 4, borderBottomWidth: 2, borderBottomColor: TEAL },
  paragraph: { fontSize: 9, color: INK, lineHeight: 1.5, marginBottom: 6 },
  muted: { fontSize: 8.5, color: INK_MUTED, marginBottom: 6 },
  label: { fontSize: 7.5, color: INK_MUTED, textTransform: "uppercase", letterSpacing: 0.5 },
  value: { fontSize: 9, color: INK, marginBottom: 6 },

  fieldGrid: { flexDirection: "row", flexWrap: "wrap" },
  fieldCell: { width: "33%", marginBottom: 8, paddingRight: 8 },
  fieldCellWide: { width: "66%", marginBottom: 8, paddingRight: 8 },

  entry: { borderWidth: 1, borderColor: SAND_BORDER, borderRadius: 4, padding: 8, marginBottom: 6 },
  entryTitle: { fontSize: 9.5, fontFamily: "Helvetica-Bold", color: INK, marginBottom: 2 },
  entryMeta: { fontSize: 8, color: INK_MUTED, marginBottom: 3 },

  notice: { backgroundColor: "#fffbeb", borderWidth: 1, borderColor: "#fde68a", borderRadius: 4, padding: 8, marginBottom: 8 },
  noticeText: { fontSize: 8.5, color: "#78350f", lineHeight: 1.4 },

  table: { borderWidth: 1, borderColor: SAND_BORDER, borderRadius: 4, marginBottom: 10 },
  tableHeaderRow: { flexDirection: "row", backgroundColor: SAND, borderBottomWidth: 1, borderBottomColor: SAND_BORDER, paddingVertical: 5 },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: SAND_BORDER, paddingVertical: 5 },
  tableHeaderCell: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: INK_MUTED, textTransform: "uppercase", paddingHorizontal: 6 },
  tableCell: { fontSize: 8.5, color: INK, paddingHorizontal: 6 },
});

export type ApplicationPdfInput = {
  application: any;
  reviewerName?: string | null;
  referredBy?: { name: string; email: string; referral_code?: string | null } | null;
  promoAffiliate?: { name: string; email: string } | null;
  generatedByName: string;
  generatedAt: Date;
};

function Field(key: string, label: string, value: string, wide = false) {
  return e(View, { key, style: wide ? styles.fieldCellWide : styles.fieldCell }, [
    e(Text, { key: "l", style: styles.label }, label),
    e(Text, { key: "v", style: styles.value }, value),
  ]);
}

function Grid(key: string, fields: React.ReactElement[]) {
  return e(View, { key, style: styles.fieldGrid }, fields);
}

function Heading(key: string, text: string) {
  return e(Text, { key, style: styles.sectionHeading, minPresenceAhead: 40 }, text);
}

export function buildApplicationDocument(input: ApplicationPdfInput) {
  const app = input.application;
  const cert = app.certification ?? {};
  const education = asEntries(app.education_entries);
  const experience = asEntries(app.experience_entries);
  const checklist = buildDocumentChecklist(app);
  const requiredDocs: string[] = Array.isArray(cert.required_documents) ? cert.required_documents : [];

  const body: React.ReactElement[] = [];

  body.push(e(Text, { key: "title", style: styles.title }, app.full_name || "Applicant"));
  body.push(e(Text, { key: "subtitle", style: styles.subtitle },
    `${[cert.acronym, cert.title].filter(Boolean).join(" — ") || "Certification"} · ${STATUS_LABELS[app.status] ?? app.status} · Applied ${fmtDate(app.created_at)}`));

  if (app.eligibility_flagged) {
    const mins = [
      cert.min_years_experience != null ? `${cert.min_years_experience}+ years of experience` : "",
      cert.min_training_hours != null ? `${cert.min_training_hours}+ training hours` : "",
    ].filter(Boolean).join(" and ");
    body.push(e(View, { key: "elig", style: styles.notice }, [
      e(Text, { key: "t", style: [styles.noticeText, { fontFamily: "Helvetica-Bold" }] }, "Eligibility flagged for manual review"),
      e(Text, { key: "r", style: styles.noticeText }, nd(app.eligibility_flag_reason)),
      ...(mins ? [e(Text, { key: "m", style: styles.noticeText }, `This certification requires ${mins}.`)] : []),
    ]));
  }

  // ── Applicant ──
  body.push(Heading("h-personal", "Applicant"));
  body.push(Grid("g-personal", [
    Field("name", "Full name", nd(app.full_name)),
    Field("email", "Email", nd(app.email)),
    Field("phone", "Phone", nd(app.phone)),
    Field("dob", "Date of birth", fmtDate(app.date_of_birth)),
    Field("gender", "Gender", nd(app.gender)),
    Field("country", "Country", nd(app.country)),
  ]));

  // ── Professional ──
  body.push(Heading("h-prof", "Professional background"));
  body.push(Grid("g-prof", [
    Field("career", "Career status", nd(app.career_status ? CAREER_LABELS[app.career_status] ?? app.career_status : null)),
    Field("job", "Job title", nd(app.job_title)),
    Field("company", "Company", nd(app.company)),
    Field("years", "Years of experience", app.years_experience != null ? `${app.years_experience}` : NOT_PROVIDED),
    Field("hours", "Training hours", app.training_hours != null ? `${app.training_hours}` : NOT_PROVIDED),
    Field("linkedin", "LinkedIn", nd(app.linkedin_url)),
  ]));

  // ── Education ──
  body.push(Heading("h-edu", `Education (${education.length})`));
  body.push(Grid("g-edu", [
    Field("uni", "University", nd(app.university)),
    Field("degree", "Degree", nd(app.degree_program)),
    Field("grad", "Graduation year", nd(app.graduation_year)),
  ]));
  if (education.length === 0) {
    body.push(e(Text, { key: "edu-none", style: styles.muted }, "No education entries were added."));
  }
  education.forEach((ed, i) => {
    body.push(e(View, { key: `edu-${i}`, style: styles.entry, wrap: false }, [
      e(Text, { key: "t", style: styles.entryTitle }, [ed.degree, ed.field_of_study].filter(Boolean).join(", ") || "Degree not provided"),
      e(Text, { key: "i", style: styles.paragraph }, nd(ed.institution)),
      e(Text, { key: "d", style: styles.entryMeta }, formatSpan(ed.start_year, ed.end_year, ed.is_current)),
    ]));
  });

  // ── Experience ──
  body.push(Heading("h-exp", `Work experience (${experience.length})`));
  if (experience.length === 0) {
    body.push(e(Text, { key: "exp-none", style: styles.muted }, "No work experience entries were added."));
  }
  experience.forEach((ex, i) => {
    body.push(e(View, { key: `exp-${i}`, style: styles.entry }, [
      e(Text, { key: "t", style: styles.entryTitle }, [ex.title, ex.company].filter(Boolean).join(" at ") || "Role not provided"),
      e(Text, { key: "m", style: styles.entryMeta }, [formatSpan(ex.start_date, ex.end_date, ex.is_current), ex.location].filter(Boolean).join(" · ")),
      e(Text, { key: "d", style: styles.paragraph }, ex.description ? String(ex.description) : "No description provided."),
    ]));
  });

  // ── Motivation ──
  body.push(Heading("h-mot", "Motivation and referral"));
  body.push(e(Text, { key: "mot-l", style: styles.label }, "Motivation"));
  body.push(e(Text, { key: "mot", style: styles.paragraph }, nd(app.motivation)));
  body.push(Grid("g-heard", [
    Field("heard", "How they heard about PAII", nd(app.how_heard)),
    Field("ref", "Referred by", input.referredBy
      ? `${input.referredBy.name} (${input.referredBy.email}${input.referredBy.referral_code ? `, code ${input.referredBy.referral_code}` : ""})`
      : "No referral", true),
  ]));

  // ── Documents ──
  body.push(Heading("h-docs", "Documents"));
  body.push(e(View, { key: "docs-table", style: styles.table }, [
    e(View, { key: "h", style: styles.tableHeaderRow }, [
      e(Text, { key: "a", style: [styles.tableHeaderCell, { width: "26%" }] }, "Document"),
      e(Text, { key: "b", style: [styles.tableHeaderCell, { width: "16%" }] }, "Status"),
      e(Text, { key: "c", style: [styles.tableHeaderCell, { width: "58%" }] }, "File"),
    ]),
    ...checklist.map((row, i) =>
      e(View, { key: `r-${i}`, style: styles.tableRow, wrap: false }, [
        e(Text, { key: "a", style: [styles.tableCell, { width: "26%" }] }, row.label),
        e(Text, { key: "b", style: [styles.tableCell, { width: "16%", fontFamily: "Helvetica-Bold", color: row.attached ? GREEN : RED }] }, row.attached ? "Attached" : "Not attached"),
        e(Text, { key: "c", style: [styles.tableCell, { width: "58%" }] }, [row.fileName, row.detail].filter(Boolean).join(" · ")),
      ]),
    ),
  ]));
  body.push(Grid("g-docreq", [
    Field("dreq", "Documents requested", app.documents_requested ? `Yes, ${fmtDate(app.documents_requested_at)}` : "No open request"),
    Field("dmsg", "Request message", nd(app.documents_request_message), true),
  ]));
  if (requiredDocs.length > 0) {
    body.push(e(Text, { key: "req-l", style: styles.label }, `Documents listed for ${cert.acronym ?? "this certification"}`));
    body.push(e(Text, { key: "req", style: styles.paragraph }, requiredDocs.map((d) => `• ${d}`).join("\n")));
  }

  // ── Payment and review ──
  body.push(Heading("h-pay", "Payment and review"));
  body.push(Grid("g-pay", [
    Field("status", "Application status", STATUS_LABELS[app.status] ?? nd(app.status)),
    Field("pstatus", "Payment status", PAYMENT_LABELS[app.payment_status] ?? nd(app.payment_status)),
    Field("amount", "Amount paid", money(app.amount_paid)),
    Field("paidat", "Paid on", fmtDateTime(app.paid_at)),
    Field("promo", "Promo code", app.promo_code
      ? `${app.promo_code}${input.promoAffiliate ? ` (${input.promoAffiliate.name}'s code)` : ""}`
      : "None"),
    Field("refund", "Refund", app.refunded_at ? `${money(app.refund_amount)} on ${fmtDate(app.refunded_at)}` : "None"),
    Field("reviewer", "Reviewed by", nd(input.reviewerName)),
    Field("reviewedat", "Reviewed on", fmtDateTime(app.reviewed_at)),
    Field("updated", "Last updated", fmtDateTime(app.updated_at)),
  ]));
  if (app.rejection_reason) {
    body.push(e(Text, { key: "rej-l", style: styles.label }, "Rejection reason"));
    body.push(e(Text, { key: "rej", style: styles.paragraph }, String(app.rejection_reason)));
  }

  return e(Document, { title: `Application — ${app.full_name ?? ""}`, author: "PAII" },
    e(Page, { size: "A4", style: styles.page }, [
      e(View, { key: "hdr", style: styles.fixedHeader, fixed: true }, [
        e(Text, { key: "b", style: styles.fixedHeaderBrand }, "PAII"),
        e(Text, { key: "t", style: styles.fixedHeaderTag }, "Certification application"),
      ]),
      ...body,
      e(View, { key: "ftr", style: styles.fixedFooter, fixed: true },
        e(View, { style: styles.fixedFooterRow }, [
          e(Text, { key: "l", style: styles.fixedFooterText }, `Confidential, PAII internal use only · Generated by ${input.generatedByName} on ${fmtDateTime(input.generatedAt)} · Ref ${String(app.id).slice(0, 8)}`),
          e(Text, {
            key: "p", style: styles.fixedFooterText,
            render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => `Page ${pageNumber} of ${totalPages}`,
          }),
        ]),
      ),
    ]),
  );
}

export async function renderApplicationPdf(input: ApplicationPdfInput): Promise<Buffer> {
  return renderToBuffer(buildApplicationDocument(input) as any);
}
