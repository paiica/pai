// The full certification application as a downloadable PDF for admins:
// every field the applicant filled in, each education and work experience
// entry, payment and review status, and a checklist of attached documents
// that says plainly whether each one is attached.
//
// Branded as a PAII record: the teal wordmark and a document reference on
// every page, a summary strip up front, numbered sections, and a closing
// record statement with the corporate seal.
//
// Same convention as user-report-pdf.ts: @react-pdf/renderer, written with
// React.createElement (no JSX) so the backend needs no JSX transform.
import * as React from "react";
import { Document, Page, Text, View, Image, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import {
  STATUS_LABELS, PAYMENT_LABELS, CAREER_LABELS, NOT_PROVIDED,
  nd, fmtDate, fmtDateTime, money, asEntries, formatSpan, buildDocumentChecklist,
} from "./application-pdf-helpers";
import { PAII_LOGO_PNG, PAII_LOGO_ASPECT, PAII_SEAL_PNG } from "../../common/brand/paii-brand-images";

const e = React.createElement;

const TEAL = "#0d9488";
const TEAL_DARK = "#0f766e";
const TEAL_TINT = "#f0fdfa";
const TEAL_BORDER = "#99f6e4";
const INK = "#171527";
const INK_MUTED = "#55516f";
const INK_FAINT = "#8a86a3";
const SAND = "#f6f4f0";
const SAND_BORDER = "#e4e0d8";
const GREEN = "#047857";
const GREEN_TINT = "#ecfdf5";
const RED = "#b91c1c";
const RED_TINT = "#fef2f2";
const AMBER = "#b45309";
const AMBER_TINT = "#fffbeb";

const PAGE_X = 44;
const LOGO_H = 20;

const styles = StyleSheet.create({
  page: { paddingTop: 84, paddingBottom: 64, paddingHorizontal: PAGE_X, fontSize: 9, fontFamily: "Helvetica", color: INK },

  // Running header and footer, on every page.
  accentBar: { position: "absolute", top: 0, left: 0, right: 0, height: 5, backgroundColor: TEAL },
  accentBarDark: { position: "absolute", top: 5, left: 0, width: 140, height: 2, backgroundColor: TEAL_DARK },
  runHeader: { position: "absolute", top: 22, left: PAGE_X, right: PAGE_X, height: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 0.75, borderBottomColor: SAND_BORDER, paddingBottom: 10 },
  runHeaderRight: { alignItems: "flex-end" },
  runHeaderTag: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: TEAL_DARK, textTransform: "uppercase", letterSpacing: 1.4 },
  runHeaderRef: { fontSize: 7, color: INK_FAINT, marginTop: 2, letterSpacing: 0.4 },
  runFooter: { position: "absolute", bottom: 22, left: PAGE_X, right: PAGE_X, borderTopWidth: 0.75, borderTopColor: SAND_BORDER, paddingTop: 7 },
  runFooterRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  runFooterStrong: { fontSize: 7, fontFamily: "Helvetica-Bold", color: INK_MUTED, letterSpacing: 0.3 },
  runFooterText: { fontSize: 6.5, color: INK_FAINT, marginTop: 2 },

  // Title block.
  eyebrow: { fontSize: 8, fontFamily: "Helvetica-Bold", color: TEAL, textTransform: "uppercase", letterSpacing: 1.6, marginBottom: 5 },
  title: { fontSize: 22, fontFamily: "Helvetica-Bold", color: INK, marginBottom: 3 },
  subtitle: { fontSize: 10, color: INK_MUTED, marginBottom: 14 },

  summary: { flexDirection: "row", borderWidth: 0.75, borderColor: SAND_BORDER, borderRadius: 4, backgroundColor: SAND, marginBottom: 6 },
  summaryCell: { flex: 1, paddingVertical: 9, paddingHorizontal: 10, borderRightWidth: 0.75, borderRightColor: SAND_BORDER },
  summaryCellLast: { flex: 1, paddingVertical: 9, paddingHorizontal: 10 },
  summaryLabel: { fontSize: 6.5, fontFamily: "Helvetica-Bold", color: INK_FAINT, textTransform: "uppercase", letterSpacing: 0.9, marginBottom: 4 },
  summaryValue: { fontSize: 9.5, fontFamily: "Helvetica-Bold", color: INK },
  pill: { alignSelf: "flex-start", borderRadius: 8, paddingVertical: 2, paddingHorizontal: 7, fontSize: 8, fontFamily: "Helvetica-Bold" },

  // Sections.
  sectionHead: { flexDirection: "row", alignItems: "flex-end", marginTop: 18, marginBottom: 9, borderBottomWidth: 0.75, borderBottomColor: SAND_BORDER, paddingBottom: 5 },
  sectionNum: { fontSize: 9, fontFamily: "Helvetica-Bold", color: TEAL, marginRight: 8, letterSpacing: 0.5 },
  sectionTitle: { fontSize: 11.5, fontFamily: "Helvetica-Bold", color: INK, letterSpacing: 0.2 },
  sectionCount: { fontSize: 8.5, color: INK_FAINT, marginLeft: 6 },

  paragraph: { fontSize: 9, color: INK, lineHeight: 1.5, marginBottom: 6 },
  muted: { fontSize: 8.5, color: INK_MUTED, marginBottom: 6 },
  label: { fontSize: 6.8, fontFamily: "Helvetica-Bold", color: INK_FAINT, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 2 },
  value: { fontSize: 9, color: INK, marginBottom: 8 },

  fieldGrid: { flexDirection: "row", flexWrap: "wrap" },
  fieldCell: { width: "33.33%", paddingRight: 10 },
  fieldCellWide: { width: "66.66%", paddingRight: 10 },

  entry: { borderLeftWidth: 2, borderLeftColor: TEAL_BORDER, paddingLeft: 10, paddingVertical: 4, marginBottom: 8 },
  entryTitle: { fontSize: 9.5, fontFamily: "Helvetica-Bold", color: INK, marginBottom: 2 },
  entryMeta: { fontSize: 8, color: INK_MUTED, marginBottom: 3 },

  notice: { flexDirection: "row", backgroundColor: AMBER_TINT, borderWidth: 0.75, borderColor: "#fcd34d", borderLeftWidth: 3, borderLeftColor: AMBER, borderRadius: 3, padding: 9, marginTop: 8, marginBottom: 4 },
  noticeText: { fontSize: 8.5, color: "#78350f", lineHeight: 1.45 },

  table: { borderWidth: 0.75, borderColor: SAND_BORDER, borderRadius: 3, marginBottom: 10 },
  tableHeaderRow: { flexDirection: "row", backgroundColor: INK, paddingVertical: 6 },
  tableRow: { flexDirection: "row", borderTopWidth: 0.75, borderTopColor: SAND_BORDER, paddingVertical: 6 },
  tableRowAlt: { flexDirection: "row", borderTopWidth: 0.75, borderTopColor: SAND_BORDER, paddingVertical: 6, backgroundColor: SAND },
  tableHeaderCell: { fontSize: 7, fontFamily: "Helvetica-Bold", color: "#ffffff", textTransform: "uppercase", letterSpacing: 0.8, paddingHorizontal: 8 },
  tableCell: { fontSize: 8.5, color: INK, paddingHorizontal: 8 },

  // Closing record statement.
  record: { flexDirection: "row", alignItems: "center", marginTop: 22, borderWidth: 0.75, borderColor: TEAL_BORDER, backgroundColor: TEAL_TINT, borderRadius: 4, padding: 12 },
  seal: { width: 58, height: 58, marginRight: 14 },
  recordTitle: { fontSize: 8, fontFamily: "Helvetica-Bold", color: TEAL_DARK, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: 4 },
  recordText: { fontSize: 8, color: INK_MUTED, lineHeight: 1.5 },
});

