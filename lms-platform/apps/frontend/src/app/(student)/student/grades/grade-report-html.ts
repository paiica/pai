// The learner's downloadable Grade Report: a complete, self-contained HTML
// document opened in a new window and sent to the browser's print dialog
// ("Save as PDF"). It carries its own styles instead of loading Tailwind from
// a CDN, so the PAII branding prints exactly the same everywhere and does not
// depend on a third-party script or on the site's custom colour names.

export type ReportItem = {
  type: "quiz" | "assignment" | string;
  /** "project" (assignment) or "course_exam" (quiz); null = plain. */
  assessment_kind?: string | null;
  title: string;
  score?: number | null;
  passed?: boolean | null;
  passing_score?: number | null;
  grade?: number | null;
  max_score?: number | null;
};

/** The Type column: Course exam / Project when the lesson is labelled so. */
export function itemTypeLabel(i: ReportItem, L: Pick<ReportLabels, "quiz" | "assignment" | "project" | "courseExam">): string {
  if (i.type === "quiz") return i.assessment_kind === "course_exam" ? L.courseExam : L.quiz;
  return i.assessment_kind === "project" ? L.project : L.assignment;
}

export type ReportGroup = {
  key: string;
  title: string;
  certLabel: string;
  completed_at: string | null;
  gradePercentage: number | null;
  passed: boolean | null;
  statusLabel: string;
  items: ReportItem[];
};

export type ReportLabels = {
  institute: string;
  eyebrow: string;
  title: string;
  student: string;
  email: string;
  scope: string;
  issued: string;
  reference: string;
  summary: string;
  overallAverage: string;
  coursesPassed: string;
  quizzesPassed: string;
  assignmentsGraded: string;
  coursesAndContent: string;
  name: string;
  certification: string;
  completed: string;
  grade: string;
  status: string;
  assessmentDetail: string;
  assessment: string;
  type: string;
  score: string;
  result: string;
  quiz: string;
  assignment: string;
  project: string;
  courseExam: string;
  passed: string;
  notPassed: string;
  notYetGraded: string;
  passMark: (score: number) => string;
  gradingNotes: string;
  gradingNotesBody: string;
  recordStatement: string;
  footer: string;
};

export type ReportInput = {
  logoUrl: string;
  studentName: string;
  email: string;
  scope: string;
  issuedOn: string;
  reference: string;
  groups: ReportGroup[];
  overallAverage: number | null;
  coursesPassed: number;
  coursesTotal: number;
  quizzesPassed: number;
  quizzesTotal: number;
  assignmentsGraded: number;
  assignmentsTotal: number;
  formatDate: (d: string | null) => string;
  labels: ReportLabels;
  dir: "ltr" | "rtl";
  lang: string;
};

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function itemPct(i: ReportItem): number | null {
  if (i.type === "quiz") return i.score ?? null;
  if (i.grade === null || i.grade === undefined) return null;
  return Math.round((i.grade / (i.max_score || 100)) * 100);
}

function itemPassed(i: ReportItem): boolean | null {
  if (i.type === "quiz") return i.passed ?? null;
  const pct = itemPct(i);
  return pct === null ? null : pct >= 50;
}

function pill(text: string, tone: "pass" | "fail" | "neutral"): string {
  return `<span class="pill pill-${tone}">${esc(text)}</span>`;
}

/** A stable, human-readable reference for this report. */
export function gradeReportReference(userId: string | undefined, date = new Date()): string {
  const d = date.toISOString().slice(0, 10).replace(/-/g, "");
  const u = (userId ?? "").replace(/-/g, "").slice(0, 6).toUpperCase() || "STUDNT";
  return `GR-${d}-${u}`;
}

