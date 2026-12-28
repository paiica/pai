"use client";

import { useState, useEffect } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Plus, Trash2, Edit3, Check, Save, Loader2, Settings, CheckCircle,
} from "lucide-react";
import { cn } from "./utils";
import { api, updateAt, updateLesson } from "./adapter";
import { useConfirm } from "./confirm-dialog";
import type { BuilderLesson, LessonPaths, QuizQuestion } from "./types";

export function QuizEditor({ lesson, paths, token, onSaved }: { lesson: BuilderLesson; paths: LessonPaths; token: string; onSaved: () => void }) {
  const confirm = useConfirm();
  const questionsKey = token ? [`${paths.lesson}/questions`, token] : null;
  const { data: qRaw, mutate: mutateQ } = useSWR(questionsKey, ([url, t]) => api.get<any>(url, t), { dedupingInterval: 0 });
  const questions: QuizQuestion[] = (() => { try { const d = (qRaw as any)?.data ?? qRaw; return Array.isArray(d) ? d : []; } catch { return []; } })();

  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ question_text: "", options: ["", "", "", ""], correct_index: 0, explanation: "", question_type: "multiple_choice" });
  const [saving, setSaving] = useState(false);

  // quiz settings
  const [passingScore, setPassingScore] = useState(lesson.passing_score ?? 70);
  const [maxAttempts, setMaxAttempts] = useState(lesson.max_attempts ?? 3);
  // Minutes; 0 = no time limit. Enforced by the server (quiz-timer.ts).
  const [timeLimit, setTimeLimit] = useState<number>(lesson.time_limit_minutes ?? 0);
  const [settingsSaving, setSettingsSaving] = useState(false);

  useEffect(() => { setPassingScore(lesson.passing_score ?? 70); setMaxAttempts(lesson.max_attempts ?? 3); setTimeLimit(lesson.time_limit_minutes ?? 0); }, [lesson.id]);

  async function saveSettings() {
    setSettingsSaving(true);
    try {
      await updateLesson(paths, { passing_score: passingScore, max_attempts: maxAttempts, time_limit_minutes: timeLimit > 0 ? timeLimit : null }, token);
      toast.success("Settings saved"); onSaved();
    } catch { toast.error("Failed to save"); }
    finally { setSettingsSaving(false); }
  }

  function resetForm() { setForm({ question_text: "", options: ["", "", "", ""], correct_index: 0, explanation: "", question_type: "multiple_choice" }); setAdding(false); setEditId(null); }

  async function submitQuestion() {
    if (!form.question_text.trim()) { toast.error("Question text required"); return; }
    const opts = form.options.filter(o => o.trim());
    if (form.question_type === "multiple_choice" && opts.length < 2) { toast.error("Add at least 2 options"); return; }
    setSaving(true);
    try {
      const payload = { ...form, options: form.question_type === "true_false" ? ["True", "False"] : opts, sort_order: questions.length };
      if (editId) { await updateAt(paths, `${paths.lesson}/questions/${editId}`, payload, token); }
      else { await api.post(`${paths.lesson}/questions`, payload, token); }
      toast.success(editId ? "Question updated" : "Question added");
      mutateQ(); resetForm();
    } catch { toast.error("Failed to save question"); }
    finally { setSaving(false); }
  }

  async function deleteQuestion(qId: string) {
    if (!(await confirm({ description: "Delete this question?", danger: true }))) return;
    await toast.promise(
      api.delete(`${paths.lesson}/questions/${qId}`, token).then(() => mutateQ()),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  function startEdit(q: QuizQuestion) {
    setForm({ question_text: q.question_text, options: q.options.length >= 4 ? q.options : [...q.options, ...Array(4 - q.options.length).fill("")], correct_index: q.correct_index, explanation: q.explanation ?? "", question_type: q.question_type });
    setEditId(q.id); setAdding(true);
  }

  return (
    <div className="space-y-5">
      {/* Settings row */}
      <div className="flex items-end gap-4 p-4 bg-purple-50 rounded-xl border border-purple-100">
        <div>
          <label className="text-xs font-semibold text-purple-700 mb-1 block">Passing Score (%)</label>
          <input type="number" min={0} max={100} value={passingScore} onChange={e => setPassingScore(+e.target.value)} className="input-base w-24 text-sm" />
        </div>
        <div>
          <label className="text-xs font-semibold text-purple-700 mb-1 block">Max Attempts</label>
          <input type="number" min={1} max={10} value={maxAttempts} onChange={e => setMaxAttempts(+e.target.value)} className="input-base w-24 text-sm" />
        </div>
        <div>
          <label className="text-xs font-semibold text-purple-700 mb-1 block">Time Limit (min)</label>
          <input type="number" min={0} value={timeLimit || ""} onChange={e => setTimeLimit(Math.max(0, Math.floor(+e.target.value || 0)))} className="input-base w-24 text-sm" placeholder="None" title="Leave empty for no time limit" />
        </div>
        <button onClick={saveSettings} disabled={settingsSaving} className="btn-primary !py-2 !px-3 !text-xs disabled:opacity-60">
          {settingsSaving ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />} Save Settings
        </button>
      </div>

      {/* Questions list */}
      <div className="space-y-2">
        {questions.map((q, i) => (
          <div key={q.id} className="p-4 border border-slate-200 rounded-xl bg-white">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-800">{i + 1}. {q.question_text}</p>
                <div className="mt-2 space-y-1">
                  {q.options.map((opt, oi) => (
                    <div key={oi} className={cn("flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg", oi === q.correct_index ? "bg-emerald-50 text-emerald-700 font-medium" : "text-slate-600")}>
                      {oi === q.correct_index ? <CheckCircle size={12} /> : <div className="w-3 h-3 rounded-full border border-slate-300" />}
                      {opt}
                    </div>
                  ))}
                </div>
                {q.explanation && <p className="text-xs text-slate-400 mt-2 italic">"{q.explanation}"</p>}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button onClick={() => startEdit(q)} className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-navy-700"><Edit3 size={13} /></button>
                <button onClick={() => deleteQuestion(q.id)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600"><Trash2 size={13} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add/Edit question form */}
      {adding ? (
        <div className="p-4 border-2 border-purple-200 rounded-xl bg-purple-50 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-purple-700 uppercase tracking-wide">{editId ? "Edit Question" : "New Question"}</p>
            <select value={form.question_type} onChange={e => setForm(p => ({ ...p, question_type: e.target.value }))} className="input-base py-1 text-xs w-40">
              <option value="multiple_choice">Multiple Choice</option>
              <option value="true_false">True / False</option>
            </select>
          </div>
          <textarea value={form.question_text} onChange={e => setForm(p => ({ ...p, question_text: e.target.value }))} className="input-base text-sm h-16 resize-none" placeholder="Question text…" autoFocus />
          {form.question_type === "multiple_choice" && (
            <div className="space-y-2">
              {form.options.map((opt, i) => (
                <div key={i} className="flex items-center gap-2">
                  <button onClick={() => setForm(p => ({ ...p, correct_index: i }))} className={cn("w-5 h-5 rounded-full border-2 flex-shrink-0 transition-colors", form.correct_index === i ? "border-emerald-500 bg-emerald-500" : "border-slate-300 hover:border-emerald-400")} />
                  <input value={opt} onChange={e => setForm(p => { const o = [...p.options]; o[i] = e.target.value; return { ...p, options: o }; })} className="input-base py-1.5 text-sm flex-1" placeholder={`Option ${i + 1}`} />
                </div>
              ))}
            </div>
          )}
          {form.question_type === "true_false" && (
            <div className="flex gap-3">
              {["True", "False"].map((opt, i) => (
                <button key={i} onClick={() => setForm(p => ({ ...p, correct_index: i }))} className={cn("flex-1 py-2 rounded-lg border-2 text-sm font-medium transition-colors", form.correct_index === i ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
                  {opt}
                </button>
              ))}
            </div>
          )}
          <input value={form.explanation} onChange={e => setForm(p => ({ ...p, explanation: e.target.value }))} className="input-base py-1.5 text-sm" placeholder="Explanation (optional — shown after answer)" />
          <div className="flex gap-2">
            <button onClick={submitQuestion} disabled={saving} className="btn-primary !py-1.5 !px-3 !text-xs disabled:opacity-60">
              {saving ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} {editId ? "Update" : "Add Question"}
            </button>
            <button onClick={resetForm} className="btn-outline !py-1.5 !px-3 !text-xs">Cancel</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-purple-200 hover:border-purple-400 text-purple-600 hover:bg-purple-50 transition-all text-sm font-medium">
          <Plus size={14} /> Add Question
        </button>
      )}
    </div>
  );
}

