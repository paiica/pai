-- AlterTable
ALTER TABLE "lms"."exam_attempts" ADD COLUMN     "extra_time_minutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "lms"."exam_bookings" ADD COLUMN     "extra_time_minutes" INTEGER NOT NULL DEFAULT 0;
