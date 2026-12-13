"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { Loader2, Users2, Copy, RefreshCw, UserPlus, Upload, Link2, GraduationCap, Check, X, Download, Mail, Globe, Receipt } from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

interface SeatTier { id: string; min_seats: number; max_seats: number | null; price_per_seat: string; }
interface SeatLicense {
  seats_purchased: number; seats_used: number; seats_available: number;
  expires_at: string | null; is_expired: boolean; tiers: SeatTier[];
}
interface Invoice {
  id: string; amount: string; currency: string; description: string | null;
  status: "pending" | "succeeded" | "failed" | "refunded" | "partially_refunded";
  stripe_receipt_url: string | null; succeeded_at: string | null; created_at: string;
}

const METHOD_LABEL: Record<string, string> = { domain: "Email domain", manual: "Added manually", csv: "CSV import", invite_link: "Self-service link" };
const METHOD_ICON: Record<string, any> = { domain: Globe, manual: UserPlus, csv: Upload, invite_link: Link2 };

export default function AccessPassPage() {
  const { accessToken, currentInstitutionId } = useAuthStore();
  const [seatCount, setSeatCount] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [buying, setBuying] = useState(false);

  const { data: license, isLoading, mutate } = useSWR(
    accessToken && currentInstitutionId ? [`/institutions/${currentInstitutionId}/access-pass`, accessToken] : null,
    ([url, token]) => api.get<SeatLicense | null>(url, token),
  );

  const seatCountNum = Number(seatCount) || 0;
  // Matched against the cumulative total (seats already purchased + this
  // order), not seatCountNum alone — a small top-up that pushes an
  // institution into a higher volume bracket gets that bracket's rate on
  // the new seats, same as the backend resolves it.
  const cumulativeSeats = (license?.seats_purchased ?? 0) + seatCountNum;
  const matchedTier = license?.tiers.find((t) => cumulativeSeats >= t.min_seats && (t.max_seats == null || cumulativeSeats <= t.max_seats));
  const minSeats = license?.tiers[0]?.min_seats ?? 1;
  const belowMinimum = seatCountNum > 0 && !matchedTier;

  async function buySeats() {
    setBuying(true);
    try {
      const res: any = await api.post<any>(`/payments/institutions/${currentInstitutionId}/seats/checkout`, { seat_count: seatCountNum }, accessToken!);
      const data = res.data ?? res;
      if (!data?.checkout_url) throw new Error("Failed to start checkout");
      window.location.href = data.checkout_url;
    } catch (e: any) {
      toast.error(e.message ?? "Failed to start checkout");
      setBuying(false);
      setConfirming(false);
    }
  }

  if (isLoading) {
    return <div className="p-8 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={28} /></div>;
  }

  if (!license) {
    return (
      <div className="p-6 lg:p-8">
        <div className="card p-12 text-center">
          <GraduationCap size={32} className="text-slate-200 mx-auto mb-3" />
          <p className="font-semibold text-slate-500">Access Pass isn't enabled for your institution</p>
          <p className="text-slate-400 text-sm mt-1">Contact your PAII account manager to turn it on.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-3xl">
      <div className="card p-7">
        <p className="section-label mb-4">Seat Pool</p>
        <div className="grid grid-cols-3 gap-2 sm:gap-4 mb-5">
          <div>
            <p className="text-xl sm:text-2xl font-display font-black text-navy-900">{license.seats_purchased}</p>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">Purchased</p>
          </div>
          <div>
            <p className="text-xl sm:text-2xl font-display font-black text-slate-500">{license.seats_used}</p>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">Used</p>
          </div>
          <div>
            <p className="text-xl sm:text-2xl font-display font-black text-teal-600">{license.seats_available}</p>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">Available</p>
          </div>
        </div>
        {license.expires_at && (
          <p className="text-xs text-slate-400 mb-5">{license.is_expired ? "Expired" : "Renews/expires"} {formatDate(license.expires_at)}</p>
        )}

        <p className="section-label mb-3">Buy More Seats</p>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {license.tiers.map((t) => (
            <span
              key={t.id}
              className={`text-xs font-semibold px-3 py-1.5 rounded-full border ${matchedTier?.id === t.id ? "border-teal-500 bg-teal-50 text-teal-700" : "border-slate-200 text-slate-500"}`}
            >
              {t.min_seats}{t.max_seats ? `–${t.max_seats}` : "+"} seats — ${Number(t.price_per_seat).toFixed(0)}/seat
            </span>
          ))}
        </div>
        <div className="flex items-center gap-2 mb-1.5">
          <input type="number" min={minSeats} value={seatCount} onChange={(e) => setSeatCount(e.target.value)} className="input-base !w-32 text-sm" placeholder={`e.g. ${minSeats}`} aria-label="Number of seats" />
          <button onClick={() => setConfirming(true)} disabled={!seatCountNum || belowMinimum} className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60 flex items-center gap-1.5">
            Buy Seats
          </button>
        </div>
        {belowMinimum ? (
          <p className="text-xs text-amber-600">Minimum purchase is {minSeats} seats.</p>
        ) : matchedTier && seatCountNum > 0 ? (
          <p className="text-xs text-slate-500">${Number(matchedTier.price_per_seat).toFixed(0)}/seat × {seatCountNum} = <span className="font-semibold text-navy-900">${(seatCountNum * Number(matchedTier.price_per_seat)).toLocaleString()}</span></p>
        ) : null}
      </div>

      <AddStudentsSection institutionId={currentInstitutionId!} onChanged={mutate} />
      <RosterSection institutionId={currentInstitutionId!} />
      <InvoicesSection institutionId={currentInstitutionId!} />

      {confirming && matchedTier && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <p className="font-display font-black text-navy-900 text-lg mb-2">Buy {seatCountNum} seats?</p>
            <p className="text-sm text-slate-600 mb-1">
              You'll be charged <span className="font-semibold text-navy-900">${(seatCountNum * Number(matchedTier.price_per_seat)).toLocaleString()}</span> (${Number(matchedTier.price_per_seat).toFixed(0)}/seat) as a one-time payment.
            </p>
            <p className="text-xs text-slate-400 mb-5">Seats are added to your pool as soon as payment completes.</p>
            <div className="flex gap-2">
              <button onClick={() => setConfirming(false)} className="btn-outline !py-2 !px-4 !text-xs flex-1 justify-center">Cancel</button>
              <button onClick={buySeats} disabled={buying} className="btn-primary !py-2 !px-4 !text-xs flex-1 justify-center disabled:opacity-60 flex items-center gap-1.5">
                {buying ? <Loader2 size={12} className="animate-spin" /> : null} Continue to Payment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RosterSection({ institutionId }: { institutionId: string }) {
  const { accessToken } = useAuthStore();
  const { data } = useSWR(
    accessToken ? [`/institutions/${institutionId}/access-pass/redemptions`, accessToken] : null,
    ([url, token]) => api.get<{ redemptions: any[]; by_method: Record<string, number> }>(url, token),
  );

  if (!data || data.redemptions.length === 0) {
    return (
      <div className="card p-7">
        <p className="section-label mb-2">Redeemed Seats</p>
        <p className="text-sm text-slate-400">No one has redeemed a seat yet — add students below to get started.</p>
      </div>
    );
  }

  return (
    <div className="card p-7">
      <p className="section-label mb-3">Redeemed Seats</p>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {Object.entries(data.by_method).map(([method, count]) => {
          const Icon = METHOD_ICON[method] ?? UserPlus;
          return (
            <span key={method} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-full">
              <Icon size={12} /> {METHOD_LABEL[method] ?? method}: {count}
            </span>
          );
        })}
      </div>
      <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
        {data.redemptions.map((r, i) => (
          <div key={i} className="py-2.5 flex items-center justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium text-navy-900 truncate">{r.first_name ? `${r.first_name} ${r.last_name ?? ""}` : r.email}</p>
              <p className="text-xs text-slate-400 truncate">{r.email}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 inline-block">{METHOD_LABEL[r.added_via] ?? r.added_via}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">{formatDateTime(r.redeemed_at)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function InvoicesSection({ institutionId }: { institutionId: string }) {
  const { accessToken } = useAuthStore();
  const { data: invoices } = useSWR(
    accessToken ? [`/institutions/${institutionId}/invoices`, accessToken] : null,
    ([url, token]) => api.get<Invoice[]>(url, token),
  );

  if (!invoices || invoices.length === 0) return null;

  return (
    <div className="card p-6">
      <div className="flex items-center gap-2 mb-1">
        <Receipt size={17} className="text-navy-700" />
        <p className="font-display font-black text-navy-900 text-lg">Billing History</p>
      </div>
      <p className="text-xs text-slate-400 mb-5">Receipts for your Access Pass seat purchases</p>
      <div className="divide-y divide-slate-100">
        {invoices.map((inv) => (
          <div key={inv.id} className="py-3 flex items-center justify-between text-sm gap-3">
            <div className="min-w-0">
              <p className="font-medium text-navy-900 truncate">{inv.description ?? "Access Pass seats"}</p>
              <p className="text-xs text-slate-400 mt-0.5">{formatDate(inv.succeeded_at ?? inv.created_at)}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="font-display font-bold text-navy-900">${Number(inv.amount).toFixed(2)}</span>
              <span className={`badge ${inv.status === "succeeded" ? "bg-emerald-50 text-emerald-700" : inv.status === "failed" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-500"}`}>
                {inv.status}
              </span>
              {inv.stripe_receipt_url && (
                <a href={inv.stripe_receipt_url} target="_blank" rel="noopener noreferrer" className="btn-ghost !px-2 !py-1 !text-xs">
                  View
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function downloadSampleCsv() {
  const csv = "email,first_name,last_name\nstudent@youruniversity.edu,Jamie,Lee\n";
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "access-pass-students-sample.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function AddStudentsSection({ institutionId, onChanged }: { institutionId: string; onChanged: () => void }) {
  const { accessToken } = useAuthStore();
  const confirm = useConfirm();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [manual, setManual] = useState({ email: "", first_name: "", last_name: "" });
  const [addingManual, setAddingManual] = useState(false);

  const [csvPreview, setCsvPreview] = useState<{ email: string; first_name?: string; last_name?: string }[] | null>(null);
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [csvResult, setCsvResult] = useState<{ added: number; failed: number; results: { email: string; ok: boolean; message?: string }[] } | null>(null);

  const { data: inviteLink, mutate: mutateLink } = useSWR(
    accessToken ? [`/institutions/${institutionId}/access-pass/invite-link`, accessToken] : null,
    ([url, token]) => api.get<{ token: string; url: string }>(url, token),
  );
  const [regenerating, setRegenerating] = useState(false);

  async function addManualStudent() {
    if (!manual.email.trim()) { toast.error("Enter an email"); return; }
    setAddingManual(true);
    try {
      await api.post(`/institutions/${institutionId}/access-pass/students`, {
        email: manual.email.trim(),
        first_name: manual.first_name.trim() || undefined,
        last_name: manual.last_name.trim() || undefined,
      }, accessToken!);
      toast.success("Student added");
      setManual({ email: "", first_name: "", last_name: "" });
      onChanged();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to add student");
    } finally { setAddingManual(false); }
  }

  // Parses and shows a preview first — the old version submitted on file
  // select with no chance to catch a mistake (wrong file, bad column
  // order) before it consumed real seats.
  function handleCsvSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCsvResult(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const rows = lines
        .map((line) => line.split(",").map((c) => c.trim()))
        .filter((cols) => cols[0] && cols[0].includes("@") && cols[0].toLowerCase() !== "email")
        .map((cols) => ({ email: cols[0], first_name: cols[1] || undefined, last_name: cols[2] || undefined }));
      if (rows.length === 0) { toast.error("No valid email rows found in that file"); return; }
      setCsvPreview(rows);
    };
    reader.readAsText(file);
  }

  async function confirmCsvImport() {
    if (!csvPreview) return;
    setUploadingCsv(true);
    try {
      const res: any = await api.post<any>(`/institutions/${institutionId}/access-pass/students/bulk`, { rows: csvPreview }, accessToken!);
      const data = res.data ?? res;
      setCsvResult(data);
      setCsvPreview(null);
      toast.success(`Added ${data.added} of ${data.added + data.failed}`);
      onChanged();
    } catch (err: any) {
      toast.error(err.message ?? "Bulk import failed");
    } finally { setUploadingCsv(false); }
  }

  async function regenerateLink() {
    if (!(await confirm({ description: "Regenerate the link? The old one will stop working." }))) return;
    setRegenerating(true);
    try {
      await api.post(`/institutions/${institutionId}/access-pass/invite-link/regenerate`, {}, accessToken!);
      toast.success("Link regenerated");
      mutateLink();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to regenerate link");
    } finally { setRegenerating(false); }
  }

  function copyLink() {
    if (!inviteLink) return;
    navigator.clipboard.writeText(inviteLink.url);
    toast.success("Copied");
  }

  return (
    <div className="card p-7 space-y-6">
      <p className="section-label">Add Students</p>

      <div>
        <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 flex items-center gap-1.5"><UserPlus size={13} /> Add one by email</p>
        <div className="grid sm:grid-cols-3 gap-2">
          <input value={manual.email} onChange={(e) => setManual((p) => ({ ...p, email: e.target.value }))} className="input-base text-sm" placeholder="name@example.com" />
          <input value={manual.first_name} onChange={(e) => setManual((p) => ({ ...p, first_name: e.target.value }))} className="input-base text-sm" placeholder="First name (if new)" />
          <input value={manual.last_name} onChange={(e) => setManual((p) => ({ ...p, last_name: e.target.value }))} className="input-base text-sm" placeholder="Last name (if new)" />
        </div>
        <button onClick={addManualStudent} disabled={addingManual} className="btn-outline !py-1.5 !px-3 !text-xs mt-2 disabled:opacity-60 flex items-center gap-1.5">
          {addingManual ? <Loader2 size={12} className="animate-spin" /> : null} Add Student
        </button>
      </div>

      <div className="pt-5 border-t border-slate-100">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide flex items-center gap-1.5"><Upload size={13} /> Bulk import from CSV</p>
          <button onClick={downloadSampleCsv} className="text-[11px] font-semibold text-navy-600 hover:text-navy-800 flex items-center gap-1">
            <Download size={11} /> Sample CSV
          </button>
        </div>
        <p className="text-xs text-slate-400 mb-2">One row per student: email, first name, last name (name columns optional for existing accounts)</p>
        <input ref={fileInputRef} type="file" accept=".csv,text/csv" onChange={handleCsvSelect} className="hidden" />
        <button onClick={() => fileInputRef.current?.click()} className="btn-outline !py-1.5 !px-3 !text-xs flex items-center gap-1.5">
          <Upload size={12} /> Upload CSV
        </button>
        {csvResult && (
          <div className="mt-3 text-xs">
            <p className="text-slate-600 font-semibold">{csvResult.added} added, {csvResult.failed} failed</p>
            {csvResult.results.filter((r) => !r.ok).length > 0 && (
              <ul className="mt-1.5 space-y-0.5 text-red-600">
                {csvResult.results.filter((r) => !r.ok).map((r, i) => <li key={i}>{r.email}: {r.message}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="pt-5 border-t border-slate-100">
        <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 flex items-center gap-1.5"><Link2 size={13} /> Self-service link</p>
        <p className="text-xs text-slate-400 mb-2">Share this with students — they sign up and redeem a seat themselves</p>
        {inviteLink && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-navy-800 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200 truncate flex-1">{inviteLink.url}</span>
            <button onClick={copyLink} className="text-slate-400 hover:text-navy-600 flex-shrink-0"><Copy size={14} /></button>
            <button onClick={regenerateLink} disabled={regenerating} className="text-slate-400 hover:text-navy-600 flex-shrink-0" title="Regenerate">
              {regenerating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            </button>
          </div>
        )}
      </div>

      <div className="pt-5 border-t border-slate-100">
        <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2 flex items-center gap-1.5"><Users2 size={13} /> Verified email domain</p>
        <p className="text-xs text-slate-400">Students who register with your verified institution email domain redeem a seat automatically — manage domains in <a href="/settings" className="text-navy-600 font-semibold hover:underline">Settings</a>.</p>
      </div>

      {csvPreview && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6">
            <div className="flex items-start justify-between mb-1">
              <h3 className="font-display font-black text-navy-900 text-lg">Review Import</h3>
              <button onClick={() => setCsvPreview(null)} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
            </div>
            <p className="text-sm text-slate-500 mb-4">{csvPreview.length} student{csvPreview.length === 1 ? "" : "s"} found. This will consume up to {csvPreview.length} seat{csvPreview.length === 1 ? "" : "s"}.</p>
            <div className="border border-slate-100 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto mb-5">
              {csvPreview.slice(0, 50).map((r, i) => (
                <div key={i} className="px-3 py-2 text-sm flex items-center gap-2">
                  <Mail size={12} className="text-slate-300 flex-shrink-0" />
                  <span className="text-navy-900 truncate">{r.email}</span>
                  {(r.first_name || r.last_name) && <span className="text-slate-400 text-xs truncate">— {r.first_name} {r.last_name}</span>}
                </div>
              ))}
              {csvPreview.length > 50 && <p className="px-3 py-2 text-xs text-slate-400">and {csvPreview.length - 50} more…</p>}
            </div>
            <div className="flex gap-3">
              <button onClick={() => setCsvPreview(null)} className="btn-outline flex-1 justify-center">Cancel</button>
              <button onClick={confirmCsvImport} disabled={uploadingCsv} className="btn-primary flex-1 justify-center disabled:opacity-60 flex items-center gap-1.5">
                {uploadingCsv ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Confirm Import
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
