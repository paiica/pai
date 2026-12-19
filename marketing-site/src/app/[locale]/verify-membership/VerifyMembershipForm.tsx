"use client";

import { useState, useEffect } from "react";
import { Shield, Search, CheckCircle2, XCircle, Loader2 } from "lucide-react";

type VerifyResult = {
  valid: boolean;
  name: string;
  membership_number: string;
  tier: string;
  issue_date: string | null;
  expiry_date: string | null;
  status: string;
};

const STATUS_LABEL: Record<string, string> = {
  active: "ACTIVE — Membership is currently valid",
  expired: "EXPIRED — Membership validity has ended",
  suspended: "SUSPENDED — Membership has been suspended",
  cancelled: "REVOKED — Membership has been revoked",
  pending: "PENDING — Membership has not yet been activated",
};

export default function VerifyMembershipForm({ initialId }: { initialId: string }) {
  const [membershipId, setMembershipId] = useState(initialId);
  const [status, setStatus] = useState<"idle" | "loading" | "found" | "not_found">("idle");
  const [result, setResult] = useState<VerifyResult | null>(null);

  async function verify(id: string) {
    if (!id.trim()) return;
    setStatus("loading");
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://pai-sav1.onrender.com/api/v1";
      const res = await fetch(`${apiUrl}/memberships/verify/${encodeURIComponent(id.trim())}`);
      if (res.ok) {
        const json = await res.json();
        setResult(json.data ?? json);
        setStatus("found");
        return;
      }
      setStatus("not_found");
      setResult(null);
    } catch {
      setStatus("not_found");
    }
  }

  useEffect(() => {
    if (initialId) verify(initialId);
  }, []);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    await verify(membershipId);
  }

  return (
    <div className="card-base p-8">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-12 h-12 bg-sand-100 rounded-2xl flex items-center justify-center">
          <Shield size={24} className="text-ink-900" />
        </div>
        <div>
          <div className="font-display font-bold text-ink-900">Verify a PAII Membership</div>
          <div className="text-xs text-ink-900">Enter a Membership ID</div>
        </div>
      </div>

      <form onSubmit={handleVerify} className="space-y-4">
        <input
          type="text"
          value={membershipId}
          onChange={(e) => setMembershipId(e.target.value)}
          placeholder="e.g. PAII-MEM-2026-ABCDEF"
          aria-label="Membership ID"
          className="input-base font-mono"
        />
        <button type="submit" disabled={!membershipId.trim()} className="w-full btn-dark !py-3 !text-sm justify-center disabled:opacity-50">
          {status === "loading" ? <><Loader2 size={16} className="animate-spin" /> Verifying…</> : <><Search size={16} /> Verify Membership</>}
        </button>
      </form>

      {status === "found" && result && (
        <div className={`mt-6 rounded-2xl p-5 border ${result.status === "active" ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
          <div className="flex items-center gap-2 mb-4">
            {result.status === "active" ? <CheckCircle2 size={20} className="text-ink-900" /> : <XCircle size={20} className="text-ink-900" />}
            <span className="font-display font-bold text-ink-900">{STATUS_LABEL[result.status] ?? result.status.toUpperCase()}</span>
          </div>
          <div className="space-y-2">
            {[
              { label: "Member", value: result.name },
              { label: "Membership ID", value: result.membership_number },
              { label: "Membership Tier", value: result.tier },
              { label: "Issue Date", value: result.issue_date ?? "—" },
              ...(result.expiry_date ? [{ label: "Expiration Date", value: result.expiry_date }] : [{ label: "Expiration", value: "No expiration" }]),
            ].map(({ label, value }) => (
              <div key={label} className="flex justify-between text-sm">
                <span className="text-ink-900 font-medium">{label}</span>
                <span className="font-semibold text-ink-900">{value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {status === "not_found" && (
        <div className="mt-6 bg-red-50 border border-red-200 rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <XCircle size={20} className="text-ink-900" />
            <div>
              <div className="font-display font-bold text-ink-900">Membership Not Found</div>
              <div className="text-sm text-ink-900 mt-0.5">
                We couldn't find a membership matching that ID. Double-check the ID and try again, or contact{" "}
                <a href="mailto:info@paii.ca" className="underline">info@paii.ca</a>.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
