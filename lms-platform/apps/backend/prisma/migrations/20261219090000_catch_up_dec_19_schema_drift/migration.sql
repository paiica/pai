-- Catch-up migration #2 (Dec 19, 2026).
--
-- Like 20261215070000_catch_up_schema_drift, this records schema changes
-- that were applied to the live database directly (without a migration
-- file): exam exemptions, certification fee waivers, certification payment
-- status, courses.certification_fee_included, user_report_exports and
-- user_admin_notes.
--
-- DO NOT run this by hand on production. Production already has these
-- columns; `npm run db:baseline -- --yes` marks this migration as applied.
-- On a fresh database (local dev, CI, a new environment) it runs normally.

-- AlterTable
ALTER TABLE "lms"."courses" ADD COLUMN     "certification_fee_included" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "lms"."enrollments" ADD COLUMN     "certification_fee_waived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "certification_fee_waived_at" TIMESTAMP(3),
ADD COLUMN     "certification_fee_waived_by" TEXT,
ADD COLUMN     "certification_fee_waived_reason" TEXT,
ADD COLUMN     "certification_marked_paid_by" TEXT,
ADD COLUMN     "certification_paid_at" TIMESTAMP(3),
ADD COLUMN     "certification_payment_status" "lms"."PaymentStatus" NOT NULL DEFAULT 'pending',
ADD COLUMN     "exam_exempt" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "exam_exempt_at" TIMESTAMP(3),
ADD COLUMN     "exam_exempt_by" TEXT,
ADD COLUMN     "exam_exempt_reason" TEXT;

-- CreateTable
CREATE TABLE "lms"."user_report_exports" (
    "id" TEXT NOT NULL,
    "subject_user_id" TEXT NOT NULL,
    "generated_by" TEXT NOT NULL,
    "sections" JSONB NOT NULL DEFAULT '[]',
    "file_url" TEXT,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_report_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_report_exports_subject_user_id_idx" ON "lms"."user_report_exports"("subject_user_id");

-- AddForeignKey
ALTER TABLE "lms"."enrollments" ADD CONSTRAINT "enrollments_exam_exempt_by_fkey" FOREIGN KEY ("exam_exempt_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollments" ADD CONSTRAINT "enrollments_certification_fee_waived_by_fkey" FOREIGN KEY ("certification_fee_waived_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollments" ADD CONSTRAINT "enrollments_certification_marked_paid_by_fkey" FOREIGN KEY ("certification_marked_paid_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."user_report_exports" ADD CONSTRAINT "user_report_exports_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."user_report_exports" ADD CONSTRAINT "user_report_exports_generated_by_fkey" FOREIGN KEY ("generated_by") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- CreateTable
CREATE TABLE "lms"."user_admin_notes" (
    "id" TEXT NOT NULL,
    "subject_user_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_admin_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_admin_notes_subject_user_id_idx" ON "lms"."user_admin_notes"("subject_user_id");

-- AddForeignKey
ALTER TABLE "lms"."user_admin_notes" ADD CONSTRAINT "user_admin_notes_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."user_admin_notes" ADD CONSTRAINT "user_admin_notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- schema.prisma says enrollments that existed before certification_payment_status
-- was added count as paid, so historical enrollments never look unpaid.
UPDATE "lms"."enrollments" SET "certification_payment_status" = 'succeeded';
