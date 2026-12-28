// Pure helpers for the application PDF, kept apart from application-pdf.ts
// because @react-pdf/renderer is ESM-only and can't be loaded by Jest's CJS
// transform: these can be imported (and tested) anywhere.

export type DocumentChecklistRow = {
  label: string;
  attached: boolean;
  fileName: string | null;
  detail: string;
};

export const STATUS_LABELS: Record<string, string> = {
  pending_payment: "Pending payment",
  payment_submitted: "Payment submitted",
  pending_review: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

export const PAYMENT_LABELS: Record<string, string> = {
  pending: "Pending",
  succeeded: "Paid",
  failed: "Failed",
  refunded: "Refunded",
  partially_refunded: "Partially refunded",
};

export const CAREER_LABELS: Record<string, string> = {
  professional: "Professional",
  student: "Student",
  other: "Other",
};

export const NOT_PROVIDED = "Not provided";

export function nd(v: unknown): string {
  if (v === null || v === undefined || v === "") return NOT_PROVIDED;
  return String(v);
}

export function fmtDate(d: unknown): string {
  if (!d) return NOT_PROVIDED;
  const date = new Date(d as string);
  if (isNaN(date.getTime())) return NOT_PROVIDED;
  return date.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

export function fmtDateTime(d: unknown): string {
  if (!d) return NOT_PROVIDED;
  const date = new Date(d as string);
  if (isNaN(date.getTime())) return NOT_PROVIDED;
  return date.toLocaleString("en-CA", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto", timeZoneName: "short" });
}

export function money(amount: unknown): string {
  if (amount === null || amount === undefined || amount === "") return NOT_PROVIDED;
  const n = Number(amount);
  if (isNaN(n)) return NOT_PROVIDED;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}

export function fileSize(bytes: unknown): string {
  const n = Number(bytes);
  if (!bytes || isNaN(n)) return "";
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function asEntries(v: unknown): Record<string, any>[] {
  return Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
}

// "2019 to 2023", "2021 to present", or a single side when only one is known.
export function formatSpan(start: unknown, end: unknown, isCurrent: unknown): string {
  const s = start ? String(start).trim() : "";
  const en = isCurrent ? "Present" : end ? String(end).trim() : "";
  if (s && en) return `${s} to ${en}`;
  if (s) return `From ${s}`;
  if (en) return isCurrent ? "Present" : `Until ${en}`;
  return "Dates not provided";
}

// Every document slot an admin cares about, each saying whether a file is
// attached: the resume from the application form (always listed, so a
// missing one shows as "Not attached"), every supporting document uploaded
// after a document request, and a row for the request itself when one is
// open but nothing has been uploaded yet.
export function buildDocumentChecklist(app: any): DocumentChecklistRow[] {
  const docs: any[] = Array.isArray(app?.documents) ? app.documents : [];
  const resume = docs.filter((d) => d.kind === "resume").slice(-1)[0] ?? null;
  const supporting = docs.filter((d) => d.kind !== "resume");

  const rows: DocumentChecklistRow[] = [
    resume
      ? {
          label: "Resume / CV",
          attached: true,
          fileName: resume.file_name ?? null,
          detail: [fileSize(resume.file_size), resume.uploaded_at ? `uploaded ${fmtDate(resume.uploaded_at)}` : ""].filter(Boolean).join(", "),
        }
      : {
          label: "Resume / CV",
          attached: false,
          fileName: null,
          detail: app?.cv_requested_at
            ? `CV requested ${fmtDate(app.cv_requested_at)}, not uploaded yet`
            : "No resume was attached to the application",
        },
  ];

  supporting.forEach((d, i) => {
    rows.push({
      label: `Supporting document ${i + 1}`,
      attached: true,
      fileName: d.file_name ?? null,
      detail: [fileSize(d.file_size), d.uploaded_at ? `uploaded ${fmtDate(d.uploaded_at)}` : ""].filter(Boolean).join(", "),
    });
  });

  if (supporting.length === 0 && app?.documents_requested) {
    rows.push({
      label: "Requested supporting documents",
      attached: false,
      fileName: null,
      detail: app.documents_requested_at ? `Requested ${fmtDate(app.documents_requested_at)}, nothing uploaded yet` : "Requested, nothing uploaded yet",
    });
  }

  return rows;
}

export function applicationPdfFilename(app: any, now = new Date()): string {
  const slug = (s: unknown) => String(s ?? "").normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  const parts = ["application", slug(app?.certification?.acronym), slug(app?.full_name)].filter(Boolean);
  return `${parts.join("-")}-${now.toISOString().slice(0, 10)}.pdf`;
}

// A Content-Disposition value that keeps the original file name, including
// non-ASCII characters, without letting quotes or line breaks through.
export function attachmentDisposition(filename: string): string {
  const clean = (filename || "download").replace(/[\r\n"\\]/g, "").trim() || "download";
  const ascii = clean.replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
