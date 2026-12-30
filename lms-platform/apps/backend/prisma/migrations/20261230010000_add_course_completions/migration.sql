-- Permanent record that a student finished a course. Completion used to be
-- recomputed live for courses a student has free through a certification, so
-- adding a lesson or module to a course silently un-finished everyone who had
-- already completed it (and could re-block their certification). From now
-- on a finished course stays finished; newly added lessons are shown to the
-- student as an update instead.
--
-- Additive only: one new table, then a one-off INSERT that records the
-- students who have already finished a course today. No existing row is
-- updated or deleted.


-- CreateTable
CREATE TABLE "lms"."course_completions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "completed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "course_completions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "course_completions_course_id_idx" ON "lms"."course_completions"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_completions_user_id_course_id_key" ON "lms"."course_completions"("user_id", "course_id");

-- AddForeignKey
ALTER TABLE "lms"."course_completions" ADD CONSTRAINT "course_completions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."course_completions" ADD CONSTRAINT "course_completions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill 1: students whose own course enrollment is already marked
-- completed (that date was already permanent).
INSERT INTO "lms"."course_completions" ("id", "user_id", "course_id", "completed_at")
SELECT gen_random_uuid()::text, ce."user_id", ce."course_id", MIN(ce."completed_at")
FROM "lms"."course_enrollments" ce
WHERE ce."completed_at" IS NOT NULL
GROUP BY ce."user_id", ce."course_id"
ON CONFLICT ("user_id", "course_id") DO NOTHING;

-- Backfill 2: students who have completed every lesson currently in a
-- course's outline (published lessons, visible in the structure, in
-- published modules), in whichever player. Dated at their last lesson.
INSERT INTO "lms"."course_completions" ("id", "user_id", "course_id", "completed_at")
SELECT gen_random_uuid()::text, done."user_id", done."course_id", done."last_completed_at"
FROM (
  SELECT lp."user_id", m."course_id",
         COUNT(DISTINCT l."id") AS "lessons_done",
         COALESCE(MAX(lp."completed_at"), MAX(lp."updated_at")) AS "last_completed_at"
  FROM "lms"."lesson_progress" lp
  JOIN "lms"."lessons" l ON l."id" = lp."lesson_id"
  JOIN "lms"."modules" m ON m."id" = l."module_id"
  WHERE m."course_id" IS NOT NULL
    AND lp."completed" = true
    AND l."is_published" = true AND l."visible_in_structure" = true AND m."is_published" = true
  GROUP BY lp."user_id", m."course_id"
) done
JOIN (
  SELECT m."course_id", COUNT(*) AS "lessons_total"
  FROM "lms"."lessons" l
  JOIN "lms"."modules" m ON m."id" = l."module_id"
  WHERE m."course_id" IS NOT NULL
    AND l."is_published" = true AND l."visible_in_structure" = true AND m."is_published" = true
  GROUP BY m."course_id"
) outline ON outline."course_id" = done."course_id"
WHERE outline."lessons_total" > 0 AND done."lessons_done" >= outline."lessons_total"
ON CONFLICT ("user_id", "course_id") DO NOTHING;
