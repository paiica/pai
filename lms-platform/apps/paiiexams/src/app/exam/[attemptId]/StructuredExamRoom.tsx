"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, CheckCircle, Loader2, ListChecks } from "lucide-react";
import { cn, FOCUS_RING, isAnswered } from "@/lib/exam-ui/question-types";
import { ExamTimer, FlagButton, NavigatorLegend, QuestionNavButton } from "@/lib/exam-ui/ExamA11y";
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
  // Opens the parent's review-before-submit screen (unanswered + flagged).
  onReview: () => void;
  // Candidate's own "flag for review" marks (client-side only).
  flags: Set<string>;
  onToggleFlag: (questionId: string) => void;
  // Bumped by the parent after a jump from the review screen, so focus
  // moves to the question text.
  focusRequest: number;
  // Controlled by the parent so it can persist + restore position across a
  // reload alongside the answers themselves (see page.tsx's __position
  // marker in the autosaved answers object).
  sectionIdx: number;
  questionIdx: number;
  onNavigate: (sectionIdx: number, questionIdx: number) => void;
}

export function StructuredExamRoom({
  sections, answers, setAnswers, submitting, onReview, flags, onToggleFlag, focusRequest,
  sectionIdx, questionIdx, onNavigate,
}: StructuredExamRoomProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const handledFocusRef = useRef(focusRequest);
  useEffect(() => {
    // Only for a new jump request — ordinary Next/Previous keeps focus put.
    if (focusRequest === handledFocusRef.current) return;
    handledFocusRef.current = focusRequest;
    headingRef.current?.focus();
  }, [focusRequest, sectionIdx, questionIdx]);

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
      <nav aria-label="Sections" className="flex-shrink-0 px-6 pt-4">
        <ul className="flex items-center gap-1.5 overflow-x-auto p-0.5">
          {sections.map((s, i) => {
            const unanswered = s.questions.filter((sq) => !isAnswered(answers[sq.id])).length;
            const flagged = s.questions.filter((sq) => flags.has(sq.id)).length;
            const state = [
              unanswered ? `${unanswered} not answered` : "all answered",
              flagged ? `${flagged} flagged` : "",
            ].filter(Boolean).join(", ");
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onNavigate(i, 0)}
                  aria-current={i === sectionIdx ? "step" : undefined}
                  aria-label={`${s.title}, ${state}`}
                  className={cn(
                    FOCUS_RING,
                    "px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors",
                    i === sectionIdx ? "bg-navy-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700",
                  )}
                >
                  {s.title}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Questions in this section — state shown by icon and in words */}
      <nav aria-label={`Questions in ${section.title}`} className="flex-shrink-0 px-6 pt-3">
        <ul className="flex flex-wrap gap-1 p-0.5">
          {section.questions.map((sq, i) => (
            <li key={sq.id} className="w-8">
              <QuestionNavButton
                number={i + 1}
                answered={isAnswered(answers[sq.id])}
                flagged={flags.has(sq.id)}
                current={i === questionIdx}
                onClick={() => onNavigate(sectionIdx, i)}
              />
            </li>
          ))}
        </ul>
        <NavigatorLegend />
      </nav>

      <div className="flex-1 max-w-3xl mx-auto w-full px-8 py-8">
        <div className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
            <p className="text-xs text-slate-400">
              {section.title} — Question {questionIdx + 1} of {section.questions.length}
            </p>
            <div className="flex items-center gap-2">
              {sectionTimeLeft !== null && (
                <ExamTimer timeLeft={sectionTimeLeft} label="Section time remaining" urgent={sectionTimeLeft < 60} size="sm" />
              )}
              <FlagButton flagged={flags.has(question.id)} onToggle={() => onToggleFlag(question.id)} />
            </div>
          </div>
          {section.instructions && (
            <p className="text-xs text-slate-400 mb-3 italic">{section.instructions}</p>
          )}
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-white leading-relaxed focus:outline-none">
            <span className="sr-only">{section.title}, question {questionIdx + 1}: </span>
            {question.question_text}
          </h2>
        </div>

        <QuestionBody q={question} answer={answers[question.id] ?? null} onAnswer={setAnswer} />
      </div>

      {/* Navigation footer */}
      <div className="flex-shrink-0 flex flex-wrap items-center justify-between gap-2 px-8 py-4 border-t border-slate-800 bg-slate-900">
        <button
          type="button"
          onClick={goPrev}
          disabled={isVeryFirst}
          className={cn(FOCUS_RING, "flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-300 text-sm font-medium transition-colors")}
        >
          <ChevronLeft size={16} aria-hidden="true" /> Previous
        </button>

        <button
          type="button"
          onClick={onReview}
          className={cn(FOCUS_RING, "flex items-center gap-2 px-4 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 text-sm font-medium transition-colors")}
        >
          <ListChecks size={16} aria-hidden="true" /> Review answers
        </button>

        {!isVeryLast ? (
          <button
            type="button"
            onClick={goNext}
            className={cn(FOCUS_RING, "flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition-colors")}
          >
            Next <ChevronRight size={16} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onReview}
            disabled={submitting}
            className={cn(FOCUS_RING, "flex items-center gap-2 px-6 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-sm font-bold transition-colors")}
          >
            {submitting ? <Loader2 size={14} aria-hidden="true" className="animate-spin" /> : <CheckCircle size={14} aria-hidden="true" />}
            Review &amp; submit
          </button>
        )}
      </div>
    </>
  );
}
