-- AlterTable
ALTER TABLE "lms"."membership_discount_rules" ADD COLUMN     "applies_to" TEXT NOT NULL DEFAULT 'both';