export function buildGradeReportHtml(r: ReportInput): string {
  const L = r.labels;

  const courseRows = r.groups.map((g) => {
    const tone = g.passed ? "pass" : g.passed === false && g.completed_at ? "fail" : "neutral";
    return `<tr>
      <td class="strong">${esc(g.title)}</td>
      <td>${esc(g.certLabel)}</td>
      <td class="nowrap">${esc(g.completed_at ? r.formatDate(g.completed_at) : "—")}</td>
      <td class="num strong">${g.gradePercentage != null ? `${g.gradePercentage}%` : "—"}</td>
      <td>${g.statusLabel && g.statusLabel !== "—" ? pill(g.statusLabel, tone) : "—"}</td>
    </tr>`;
  }).join("");

  const detail = r.groups.filter((g) => g.items.length > 0).map((g) => {
    const rows = g.items.map((i) => {
      const pct = itemPct(i);
      const passed = itemPassed(i);
      const score = pct === null
        ? `<span class="muted">${esc(L.notYetGraded)}</span>`
        : i.type === "quiz" ? `${i.score}%` : `${i.grade}/${i.max_score ?? 100}`;
      const result = passed === null ? "—" : pill(passed ? L.passed : L.notPassed, passed ? "pass" : "fail");
      const mark = i.type === "quiz" && i.passing_score ? `<div class="sub">${esc(L.passMark(i.passing_score))}</div>` : "";
      return `<tr>
        <td>${esc(i.title)}${mark}</td>
        <td class="nowrap">${esc(itemTypeLabel(i, L))}</td>
        <td class="num strong">${score}</td>
        <td>${result}</td>
      </tr>`;
    }).join("");
    return `<section class="detail-group">
      <div class="detail-head">
        <span class="detail-title">${esc(g.title)}</span>
        <span class="detail-grade">${g.gradePercentage != null ? `${g.gradePercentage}%` : ""}</span>
      </div>
      <table class="grid compact">
        <thead><tr><th>${esc(L.assessment)}</th><th style="width:16%">${esc(L.type)}</th><th class="num" style="width:14%">${esc(L.score)}</th><th style="width:18%">${esc(L.result)}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
  }).join("");

  const stat = (label: string, value: string, accent = false) =>
    `<div class="stat${accent ? " stat-accent" : ""}"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div></div>`;

  return `<!DOCTYPE html>
<html lang="${esc(r.lang)}" dir="${r.dir}">
<head>
<meta charset="utf-8">
<title>${esc(L.title)} — ${esc(r.studentName)} — ${esc(r.reference)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, "Segoe UI", sans-serif; color: #171527; font-size: 10.5pt; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #fff; }
  .sheet { max-width: 780px; margin: 0 auto; padding: 0; }
  @media screen { body { background: #eef1f4; } .sheet { background: #fff; margin: 24px auto; padding: 44px 48px 64px; box-shadow: 0 10px 40px rgba(15,23,42,.12); } }
  .accent { height: 5px; background: #0d9488; position: relative; margin-bottom: 26px; }
  .accent::after { content: ""; position: absolute; left: 0; top: 5px; width: 150px; height: 2px; background: #0f766e; }
  [dir="rtl"] .accent::after { left: auto; right: 0; }
  header.top { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding-bottom: 16px; border-bottom: 1px solid #e4e0d8; }
  header.top img { height: 34px; width: auto; display: block; }
  .top-right { text-align: end; }
  .top-right .inst { font-size: 8pt; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: #0f766e; }
  .top-right .ref { font-size: 8pt; color: #8a86a3; margin-top: 3px; letter-spacing: .03em; }
  .title-block { margin: 26px 0 18px; }
  .eyebrow { font-size: 8pt; font-weight: 700; letter-spacing: .2em; text-transform: uppercase; color: #0d9488; margin-bottom: 6px; }
  h1 { font-size: 24pt; line-height: 1.15; margin: 0; font-weight: 800; letter-spacing: -.01em; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #e4e0d8; border-radius: 6px; background: #f6f4f0; margin-bottom: 22px; }
  .meta > div { padding: 10px 12px; border-inline-end: 1px solid #e4e0d8; min-width: 0; }
  .meta > div:last-child { border-inline-end: 0; }
  .k { font-size: 7pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #8a86a3; margin-bottom: 3px; }
  .v { font-size: 10pt; font-weight: 700; overflow-wrap: anywhere; }
  h2 { display: flex; align-items: baseline; gap: 10px; font-size: 12.5pt; margin: 26px 0 10px; padding-bottom: 6px; border-bottom: 1px solid #e4e0d8; break-after: avoid; }
  h2 .n { color: #0d9488; font-size: 9.5pt; font-weight: 800; letter-spacing: .06em; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
  .stat { border: 1px solid #e4e0d8; border-radius: 6px; padding: 12px 14px; break-inside: avoid; }
  .stat-accent { background: #0f766e; border-color: #0f766e; color: #fff; }
  .stat-label { font-size: 7pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #8a86a3; }
  .stat-accent .stat-label { color: #99f6e4; }
  .stat-value { font-size: 18pt; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  table.grid { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  table.grid thead th { background: #171527; color: #fff; font-size: 7.5pt; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; text-align: start; padding: 8px 10px; }
  table.grid tbody td { padding: 8px 10px; border-bottom: 1px solid #ece8e2; vertical-align: top; }
  table.grid tbody tr:nth-child(even) td { background: #faf9f7; }
  table.grid tr { break-inside: avoid; }
  table.compact tbody td { padding: 6px 10px; }
  .num { text-align: end !important; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .strong { font-weight: 700; }
  .nowrap { white-space: nowrap; }
  .muted { color: #8a86a3; font-weight: 400; }
  .sub { font-size: 8pt; color: #8a86a3; margin-top: 1px; }
  .pill { display: inline-block; font-size: 8pt; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
  .pill-pass { background: #ecfdf5; color: #047857; }
  .pill-fail { background: #fef2f2; color: #b91c1c; }
  .pill-neutral { background: #f1f5f9; color: #475569; }
  .detail-group { margin-bottom: 14px; break-inside: avoid; }
  .detail-head { display: flex; justify-content: space-between; align-items: baseline; border-inline-start: 3px solid #0d9488; padding: 2px 10px; margin-bottom: 6px; }
  .detail-title { font-weight: 700; font-size: 10pt; }
  .detail-grade { font-weight: 800; color: #0f766e; font-variant-numeric: tabular-nums; }
  .notes { margin-top: 24px; display: grid; grid-template-columns: 1fr; gap: 10px; break-inside: avoid; }
  .note { border: 1px solid #99f6e4; background: #f0fdfa; border-radius: 6px; padding: 12px 14px; font-size: 8.5pt; color: #403d57; }
  .note .k { color: #0f766e; }
  footer.run { margin-top: 28px; display: flex; justify-content: space-between; gap: 16px; font-size: 7.5pt; color: #8a86a3; border-top: 1px solid #e4e0d8; padding-top: 6px; break-inside: avoid; }
  footer.run b { color: #55516f; }
</style>
</head>
<body>
<div class="sheet">
  <div class="accent"></div>
  <header class="top">
    <img src="${esc(r.logoUrl)}" alt="PAII">
    <div class="top-right">
      <div class="inst">${esc(L.institute)}</div>
      <div class="ref">${esc(L.reference)} ${esc(r.reference)}</div>
    </div>
  </header>

  <div class="title-block">
    <div class="eyebrow">${esc(L.eyebrow)}</div>
    <h1>${esc(L.title)}</h1>
  </div>

  <div class="meta">
    <div><div class="k">${esc(L.student)}</div><div class="v">${esc(r.studentName)}</div></div>
    <div><div class="k">${esc(L.email)}</div><div class="v">${esc(r.email || "—")}</div></div>
    <div><div class="k">${esc(L.scope)}</div><div class="v">${esc(r.scope)}</div></div>
    <div><div class="k">${esc(L.issued)}</div><div class="v">${esc(r.issuedOn)}</div></div>
  </div>

  <h2><span class="n">01</span>${esc(L.summary)}</h2>
  <div class="stats">
    ${stat(L.overallAverage, r.overallAverage != null ? `${r.overallAverage}%` : "—", true)}
    ${stat(L.coursesPassed, `${r.coursesPassed} / ${r.coursesTotal}`)}
    ${stat(L.quizzesPassed, `${r.quizzesPassed} / ${r.quizzesTotal}`)}
    ${stat(L.assignmentsGraded, `${r.assignmentsGraded} / ${r.assignmentsTotal}`)}
  </div>

  <h2><span class="n">02</span>${esc(L.coursesAndContent)}</h2>
  <table class="grid">
    <thead><tr>
      <th>${esc(L.name)}</th><th style="width:15%">${esc(L.certification)}</th><th style="width:17%">${esc(L.completed)}</th><th class="num" style="width:10%">${esc(L.grade)}</th><th style="width:15%">${esc(L.status)}</th>
    </tr></thead>
    <tbody>${courseRows}</tbody>
  </table>

  ${detail ? `<h2><span class="n">03</span>${esc(L.assessmentDetail)}</h2>${detail}` : ""}

  <div class="notes">
    <div class="note"><div class="k">${esc(L.gradingNotes)}</div>${esc(L.gradingNotesBody)}</div>
    <div class="note">${esc(L.recordStatement)}</div>
  </div>

  <footer class="run">
    <span><b>${esc(L.institute)}</b> · ${esc(L.footer)}</span>
    <span>${esc(r.reference)}</span>
  </footer>
</div>
</body>
</html>`;
}
