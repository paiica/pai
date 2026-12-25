"use client";
import { useEffect, useState, useId } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

const MANUAL_REVIEW_TYPES = new Set(["open_short", "open_long", "essay", "code", "html"]);

interface StudentAnswer {
  id: string;
  question_id: string;
  selected_option_ids: any;
  answer_text: string | null;
  answer_json: any;
  is_correct: boolean | null;
  points_awarded: number | null;
  question: {
    id: string;
    type: string;
    question_text: string;
    explanation: string | null;
    points: number;
  };
}

interface AttemptDetail {
  id: string;
  passing_score: number;
  submitted_at: string;
  user: { email: string; profile?: { first_name?: string; last_name?: string } };
  enrollment: { certification: { title: string; acronym?: string } };
  student_answers: StudentAnswer[];
}

function renderAnswer(a: StudentAnswer) {
  if (a.answer_text) return <p className="whitespace-pre-wrap">{a.answer_text}</p>;
  if (a.answer_json) {
    try {
      const parsed = typeof a.answer_json === "string" ? JSON.parse(a.answer_json) : a.answer_json;
      return <pre className="text-xs overflow-x-auto whitespace-pre-wrap">{JSON.stringify(parsed, null, 2)}</pre>;
    } catch {
      return <p className="whitespace-pre-wrap">{String(a.answer_json)}</p>;
    }
  }
  return <p className="text-slate-600 italic">No answer submitted</p>;
}

export default function GradingDetailPage() {
  const fieldId = useId();
  const { attemptId } = useParams<{ attemptId: string }>();
  const router = useRouter();
  const { accessToken } = useAuthStore();
  const [attempt, setAttempt] = useState<AttemptDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [grades, setGrades] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken || !attemptId) return;
    api.get<any>(`/exams/admin/grading-queue/${attemptId}`, accessToken)
      .then((r) => setAttempt(r.data ?? r))
      .catch((err: any) => setLoadError(err?.message || "Failed to load this attempt."))
      .finally(() => setLoading(false));
  }, [accessToken, attemptId]);

  if (loading) return <div className="max-w-3xl mx-auto"><div className="card h-40 animate-pulse" /></div>;
  if (loadError || !attempt) {
    return (
      <div className="max-w-3xl mx-auto card p-12 text-center">
        <p className="text-red-400 text-sm font-medium">{loadError ?? "Attempt not found."}</p>
      </div>
    );
  }

  const manualAnswers = attempt.student_answers.filter((a) => MANUAL_REVIEW_TYPES.has(a.question.type));
  const autoAnswers = attempt.student_answers.filter((a) => !MANUAL_REVIEW_TYPES.has(a.question.type));
  const allGraded = manualAnswers.every((a) => typeof grades[a.id] === "number" && !Number.isNaN(grades[a.id]));

  const studentName = attempt.user.profile
    ? `${attempt.user.profile.first_name ?? ""} ${attempt.user.profile.last_name ?? ""}`.trim() || attempt.user.email
    : attempt.user.email;

  async function handleSubmitGrades() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      await api.post(
        `/exams/admin/grading-queue/${attemptId}/grade`,
        { grades: manualAnswers.map((a) => ({ student_answer_id: a.id, points_awarded: grades[a.id] })) },
        accessToken!,
      );
      router.push("/grading");
    } catch (err: any) {
      setSubmitError(err?.message || "Failed to submit grades.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/grading" className="btn-ghost text-xs px-3 py-1.5">← Back</Link>
        <div>
          <h1 className="page-title">{studentName}</h1>
          <p className="page-subtitle">
            {attempt.enrollment.certification.title}
            {" · "}Submitted {new Date(attempt.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
      </div>

      {autoAnswers.length > 0 && (
        <div className="card p-5 space-y-2">
          <h2 className="text-slate-300 text-xs font-semibold uppercase tracking-wide">Auto-graded (read-only context)</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {autoAnswers.map((a) => (
              <div key={a.id} className={`rounded-lg px-3 py-2 text-xs ${a.is_correct ? "bg-green-950/40 text-green-300" : "bg-red-950/40 text-red-300"}`}>
                {a.points_awarded ?? 0}/{a.question.points} pts
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {manualAnswers.map((a, i) => (
          <div key={a.id} className="card p-5 space-y-3">
            <p className="text-slate-500 text-xs font-medium">Question {i + 1} · {a.question.points} point{a.question.points !== 1 ? "s" : ""} possible</p>
            <p className="text-white text-sm font-medium">{a.question.question_text}</p>

            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 text-slate-200 text-sm">
              {renderAnswer(a)}
            </div>

            {a.question.explanation && (
              <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
                <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1">Rubric / Expected Answer</p>
                <p className="text-slate-400 text-xs whitespace-pre-wrap">{a.question.explanation}</p>
              </div>
            )}

            <div className="flex items-center gap-3">
              <label htmlFor={`${fieldId}-points-awarded-${i}`} className="text-xs text-slate-400">Points awarded</label>
              <input
                id={`${fieldId}-points-awarded-${i}`}
                type="number"
                min={0}
                max={a.question.points}
                value={grades[a.id] ?? ""}
                onChange={(e) => {
                  const v = e.target.value === "" ? NaN : Number(e.target.value);
                  setGrades((prev) => ({ ...prev, [a.id]: v }));
                }}
                className="input-base w-24 !py-1.5 !text-sm"
              />
              <span className="text-xs text-slate-500">/ {a.question.points}</span>
            </div>
          </div>
        ))}
      </div>

      {submitError && <p className="text-red-400 text-sm">{submitError}</p>}

      <button
        onClick={handleSubmitGrades}
        disabled={!allGraded || submitting}
        className="btn-primary w-full disabled:opacity-50"
      >
        {submitting ? "Submitting…" : allGraded ? "Submit Grades & Finalize" : "Grade every answer to continue"}
      </button>
    </div>
  );
}