export type ApplicationPdfInput = {
  application: any;
  reviewerName?: string | null;
  referredBy?: { name: string; email: string; referral_code?: string | null } | null;
  promoAffiliate?: { name: string; email: string } | null;
  generatedByName: string;
  generatedAt: Date;
};

type Tone = { color: string; backgroundColor: string };
const TONE_GREEN: Tone = { color: GREEN, backgroundColor: GREEN_TINT };
const TONE_RED: Tone = { color: RED, backgroundColor: RED_TINT };
const TONE_AMBER: Tone = { color: AMBER, backgroundColor: AMBER_TINT };
const TONE_NEUTRAL: Tone = { color: INK_MUTED, backgroundColor: "#ffffff" };

function statusTone(status: string): Tone {
  if (status === "approved") return TONE_GREEN;
  if (status === "rejected" || status === "withdrawn") return TONE_RED;
  if (status === "pending_payment" || status === "payment_submitted" || status === "pending_review") return TONE_AMBER;
  return TONE_NEUTRAL;
}

function paymentTone(status: string): Tone {
  if (status === "succeeded") return TONE_GREEN;
  if (status === "failed") return TONE_RED;
  if (status === "refunded" || status === "partially_refunded" || status === "pending") return TONE_AMBER;
  return TONE_NEUTRAL;
}

