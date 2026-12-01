// Shared CSV builder for every admin/institution export (users, courses,
// institution rosters, etc). Rows in these exports come straight from
// user-controlled profile fields (first/last name, email, job title...) —
// a cell starting with =, +, -, or @ is interpreted as a formula by Excel/
// Sheets/LibreOffice the instant someone opens the file, so a registrant
// named e.g. `=HYPERLINK("http://evil","click")` would otherwise get their
// "name" executed as a live formula in front of whoever opens the export.
// Prefixing with a bare quote forces spreadsheet apps to treat it as text.
function csvSafeCell(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return [headers, ...rows]
    .map((row) => row.map((cell) => `"${csvSafeCell(String(cell ?? "")).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
}
