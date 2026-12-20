"use client";

import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { UploadCloud, Loader2, CheckCircle2, XCircle, Download } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

function parseEmails(text: string): string[] {
  return text.split(/[\n,;]+/).map((e) => e.trim()).filter(Boolean);
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export default function BulkAssignPage() {
  const { accessToken } = useAuthStore();
  const { data: plansData } = useSWR(accessToken ? ["/admin/membership-plans", accessToken] : null, ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r));
  const plans: any[] = plansData ?? [];

  const [emailsText, setEmailsText] = useState("");
  const [planId, setPlanId] = useState("");
  const [complimentary, setComplimentary] = useState(true);
  const [reason, setReason] = useState("");
  const [sendEmails, setSendEmails] = useState(true);
  const [preview, setPreview] = useState<any>(null);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setEmailsText(String(reader.result ?? ""));
    reader.readAsText(file);
  }

  async function doPreview() {
    const emails = parseEmails(emailsText);
    if (emails.length === 0 || !planId) { toast.error("Enter at least one email and select a plan"); return; }
    setLoading(true);
    try {
      const res = await api.post<any>("/admin/memberships/bulk-assign/preview", { emails, plan_id: planId }, accessToken!);
      setPreview(res.data ?? res);
      setReport(null);
    } catch (err: any) {
      toast.error(err.message ?? "Preview failed");
    } finally {
      setLoading(false);
    }
  }

  async function confirmAssign() {
    if (complimentary && !reason.trim()) { toast.error("A reason is required for a complimentary assignment"); return; }
    const emails = parseEmails(emailsText);
    setLoading(true);
    try {
      const res = await api.post<any>("/admin/memberships/bulk-assign", { emails, plan_id: planId, complimentary, reason, send_emails: sendEmails }, accessToken!);
      setReport(res.data ?? res);
      toast.success("Bulk assignment complete");
    } catch (err: any) {
      toast.error(err.message ?? "Bulk assignment failed");
    } finally {
      setLoading(false);
    }
  }

  function downloadReport() {
    if (!report) return;
    const rows: string[][] = [["Email", "Result"]];
    report.succeeded.forEach((e: string) => rows.push([e, "Assigned"]));
    report.not_found.forEach((e: string) => rows.push([e, "No PAII account found"]));
    report.already_member.forEach((e: string) => rows.push([e, "Already has an active membership"]));
    report.invalid.forEach((e: string) => rows.push([e, "Invalid email address"]));
    report.failed.forEach((f: any) => rows.push([f.email, `Failed: ${f.error}`]));
    downloadCsv(`bulk-membership-report-${new Date().toISOString().split("T")[0]}.csv`, rows);
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-display font-black text-navy-900">Bulk Membership Assignment</h1>
        <p className="text-slate-500 text-sm mt-0.5">Upload or paste a list of emails to grant a membership plan to many students at once</p>
      </div>

      <div className="card p-6 space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Upload CSV / Excel (one email per line, or a CSV with an email column)</label>
          <input type="file" accept=".csv,.txt,.xlsx" onChange={handleFile} className="text-sm" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Or paste email addresses</label>
          <textarea className="input-base h-32 resize-none" placeholder="jane@example.com, john@example.com…" value={emailsText} onChange={(e) => setEmailsText(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Membership Plan</label>
          <select className="input-base" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">Select a plan…</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={complimentary} onChange={(e) => setComplimentary(e.target.checked)} /> Complimentary (no payment)
        </label>
        {complimentary && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Reason *</label>
            <input className="input-base" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Corporate partnership promotion" />
          </div>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={sendEmails} onChange={(e) => setSendEmails(e.target.checked)} /> Send membership notification emails
        </label>

        <div className="flex gap-2">
          <button onClick={doPreview} disabled={loading} className="btn-outline !py-2 !px-4 !text-xs">
            {loading ? <Loader2 size={12} className="animate-spin" /> : null} Preview
          </button>
          {preview && (
            <button onClick={confirmAssign} disabled={loading} className="btn-primary !py-2 !px-4 !text-xs">
              {loading ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />} Confirm & Assign
            </button>
          )}
        </div>
      </div>

      {preview && !report && (
        <div className="card p-5">
          <p className="text-xs font-bold text-navy-900 uppercase tracking-widest mb-3">Preview — {preview.plan_name}</p>
          <div className="space-y-1">
            {preview.results.map((r: any, i: number) => (
              <div key={i} className="flex items-center justify-between text-sm py-1 border-b border-slate-50 last:border-0">
                <span className="text-slate-700">{r.email}</span>
                <span className={r.status === "ok" ? "text-emerald-600" : "text-amber-600"}>{r.status.replace("_", " ")}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {report && (
        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-widest">Assignment Report</p>
            <button onClick={downloadReport} className="btn-outline !py-1.5 !px-3 !text-xs"><Download size={12} /> Download Report</button>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex items-center gap-2 text-emerald-700"><CheckCircle2 size={14} /> {report.succeeded.length} assigned</div>
            <div className="flex items-center gap-2 text-slate-500"><XCircle size={14} /> {report.not_found.length} not found</div>
            <div className="flex items-center gap-2 text-amber-600"><XCircle size={14} /> {report.already_member.length} already members</div>
            <div className="flex items-center gap-2 text-red-500"><XCircle size={14} /> {report.invalid.length} invalid</div>
          </div>
        </div>
      )}
    </div>
  );
}
