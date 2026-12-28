-- When the student started the current attempt of a timed quiz (lessons.time_limit_minutes).
-- Set by the "start quiz" endpoint, cleared when the attempt is submitted. The
-- server measures the time limit from this, so reloading the page never resets it.
ALTER TABLE "lms"."lesson_progress" ADD COLUMN "quiz_attempt_started_at" TIMESTAMP(3);
