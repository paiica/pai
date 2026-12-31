-- New-lessons rule and "What's new" notes. Additive only.
--
-- lessons.added_at / modules.added_at: when students could first see the
-- lesson or module. Existing content is NOT backfilled: it stays NULL,
-- meaning "always part of the course", so deploying this changes no current
-- student's requirements. From now on a trigger stamps the time the first
-- time a row becomes visible (inserted as published, or switched from
-- unpublished to published). Editing an existing lesson never stamps it.
--
-- course_updates: dated "What's new" notes an admin writes on a course.

-- AlterTable
ALTER TABLE "lms"."modules" ADD COLUMN     "added_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "lms"."lessons" ADD COLUMN     "added_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "lms"."course_updates" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "published_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_updates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "course_updates_course_id_published_on_idx" ON "lms"."course_updates"("course_id", "published_on");

-- AddForeignKey
ALTER TABLE "lms"."course_updates" ADD CONSTRAINT "course_updates_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Stamp added_at the first time a lesson or module becomes visible.
CREATE OR REPLACE FUNCTION "lms"."paii_stamp_added_at"() RETURNS trigger AS $$
BEGIN
  IF NEW."added_at" IS NULL AND NEW."is_published" = true
     AND (TG_OP = 'INSERT' OR OLD."is_published" = false) THEN
    NEW."added_at" := (now() AT TIME ZONE 'UTC');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "lessons_stamp_added_at" BEFORE INSERT OR UPDATE OF "is_published" ON "lms"."lessons"
  FOR EACH ROW EXECUTE FUNCTION "lms"."paii_stamp_added_at"();

CREATE TRIGGER "modules_stamp_added_at" BEFORE INSERT OR UPDATE OF "is_published" ON "lms"."modules"
  FOR EACH ROW EXECUTE FUNCTION "lms"."paii_stamp_added_at"();