/** Short, stable document reference derived from the application id. */
export function applicationReference(id: unknown): string {
  return `APP-${String(id ?? "").replace(/-/g, "").slice(0, 8).toUpperCase() || "UNKNOWN"}`;
}

function Field(key: string, label: string, value: string, wide = false) {
  return e(View, { key, style: wide ? styles.fieldCellWide : styles.fieldCell, wrap: false }, [
    e(Text, { key: "l", style: styles.label }, label),
    e(Text, { key: "v", style: styles.value }, value),
  ]);
}

function Grid(key: string, fields: React.ReactElement[]) {
  return e(View, { key, style: styles.fieldGrid }, fields);
}

function Section(key: string, num: number, title: string, count?: number) {
  return e(View, { key, style: styles.sectionHead, minPresenceAhead: 60, wrap: false }, [
    e(Text, { key: "n", style: styles.sectionNum }, String(num).padStart(2, "0")),
    e(Text, { key: "t", style: styles.sectionTitle }, title),
    ...(count !== undefined ? [e(Text, { key: "c", style: styles.sectionCount }, `(${count})`)] : []),
  ]);
}

function SummaryCell(key: string, label: string, value: string, tone?: Tone, last = false) {
  return e(View, { key, style: last ? styles.summaryCellLast : styles.summaryCell }, [
    e(Text, { key: "l", style: styles.summaryLabel }, label),
    tone
      ? e(Text, { key: "v", style: [styles.pill, tone] }, value)
      : e(Text, { key: "v", style: styles.summaryValue }, value),
  ]);
}

