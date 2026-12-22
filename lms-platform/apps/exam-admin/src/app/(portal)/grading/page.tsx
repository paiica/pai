"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

const PAGE_SIZE = 20;

interface PendingAttempt {
  id: string;
  student_email: string;
  student_name?: string;
  cert_title?: string;
  submitted_at: string;
}

export default function GradingQueuePage() {
  const { accessToken } = useAuthStore();
  const [attempts, setAttempts] = useState<PendingAttempt[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) { setLoading(false); return; }
    setLoading(true);
    api.get<any>(`/exams/admin/grading-queue?page=${page}&limit=${PAGE_SIZE}`, accessToken)
      .then((r) => {
        const raw = r.data ?? r;
        const rows = Array.isArray(raw?.data) ? raw.data : [];
        setAttempts(rows.map((a: any) => ({
          id: a.id,
          student_email: a.user?.email ?? "",
          student_name: a.user?.profile
            ? `${a.user.profile.first_name ?? ""} ${a.user.profile.last_name ?? ""}`.trim() || undefined
            : undefined,
          cert_title: a.enrollment?.certification?.title,
          submitted_at: a.submitted_at,
        })));
        setTotalPages(Math.max(1, raw?.meta?.totalPages ?? 1));
        setTotal(raw?.meta?.total ?? rows.length);
      })
      .catch((err: any) => setLoadError(err?.message || "Failed to load the grading queue."))
      .finally(() => setLoading(false));
  }, [accessToken, page]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="page-title">Grading Queue</h1>
        <p className="page-subtitle">
          Structured exam attempts with essay, open-ended, code, or interactive answers awaiting manual review
          {!loading && total > 0 && ` · ${total} total`}
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => <div key={i} className="card h-20 animate-pulse" />)}
        </div>
      ) : loadError ? (
        <div className="card p-12 text-center">
          <p className="text-red-400 text-sm font-medium">{loadError}</p>
        </div>
      ) : attempts.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-800 flex items-center justify-center mx-auto mb-3">
            <svg className="w-6 h-6 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <p className="text-slate-500 text-sm">Nothing waiting on manual grading right now.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {attempts.map((a) => (
            <div key={a.id} className="card overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-4 flex-wrap">
                <div className="w-12 h-12 rounded-full border-2 border-amber-500 flex items-center justify-center shrink-0 text-amber-400">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-white font-medium text-sm">{a.student_name ?? a.student_email}</p>
                    {a.student_name && <span className="text-slate-500 text-xs">{a.student_email}</span>}
                    <span className="badge badge-amber">Pending grading</span>
                  </div>
                  <p className="text-slate-500 text-xs mt-0.5">
                    {a.cert_title && <span className="text-slate-400">{a.cert_title} · </span>}
                    Submitted {new Date(a.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
                <Link href={`/grading/${a.id}`} className="btn-ghost text-xs px-3 py-1.5 shrink-0">
                  Review & Grade
                </Link>
              </div>
            </div>
          ))}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <p className="text-xs text-slate-500">Page {page} of {totalPages}</p>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="btn-ghost !p-1.5 disabled:opacity-40"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="btn-ghost !p-1.5 disabled:opacity-40"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
