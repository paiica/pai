-- AlterEnum
ALTER TYPE "lms"."ExamAttemptStatus" ADD VALUE 'pending_grading';

-- AlterTable
ALTER TABLE "lms"."exam_attempts" ADD COLUMN     "graded_at" TIMESTAMP(3),
ADD COLUMN     "graded_by" TEXT;
