"use client";

import { ChevronLeft, ChevronRight, CheckCircle, Loader2, Clock } from "lucide-react";
import { cn, fmtTimer } from "@/lib/exam-ui/question-types";
import type { Answer } from "@/lib/exam-ui/question-types";
import { QuestionBody, type ExamQuestionDto } from "@/lib/exam-ui/QuestionBody";
import { useSectionTimer } from "@/lib/exam-ui/useSectionTimer";

interface SectionDto {
  id: string;
  title: string;
  description: string | null;
  time_limit_minutes: number | null;
  instructions: string | null;
  questions: ExamQuestionDto[];
}

interface StructuredExamRoomProps {
  sections: SectionDto[];
  answers: Record<string, Answer>;
  setAnswers: (updater: (prev: Record<string, Answer>) => Record<string, Answer>) => void;
  submitting: boolean;
  onSubmit: () => void;
  // Controlled by the parent so it can persist + restore position across a
  // reload alongside the answers themselves (see page.tsx's __position
  // marker in the autosaved answers object).
  sectionIdx: number;
  questionIdx: number;
  onNavigate: (sectionIdx: number, questionIdx: number) => void;
}

export function StructuredExamRoom({ sections, answers, setAnswers, submitting, onSubmit, sectionIdx, questionIdx, onNavigate }: StructuredExamRoomProps) {
  const section = sections[sectionIdx] ?? null;
  const question = section?.questions[questionIdx] ?? null;
  const isLastQuestionOfSection = section ? questionIdx === section.questions.length - 1 : true;
  const isLastSection = sectionIdx === sections.length - 1;

  function goToNextSection() {
    if (sectionIdx < sections.length - 1) {
      onNavigate(sectionIdx + 1, 0);
    }
  }

  const { sectionTimeLeft } = useSectionTimer(
    section?.id ?? null,
    section?.time_limit_minutes ?? null,
    () => { if (!isLastSection) goToNextSection(); },
    submitting,
  );

  function setAnswer(a: Answer) {
    if (!question) return;
    setAnswers((prev) => ({ ...prev, [question.id]: a }));
  }

  function goNext() {
    if (!section) return;
    if (questionIdx < section.questions.length - 1) {
      onNavigate(sectionIdx, questionIdx + 1);
    } else {
      goToNextSection();
    }
  }

  function goPrev() {
    if (questionIdx > 0) {
      onNavigate(sectionIdx, questionIdx - 1);
    } else if (sectionIdx > 0) {
      const prevSection = sections[sectionIdx - 1];
      onNavigate(sectionIdx - 1, prevSection.questions.length - 1);
    }
  }

  const isVeryFirst = sectionIdx === 0 && questionIdx === 0;
  const isVeryLast = isLastSection && isLastQuestionOfSection;

  if (!section || !question) {
    return <div className="flex-1 flex items-center justify-center text-slate-500">No question available</div>;
  }

  return (
    <>
      {/* Section tabs */}
      <div className="flex-shrink-0 flex items-center gap-1.5 px-6 pt-4 overflow-x-auto">
        {sections.map((s, i) => (
          <button
            key={s.id}
            onClick={() => onNavigate(i, 0)}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors",
              i === sectionIdx ? "bg-navy-600 text-white" : "bg-slate-800 text-slate-400 hover:bg-slate-700",
            )}
          >
            {s.title}
          </button>
        ))}
      </div>

      <div className="flex-1 max-w-3xl mx-auto w-full px-8 py-8">
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-slate-500">
              {section.title} — Question {questionIdx + 1} of {section.questions.length}
            </p>
            {sectionTimeLeft !== null && (
              <div className={cn(
                "flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono font-bold text-xs",
                sectionTimeLeft < 60 ? "bg-red-900 text-red-300 animate-pulse" : "bg-slate-800 text-slate-300",
              )}>
                <Clock size={11} />
                {fmtTimer(sectionTimeLeft)}
              </div>
            )}
          </div>
          {section.instructions && (
            <p className="text-xs text-slate-500 mb-3 italic">{section.instructions}</p>
          )}
          <p className="text-lg font-semibold text-white leading-relaxed">{question.question_text}</p>
        </div>

        <QuestionBody q={question} answer={answers[question.id] ?? null} onAnswer={setAnswer} />
      </div>

      {/* Navigation footer */}
      <div className="flex-shrink-0 flex items-center justify-between px-8 py-4 border-t border-slate-800 bg-slate-900">
        <button
          onClick={goPrev}
          disabled={isVeryFirst}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-300 text-sm font-medium transition-colors"
        >
          <ChevronLeft size={16} /> Previous
        </button>

        {!isVeryLast ? (
          <button
            onClick={goNext}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition-colors"
          >
            Next <ChevronRight size={16} />
          </button>
        ) : (
          <button
            onClick={onSubmit}
            disabled={submitting}
            className="flex items-center gap-2 px-6 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-sm font-bold transition-colors"
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
            Submit Exam
          </button>
        )}
      </div>
    </>
  );
}