export function buildApplicationDocument(input: ApplicationPdfInput) {
  const app = input.application;
  const cert = app.certification ?? {};
  const education = asEntries(app.education_entries);
  const experience = asEntries(app.experience_entries);
  const checklist = buildDocumentChecklist(app);
  const requiredDocs: string[] = Array.isArray(cert.required_documents) ? cert.required_documents : [];
  const ref = applicationReference(app.id);
  const certName = [cert.acronym, cert.title].filter(Boolean).join(" — ") || "Certification";

  const body: React.ReactElement[] = [];
  let n = 0;

  // ── Title and summary ──
  body.push(e(Text, { key: "eyebrow", style: styles.eyebrow }, "Certification application record"));
  body.push(e(Text, { key: "title", style: styles.title }, app.full_name || "Applicant"));
  body.push(e(Text, { key: "subtitle", style: styles.subtitle }, certName));
  body.push(e(View, { key: "summary", style: styles.summary, wrap: false }, [
    SummaryCell("s1", "Application status", STATUS_LABELS[app.status] ?? nd(app.status), statusTone(app.status)),
    SummaryCell("s2", "Payment", PAYMENT_LABELS[app.payment_status] ?? nd(app.payment_status), paymentTone(app.payment_status)),
    SummaryCell("s3", "Submitted", fmtDate(app.created_at)),
    SummaryCell("s4", "Reference", ref, undefined, true),
  ]));

  if (app.eligibility_flagged) {
    const mins = [
      cert.min_years_experience != null ? `${cert.min_years_experience}+ years of experience` : "",
      cert.min_training_hours != null ? `${cert.min_training_hours}+ training hours` : "",
    ].filter(Boolean).join(" and ");
    body.push(e(View, { key: "elig", style: styles.notice, wrap: false },
      e(View, { style: { flex: 1 } }, [
        e(Text, { key: "t", style: [styles.noticeText, { fontFamily: "Helvetica-Bold", marginBottom: 2 }] }, "Eligibility flagged for manual review"),
        e(Text, { key: "r", style: styles.noticeText }, nd(app.eligibility_flag_reason)),
        ...(mins ? [e(Text, { key: "m", style: styles.noticeText }, `This certification requires ${mins}.`)] : []),
      ]),
    ));
  }

  // ── Applicant ──
  body.push(Section("h-personal", ++n, "Applicant"));
  body.push(Grid("g-personal", [
    Field("name", "Full name", nd(app.full_name)),
    Field("email", "Email", nd(app.email)),
    Field("phone", "Phone", nd(app.phone)),
    Field("dob", "Date of birth", fmtDate(app.date_of_birth)),
    Field("gender", "Gender", nd(app.gender)),
    Field("country", "Country", nd(app.country)),
  ]));

  // ── Professional ──
  body.push(Section("h-prof", ++n, "Professional background"));
  body.push(Grid("g-prof", [
    Field("career", "Career status", nd(app.career_status ? CAREER_LABELS[app.career_status] ?? app.career_status : null)),
    Field("job", "Job title", nd(app.job_title)),
    Field("company", "Company", nd(app.company)),
    Field("years", "Years of experience", app.years_experience != null ? `${app.years_experience}` : NOT_PROVIDED),
    Field("hours", "Training hours", app.training_hours != null ? `${app.training_hours}` : NOT_PROVIDED),
    Field("linkedin", "LinkedIn", nd(app.linkedin_url)),
  ]));

  // ── Education ──
  body.push(Section("h-edu", ++n, "Education", education.length));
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
      e(Text, { key: "i", style: [styles.paragraph, { marginBottom: 2 }] }, nd(ed.institution)),
      e(Text, { key: "d", style: styles.entryMeta }, formatSpan(ed.start_year, ed.end_year, ed.is_current)),
    ]));
  });

  // ── Experience ──
  body.push(Section("h-exp", ++n, "Work experience", experience.length));
  if (experience.length === 0) {
    body.push(e(Text, { key: "exp-none", style: styles.muted }, "No work experience entries were added."));
  }
  experience.forEach((ex, i) => {
    body.push(e(View, { key: `exp-${i}`, style: styles.entry }, [
      e(Text, { key: "t", style: styles.entryTitle }, [ex.title, ex.company].filter(Boolean).join(" at ") || "Role not provided"),
      e(Text, { key: "m", style: styles.entryMeta }, [formatSpan(ex.start_date, ex.end_date, ex.is_current), ex.location].filter(Boolean).join(" · ")),
      e(Text, { key: "d", style: [styles.paragraph, { marginBottom: 0 }] }, ex.description ? String(ex.description) : "No description provided."),
    ]));
  });

  // ── Motivation ──
  body.push(Section("h-mot", ++n, "Motivation and referral"));
  body.push(e(Text, { key: "mot-l", style: styles.label }, "Motivation"));
  body.push(e(Text, { key: "mot", style: [styles.paragraph, { marginBottom: 10 }] }, nd(app.motivation)));
  body.push(Grid("g-heard", [
    Field("heard", "How they heard about PAII", nd(app.how_heard)),
    Field("ref", "Referred by", input.referredBy
      ? `${input.referredBy.name} (${input.referredBy.email}${input.referredBy.referral_code ? `, code ${input.referredBy.referral_code}` : ""})`
      : "No referral", true),
  ]));

  // ── Documents ──
  const attachedCount = checklist.filter((r) => r.attached).length;
  body.push(Section("h-docs", ++n, "Supporting documents", checklist.length));
  body.push(e(Text, { key: "docs-sum", style: styles.muted }, `${attachedCount} of ${checklist.length} attached.`));
  body.push(e(View, { key: "docs-table", style: styles.table }, [
    e(View, { key: "h", style: styles.tableHeaderRow, wrap: false }, [
      e(Text, { key: "a", style: [styles.tableHeaderCell, { width: "28%" }] }, "Document"),
      e(Text, { key: "b", style: [styles.tableHeaderCell, { width: "16%" }] }, "Status"),
      e(Text, { key: "c", style: [styles.tableHeaderCell, { width: "56%" }] }, "File"),
    ]),
    ...checklist.map((row, i) =>
      e(View, { key: `r-${i}`, style: i % 2 ? styles.tableRowAlt : styles.tableRow, wrap: false }, [
        e(Text, { key: "a", style: [styles.tableCell, { width: "28%", fontFamily: "Helvetica-Bold" }] }, row.label),
        e(Text, { key: "b", style: [styles.tableCell, { width: "16%", fontFamily: "Helvetica-Bold", color: row.attached ? GREEN : RED }] }, row.attached ? "Attached" : "Not attached"),
        e(Text, { key: "c", style: [styles.tableCell, { width: "56%", color: INK_MUTED }] }, [row.fileName, row.detail].filter(Boolean).join(" · ") || "—"),
      ]),
    ),
  ]));
  body.push(Grid("g-docreq", [
    Field("cvreq", "CV requested", app.cv_requested_at ? `Yes, ${fmtDate(app.cv_requested_at)}` : "No open request"),
    Field("dreq", "Documents requested", app.documents_requested ? `Yes, ${fmtDate(app.documents_requested_at)}` : "No open request"),
    Field("dmsg", "Request message", nd(app.documents_request_message), true),
  ]));
  if (requiredDocs.length > 0) {
    body.push(e(Text, { key: "req-l", style: styles.label }, `Documents listed for ${cert.acronym ?? "this certification"}`));
    body.push(e(Text, { key: "req", style: styles.paragraph }, requiredDocs.map((d) => `•  ${d}`).join("\n")));
  }

  // ── Payment and review ──
  body.push(Section("h-pay", ++n, "Payment and review"));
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

  // ── Record statement ──
  body.push(e(View, { key: "record", style: styles.record, wrap: false }, [
    e(Image, { key: "seal", src: PAII_SEAL_PNG, style: styles.seal }),
    e(View, { key: "txt", style: { flex: 1 } }, [
      e(Text, { key: "t", style: styles.recordTitle }, "Record statement"),
      e(Text, { key: "b", style: styles.recordText },
        `This record was compiled directly from the Professional AI Institute's application system and reflects application ${ref} as it stood on ${fmtDateTime(input.generatedAt)}. ` +
        `It was generated by ${input.generatedByName} for authorised PAII review and must not be shared outside the Institute.`),
    ]),
  ]));

  return e(Document, { title: `Application ${ref} — ${app.full_name ?? ""}`, author: "Professional AI Institute (PAII)", subject: `Certification application — ${certName}`, creator: "PAII" },
    e(Page, { size: "A4", style: styles.page }, [
      e(View, { key: "bar", style: styles.accentBar, fixed: true }),
      e(View, { key: "bar2", style: styles.accentBarDark, fixed: true }),
      e(View, { key: "hdr", style: styles.runHeader, fixed: true }, [
        e(Image, { key: "logo", src: PAII_LOGO_PNG, style: { height: LOGO_H, width: LOGO_H * PAII_LOGO_ASPECT } }),
        e(View, { key: "r", style: styles.runHeaderRight }, [
          e(Text, { key: "t", style: styles.runHeaderTag }, "Certification application"),
          e(Text, { key: "ref", style: styles.runHeaderRef }, `${ref}  ·  ${cert.acronym ?? ""}`.replace(/\s+·\s+$/, "")),
        ]),
      ]),
      ...body,
      e(View, { key: "ftr", style: styles.runFooter, fixed: true }, [
        e(View, { key: "row", style: styles.runFooterRow }, [
          e(Text, { key: "l", style: styles.runFooterStrong }, "Professional AI Institute  ·  Confidential — internal use only"),
          e(Text, {
            key: "p", style: styles.runFooterStrong,
            render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => `Page ${pageNumber} of ${totalPages}`,
          }),
        ]),
        e(Text, { key: "g", style: styles.runFooterText }, `Generated by ${input.generatedByName} on ${fmtDateTime(input.generatedAt)}  ·  Ref ${ref}`),
      ]),
    ]),
  );
}

export async function renderApplicationPdf(input: ApplicationPdfInput): Promise<Buffer> {
  return renderToBuffer(buildApplicationDocument(input) as any);
}
