// "Project" and "Course exam" are labels on top of the two graded lesson
// types, not new types: a project is an assignment, a course exam is a quiz.
// Keeping them as a sub-label means grading, submissions, attempts and the
// student player all keep working unchanged.
export const ASSESSMENT_KINDS = ["project", "course_exam"] as const;
export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number];

const KIND_TYPE: Record<AssessmentKind, string> = {
  project: "assignment",
  course_exam: "quiz",
};

/** The kind, if it fits the lesson type; otherwise null. */
export function resolveAssessmentKind(type: string | null | undefined, kind: unknown): AssessmentKind | null {
  if (typeof kind !== "string" || !(kind in KIND_TYPE)) return null;
  return KIND_TYPE[kind as AssessmentKind] === type ? (kind as AssessmentKind) : null;
}

/**
 * Normalises `assessment_kind` in a lesson update payload, in place.
 * `current` is the lesson as stored. Changing the type to one the kind
 * no longer fits clears it, so a "project" never ends up on a quiz.
 */
export function normalizeAssessmentKindUpdate(
  data: Record<string, any>,
  current: { type: string; assessment_kind: string | null },
): void {
  if (!("assessment_kind" in data) && !("type" in data)) return;
  const type = "type" in data && data.type ? data.type : current.type;
  const kind = "assessment_kind" in data ? data.assessment_kind : current.assessment_kind;
  data.assessment_kind = resolveAssessmentKind(type, kind);
}

/** A new Course exam starts timed. Editable in the quiz settings. */
export const COURSE_EXAM_DEFAULT_MINUTES = 60;

/** Settings a new lesson of this kind starts with. Course exams: one attempt, timed. */
export function assessmentKindCreateDefaults(kind: AssessmentKind | null): Record<string, any> {
  return kind === "course_exam" ? { max_attempts: 1, time_limit_minutes: COURSE_EXAM_DEFAULT_MINUTES } : {};
}
