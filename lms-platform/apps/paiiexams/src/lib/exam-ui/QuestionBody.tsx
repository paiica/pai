"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronUp, ChevronDown } from "lucide-react";
import { cn, FOCUS_RING } from "./question-types";
import type { Answer } from "./question-types";
import { sanitizeHtml } from "@/lib/sanitize-html";

// ─── HTML inline question ─────────────────────────────────────────────────

function HtmlInlineQuestion({ htmlContent, answer, onAnswer }: {
  htmlContent: string;
  answer: Answer;
  onAnswer: (a: Answer) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onAnswerRef = useRef(onAnswer);
  useEffect(() => { onAnswerRef.current = onAnswer; }, [onAnswer]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    while (container.firstChild) container.removeChild(container.firstChild);

    try {
      const fragment = document.createRange().createContextualFragment(htmlContent);
      container.appendChild(fragment);
    } catch {
      container.innerHTML = htmlContent;
    }

    if (typeof answer === "string" && answer) {
      try {
        const saved = JSON.parse(answer);
        const fields: Record<string, string> = saved.fields ?? saved;
        const inputs = container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea");
        inputs.forEach((el) => {
          const val = fields[el.name];
          if (!el.name || val === undefined) return;
          if ((el as HTMLInputElement).type === "checkbox") {
            (el as HTMLInputElement).checked = val === "true";
          } else if ((el as HTMLInputElement).type === "radio") {
            (el as HTMLInputElement).checked = el.value === val;
          } else {
            el.value = val;
          }
        });
      } catch {}
    }

    function collect() {
      if (!container) return;
      const fields: Record<string, string> = {};
      const inputs = container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea");
      inputs.forEach((el) => {
        if (!el.name) return;
        if ((el as HTMLInputElement).type === "checkbox") {
          fields[el.name] = (el as HTMLInputElement).checked ? "true" : "false";
        } else if ((el as HTMLInputElement).type === "radio") {
          if ((el as HTMLInputElement).checked) fields[el.name] = el.value;
        } else {
          fields[el.name] = el.value;
        }
      });
      const snapshot = container.innerHTML;
      onAnswerRef.current(JSON.stringify({ type: "html_snapshot", snapshot, fields }));
    }

    container.addEventListener("input", collect);
    container.addEventListener("change", collect);
    return () => {
      container.removeEventListener("input", collect);
      container.removeEventListener("change", collect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [htmlContent]);

  return (
    <div className="space-y-2">
      <div ref={containerRef} className="bg-white text-slate-900 rounded-xl p-5 text-sm leading-relaxed" />
      <p className="text-xs text-slate-500">Fill in the fields above — your responses are captured automatically.</p>
    </div>
  );
}

// ─── Question renderer ───────────────────────────────────────────────────

export interface QuestionOption {
  id: string;
  text: string;
}

export interface ExamQuestionDto {
  id: string;
  type: string;
  question_text: string;
  points?: number;
  metadata?: any;
  options?: QuestionOption[];
  match_choices?: string[];
}

export function QuestionBody({
  q, answer, onAnswer,
}: {
  q: ExamQuestionDto;
  answer: Answer;
  onAnswer: (a: Answer) => void;
}) {
  const type: string = q.type ?? "mcq_single";
  const options: QuestionOption[] = q.options ?? [];

  function toggleMulti(id: string) {
    const cur = Array.isArray(answer) ? answer : [];
    onAnswer(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }

  // MCQ single / true-false / dropdown
  if (["mcq_single", "true_false", "dropdown"].includes(type)) {
    return (
      <div className="space-y-3">
        {options.map((opt, i) => {
          const selected = answer === opt.id;
          return (
            <button key={opt.id} onClick={() => onAnswer(opt.id)} type="button" aria-pressed={selected}
              className={cn(FOCUS_RING, "w-full flex items-center gap-4 p-4 rounded-xl border text-left text-sm transition-all",
                selected ? "border-blue-500 bg-blue-900/30 text-white" : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:bg-slate-800")}>
              <span className={cn("w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0",
                selected ? "bg-blue-500 text-white" : "bg-slate-800 text-slate-400")}>
                {String.fromCharCode(65 + i)}
              </span>
              <span dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt.text) }} />
            </button>
          );
        })}
      </div>
    );
  }

  // MCQ multiple
  if (type === "mcq_multiple") {
    return (
      <div className="space-y-3">
        <p className="text-xs text-slate-500 mb-1">Select all that apply</p>
        {options.map((opt) => {
          const selected = Array.isArray(answer) && answer.includes(opt.id);
          return (
            <button key={opt.id} onClick={() => toggleMulti(opt.id)} type="button" aria-pressed={selected}
              className={cn(FOCUS_RING, "w-full flex items-center gap-4 p-4 rounded-xl border text-left text-sm transition-all",
                selected ? "border-blue-500 bg-blue-900/30 text-white" : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:bg-slate-800")}>
              <span className={cn("w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 border-2",
                selected ? "bg-blue-500 border-blue-400 text-white" : "bg-slate-800 border-slate-600 text-slate-400")}>
                {selected ? "✓" : ""}
              </span>
              <span dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt.text) }} />
            </button>
          );
        })}
      </div>
    );
  }

  // Ordering — up/down-arrow reordering (simpler and just as real as full
  // drag-and-drop for a first version). Options arrive from the server
  // already shuffled, never in their correct order.
  if (type === "ordering") {
    const order: string[] = Array.isArray(answer) && answer.length === options.length
      ? answer
      : options.map((o) => o.id);

    function move(index: number, dir: -1 | 1) {
      const next = [...order];
      const target = index + dir;
      if (target < 0 || target >= next.length) return;
      [next[index], next[target]] = [next[target], next[index]];
      onAnswer(next);
    }

    return (
      <div className="space-y-2">
        <p className="text-xs text-slate-500 mb-1">Use the arrows to put these in the correct order</p>
        {order.map((id, i) => {
          const opt = options.find((o) => o.id === id);
          return (
            <div key={id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-700 bg-slate-900 text-slate-300 text-sm">
              <span className="w-6 h-6 rounded-md bg-slate-700 text-slate-400 text-xs flex items-center justify-center font-bold shrink-0">{i + 1}</span>
              <span className="flex-1">{opt?.text ?? id}</span>
              <div className="flex flex-col gap-0.5 shrink-0">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0}
                  aria-label={`Move item ${i + 1} up`}
                  className={cn(FOCUS_RING, "p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-20 disabled:hover:bg-transparent")}>
                  <ChevronUp size={14} />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1}
                  aria-label={`Move item ${i + 1} down`}
                  className={cn(FOCUS_RING, "p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-20 disabled:hover:bg-transparent")}>
                  <ChevronDown size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // Matching — a dropdown per left item, populated from the server's
  // shuffled match_choices pool (which never reveals the correct pairing).
  if (type === "matching") {
    const pairs: Record<string, string> = (answer && typeof answer === "object" && !Array.isArray(answer))
      ? answer as Record<string, string>
      : {};
    const choices = q.match_choices ?? [];

    return (
      <div className="space-y-2">
        <p className="text-xs text-slate-500 mb-2">Match each item on the left to the correct answer on the right</p>
        {options.map((opt) => (
          <div key={opt.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-700 bg-slate-900 text-sm">
            <span className="flex-1 text-slate-300">{opt.text}</span>
            <span className="text-slate-500">→</span>
            <select
              value={pairs[opt.id] ?? ""}
              onChange={(e) => onAnswer({ ...pairs, [opt.id]: e.target.value })}
              className="flex-1 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 text-sm px-3 py-2 focus:outline-none focus:border-blue-500"
            >
              <option value="">Choose a match…</option>
              {choices.map((c, i) => <option key={`${c}-${i}`} value={c}>{c}</option>)}
            </select>
          </div>
        ))}
      </div>
    );
  }

  // Fill in the blank / short / long / essay
  if (["fill_blank", "open_short", "open_long", "essay"].includes(type)) {
    const isLong = ["open_long", "essay"].includes(type);
    return isLong ? (
      <textarea
        className="w-full bg-slate-900 border border-slate-700 rounded-xl text-slate-200 text-sm p-4 focus:outline-none focus:border-blue-500 resize-none"
        rows={6}
        placeholder="Type your answer here…"
        value={typeof answer === "string" ? answer : ""}
        onChange={(e) => onAnswer(e.target.value)}
      />
    ) : (
      <input
        className="w-full bg-slate-900 border border-slate-700 rounded-xl text-slate-200 text-sm px-4 py-3 focus:outline-none focus:border-blue-500"
        placeholder="Type your answer here…"
        value={typeof answer === "string" ? answer : ""}
        onChange={(e) => onAnswer(e.target.value)}
      />
    );
  }

  // HTML / Interactive
  if (type === "html") {
    const htmlContent: string = q.metadata?.html_content ?? "";
    const answerMode: string = q.metadata?.answer_mode ?? "box";
    const boxType: string = q.metadata?.box_type ?? "textarea";

    return (
      <div className="space-y-4">
        {answerMode === "inline" ? (
          <HtmlInlineQuestion htmlContent={htmlContent} answer={answer} onAnswer={onAnswer} />
        ) : (
          <>
            <div className="bg-white text-slate-900 rounded-xl p-5 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(htmlContent) }} />
            {boxType === "textarea" ? (
              <textarea
                className="w-full bg-slate-900 border border-slate-700 rounded-xl text-slate-200 text-sm p-4 focus:outline-none focus:border-blue-500 resize-none"
                rows={5}
                placeholder="Type your answer here…"
                value={typeof answer === "string" ? answer : ""}
                onChange={(e) => onAnswer(e.target.value)}
              />
            ) : (
              <input
                className="w-full bg-slate-900 border border-slate-700 rounded-xl text-slate-200 text-sm px-4 py-3 focus:outline-none focus:border-blue-500"
                placeholder="Type your answer here…"
                value={typeof answer === "string" ? answer : ""}
                onChange={(e) => onAnswer(e.target.value)}
              />
            )}
          </>
        )}
      </div>
    );
  }

  // Code
  if (type === "code") {
    const lang = q.metadata?.language ?? "code";
    const starter = q.metadata?.starter_code ?? "";
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">{lang}</span>
          <span className="text-xs text-slate-600">Write your solution below</span>
        </div>
        <textarea
          className="w-full bg-slate-950 border border-slate-700 rounded-xl text-emerald-300 text-sm p-4 font-mono focus:outline-none focus:border-blue-500 resize-y"
          rows={10}
          value={typeof answer === "string" ? answer : starter}
          onChange={(e) => onAnswer(e.target.value)}
          spellCheck={false}
        />
      </div>
    );
  }

  return <p className="text-slate-500 text-sm italic">Question type "{type}" has no renderer yet.</p>;
}
