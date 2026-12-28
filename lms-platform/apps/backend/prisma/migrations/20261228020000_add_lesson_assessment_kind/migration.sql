-- Optional sub-label on quiz/assignment lessons: "project" (assignment) or
-- "course_exam" (quiz). NULL = a plain quiz/assignment. Behaviour is still
-- driven by "type"; this only changes how the lesson is labelled.
ALTER TABLE "lms"."lessons" ADD COLUMN "assessment_kind" TEXT;
