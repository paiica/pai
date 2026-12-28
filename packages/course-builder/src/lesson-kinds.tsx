// "Project" and "Course exam" sit on top of the two graded lesson types:
// a project is an assignment and a course exam is a quiz, stored as
// `type` + `assessment_kind`. The builder shows them as their own choices
// in the lesson-type menu; everything else (grading, submissions, attempts,
// the student player) keeps following `type`.

export type LessonPickerValue =
  | "reading" | "video" | "html" | "download"
  | "quiz" | "course_exam" | "assignment" | "project" | "live_session";

export const LESSON_PICKER_OPTIONS: { value: LessonPickerValue; label: string }[] = [
  { value: "reading", label: "Reading" },
  { value: "video", label: "Video" },
  { value: "html", label: "HTML Page" },
  { value: "download", label: "Download / PDF" },
  { value: "quiz", label: "Quiz" },
  { value: "course_exam", label: "Course exam" },
  { value: "assignment", label: "Assignment" },
  { value: "project", label: "Project" },
  { value: "live_session", label: "Live Session" },
];

const KIND_TYPE: Record<string, string> = { project: "assignment", course_exam: "quiz" };
const KIND_LABEL: Record<string, string> = { project: "Project", course_exam: "Course exam" };

/** The menu value for a stored lesson. */
export function lessonPickerValue(lesson: { type: string; assessment_kind?: string | null }): string {
  const kind = lesson.assessment_kind;
  return kind && KIND_TYPE[kind] === lesson.type ? kind : lesson.type;
}

/**
 * The fields to save for a menu value. Switching a lesson to Course exam
 * starts it at one attempt with a 60-minute limit (both editable in the
 * quiz settings).
 */
export function lessonFieldsFromPicker(value: string, previous?: string) {
  const type = KIND_TYPE[value] ?? value;
  const assessment_kind = KIND_TYPE[value] ? value : null;
  return {
    type,
    assessment_kind,
    ...(value === "course_exam" && previous !== undefined && previous !== "course_exam" ? { max_attempts: 1, time_limit_minutes: 60 } : {}),
  };
}

/** "Project" / "Course exam", or null for a plain lesson. */
export function assessmentKindLabel(lesson: { type: string; assessment_kind?: string | null }): string | null {
  const kind = lesson.assessment_kind;
  return kind && KIND_TYPE[kind] === lesson.type ? KIND_LABEL[kind] : null;
}

/** The <option> list for every lesson-type menu in the builders. */
export function LessonTypeOptions() {
  return (
    <>
      {LESSON_PICKER_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </>
  );
}
