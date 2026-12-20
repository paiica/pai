-- Catch-up migration: brings the migration history in line with schema.prisma.
--
-- Between July 27, 2026 and December 2026, production was updated with
-- `prisma db push`, so 47 tables, 20 enums, 14 enum values and several columns exist in the
-- live database but had no migration file. This file contains exactly what
-- `prisma migrate diff --from-migrations prisma/migrations
-- --to-schema-datamodel prisma/schema.prisma` produces.
--
-- PRODUCTION ALREADY HAS THESE CHANGES. Do not run this file against
-- production. Mark it as applied instead:
--   npx prisma migrate resolve --applied 20261215070000_catch_up_schema_drift
-- See prisma/MIGRATIONS.md for the full, checked procedure.
--
-- On a fresh database (local, test, staging) it runs normally after the
-- earlier migrations, and the result matches schema.prisma exactly.

-- CreateEnum
CREATE TYPE "lms"."InstitutionStatus" AS ENUM ('active', 'suspended');

-- CreateEnum
CREATE TYPE "lms"."InstitutionRole" AS ENUM ('owner', 'admin', 'professor', 'student');

-- CreateEnum
CREATE TYPE "lms"."InstitutionMembershipStatus" AS ENUM ('invited', 'active', 'suspended');

-- CreateEnum
CREATE TYPE "lms"."CourseVisibility" AS ENUM ('private', 'public');

-- CreateEnum
CREATE TYPE "lms"."LabSessionStatus" AS ENUM ('starting', 'running', 'idle', 'expired', 'terminated');

-- CreateEnum
CREATE TYPE "lms"."SublessonKind" AS ENUM ('explanation', 'instructions', 'example', 'tip', 'case_study', 'how_to', 'resource', 'other');

-- CreateEnum
CREATE TYPE "lms"."SublessonOpenBehavior" AS ENUM ('same_page', 'modal', 'dedicated');

-- CreateEnum
CREATE TYPE "lms"."ExternalPduStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "lms"."CourseApprovalStatus" AS ENUM ('none', 'pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "lms"."ProfessorStudentStatus" AS ENUM ('active', 'removed');

-- CreateEnum
CREATE TYPE "lms"."CourseInvitationStatus" AS ENUM ('pending', 'accepted', 'rejected');

-- CreateEnum
CREATE TYPE "lms"."InstitutionCompletionStatus" AS ENUM ('pending_paii_review', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "lms"."SeatAddMethod" AS ENUM ('domain', 'manual', 'csv', 'invite_link');

-- CreateEnum
CREATE TYPE "lms"."InstitutionApplicationStatus" AS ENUM ('pending', 'info_requested', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "lms"."RevenueShareStatus" AS ENUM ('pending', 'paid', 'voided');

-- CreateEnum
CREATE TYPE "lms"."ProgramStatus" AS ENUM ('draft', 'published', 'archived');

-- CreateEnum
CREATE TYPE "lms"."ProgramEnrollmentStatus" AS ENUM ('active', 'completed', 'suspended');

-- CreateEnum
CREATE TYPE "lms"."ProgramCourseSpecialType" AS ENUM ('capstone', 'internship');

-- CreateEnum
CREATE TYPE "lms"."ProgramCertificateStatus" AS ENUM ('active', 'revoked');

-- CreateEnum
CREATE TYPE "lms"."TranscriptShareStatus" AS ENUM ('active', 'revoked');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "lms"."NotificationType" ADD VALUE 'course_invitation_received';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'course_invitation_accepted';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'course_invitation_rejected';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'course_approved';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'course_rejected';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'certification_recommendation_received';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'program_recommendation_received';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'institution_invite_accepted';
ALTER TYPE "lms"."NotificationType" ADD VALUE 'institution_subscription_past_due';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "lms"."PaymentType" ADD VALUE 'program';
ALTER TYPE "lms"."PaymentType" ADD VALUE 'lab_sandbox';
ALTER TYPE "lms"."PaymentType" ADD VALUE 'institution_subscription';
ALTER TYPE "lms"."PaymentType" ADD VALUE 'institution_seats';

-- AlterEnum
ALTER TYPE "lms"."Role" ADD VALUE 'org_admin';

-- DropForeignKey
ALTER TABLE "lms"."assignment_entries" DROP CONSTRAINT "assignment_entries_assignment_id_fkey";

-- DropForeignKey
ALTER TABLE "lms"."assignment_entries" DROP CONSTRAINT "assignment_entries_graded_by_fkey";

-- DropForeignKey
ALTER TABLE "lms"."assignment_entries" DROP CONSTRAINT "assignment_entries_user_id_fkey";

-- DropForeignKey
ALTER TABLE "lms"."assignments" DROP CONSTRAINT "assignments_certification_id_fkey";

-- DropIndex
DROP INDEX "lms"."assignment_submissions_lesson_id_user_id_key";

-- AlterTable
ALTER TABLE "lms"."applications" ADD COLUMN     "institution_deal_id" TEXT;

-- AlterTable
ALTER TABLE "lms"."assignment_submissions" ADD COLUMN     "attempt_number" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "is_late" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_latest" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "lms"."blog_posts" ADD COLUMN     "content_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "excerpt_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "title_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "translations" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "lms"."certificates" ALTER COLUMN "exam_score" DROP NOT NULL;

-- AlterTable
ALTER TABLE "lms"."certifications" ADD COLUMN     "curriculum_overview_ar" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "description_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "faqs_json_ar" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "is_flagship" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "learning_outcomes_ar" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "long_description_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "regional_prices" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "skills_ar" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "target_audience_ar" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "title_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "translations" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "lms"."courses" ADD COLUMN     "approval_status" "lms"."CourseApprovalStatus" NOT NULL DEFAULT 'none',
ADD COLUMN     "compare_at_price" DECIMAL(10,2),
ADD COLUMN     "content_ar" JSONB,
ADD COLUMN     "created_by" TEXT,
ADD COLUMN     "created_by_role" "lms"."Role",
ADD COLUMN     "description_ar" TEXT,
ADD COLUMN     "institution_id" TEXT,
ADD COLUMN     "is_listed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "passing_score" INTEGER DEFAULT 70,
ADD COLUMN     "regional_prices" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "rejection_reason" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMP(3),
ADD COLUMN     "reviewed_by" TEXT,
ADD COLUMN     "submitted_at" TIMESTAMP(3),
ADD COLUMN     "subtitle_ar" TEXT,
ADD COLUMN     "title_ar" TEXT,
ADD COLUMN     "translations" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "visibility" "lms"."CourseVisibility" NOT NULL DEFAULT 'public';

-- AlterTable
ALTER TABLE "lms"."enrollments" ADD COLUMN     "institution_deal_id" TEXT,
ADD COLUMN     "organization_id" TEXT;

-- AlterTable
ALTER TABLE "lms"."events" ADD COLUMN     "translations" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "lms"."exam_attempts" ADD COLUMN     "in_progress_answers" JSONB,
ADD COLUMN     "overridden_at" TIMESTAMP(3),
ADD COLUMN     "overridden_by" TEXT,
ADD COLUMN     "override_reason" TEXT;

-- AlterTable
ALTER TABLE "lms"."lesson_resources" ADD COLUMN     "file_name" TEXT,
ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "lms"."lessons" ADD COLUMN     "accept_submissions" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "accepted_file_types" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "allow_file_upload" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "allow_late_submissions" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "available_from" TIMESTAMP(3),
ADD COLUMN     "available_via_link" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lab_cells_json" JSONB,
ADD COLUMN     "late_penalty_type" TEXT,
ADD COLUMN     "late_penalty_value" DOUBLE PRECISION,
ADD COLUMN     "late_submission_deadline" TIMESTAMP(3),
ADD COLUMN     "max_file_size_mb" INTEGER DEFAULT 10,
ADD COLUMN     "max_files" INTEGER DEFAULT 1,
ADD COLUMN     "open_behavior" "lms"."SublessonOpenBehavior" NOT NULL DEFAULT 'modal',
ADD COLUMN     "parent_lesson_id" TEXT,
ADD COLUMN     "rubric_json" JSONB,
ADD COLUMN     "sublesson_kind" "lms"."SublessonKind",
ADD COLUMN     "sublesson_required" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "track_views" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "visible_in_structure" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "lms"."nav_items" ADD COLUMN     "group_label" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "label_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "translations" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "lms"."page_blocks" ADD COLUMN     "content_ar" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "translations" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "lms"."pages" ADD COLUMN     "blocks" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "content_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_align" TEXT NOT NULL DEFAULT 'center',
ADD COLUMN     "hero_badge" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_badge_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_cta_href" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_cta_label" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_cta_label_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "hero_headline" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_headline_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_image_position" TEXT NOT NULL DEFAULT '50% 50%',
ADD COLUMN     "hero_image_url" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_image_zoom" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "hero_overlay" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "hero_subheadline" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hero_subheadline_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "meta_description_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "title_ar" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "translations" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "lms"."payments" ADD COLUMN     "card_brand" TEXT,
ADD COLUMN     "card_last4" TEXT,
ADD COLUMN     "institution_id" TEXT,
ADD COLUMN     "invoice_number" TEXT,
ADD COLUMN     "organization_id" TEXT,
ADD COLUMN     "receipt_number" TEXT,
ADD COLUMN     "tax_amount" DECIMAL(10,2),
ADD COLUMN     "tax_label" TEXT;

-- AlterTable
ALTER TABLE "lms"."promo_codes" DROP COLUMN "certification_id",
DROP COLUMN "course_id",
ADD COLUMN     "certification_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "course_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "lms"."users" ADD COLUMN     "can_view_exam_answers" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "email_change_app" TEXT,
ADD COLUMN     "last_organization_id" TEXT,
ADD COLUMN     "mfa_backup_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfa_secret" TEXT;

-- DropTable
DROP TABLE "lms"."assignment_entries";

-- DropTable
DROP TABLE "lms"."assignments";

-- CreateTable
CREATE TABLE "lms"."consumed_tokens" (
    "id" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consumed_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."lab_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "lesson_id" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'e2b',
    "external_sandbox_id" TEXT,
    "status" "lms"."LabSessionStatus" NOT NULL DEFAULT 'starting',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "lab_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."lab_progress" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "lesson_id" TEXT NOT NULL,
    "cell_code" JSONB NOT NULL DEFAULT '{}',
    "exercise_state" JSONB NOT NULL DEFAULT '{}',
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lab_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."lab_sandbox_access" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "stripe_customer_id" TEXT,
    "stripe_subscription_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lab_sandbox_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."faqs" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "faqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."glossary_terms" (
    "id" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "example" TEXT NOT NULL DEFAULT '',
    "related_terms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "glossary_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."ai_tool_listings" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "website_url" TEXT NOT NULL DEFAULT '',
    "logo_url" TEXT NOT NULL DEFAULT '',
    "pricing_summary" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_tool_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."community_events" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "event_date" TIMESTAMP(3),
    "location" TEXT NOT NULL DEFAULT '',
    "link_url" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."career_profiles" (
    "id" TEXT NOT NULL,
    "role_title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "responsibilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "related_cert_acronyms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "career_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."professor_students" (
    "id" TEXT NOT NULL,
    "professor_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "status" "lms"."ProfessorStudentStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "professor_students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."course_invitations" (
    "id" TEXT NOT NULL,
    "professor_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "status" "lms"."CourseInvitationStatus" NOT NULL DEFAULT 'pending',
    "invited_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "payment_status" TEXT,
    "is_recommendation" BOOLEAN NOT NULL DEFAULT false,
    "enrollment_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."certification_recommendations" (
    "id" TEXT NOT NULL,
    "professor_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "certification_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "certification_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."enrollment_course_waivers" (
    "id" TEXT NOT NULL,
    "enrollment_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "reason" TEXT,
    "waived_by" TEXT NOT NULL,
    "waived_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrollment_course_waivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."institution_certification_deals" (
    "id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "certification_id" TEXT NOT NULL,
    "discount_type" TEXT NOT NULL DEFAULT 'percentage',
    "discount_value" DECIMAL(10,2) NOT NULL,
    "exam_exempt" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institution_certification_deals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."enrollment_institution_completions" (
    "id" TEXT NOT NULL,
    "enrollment_id" TEXT NOT NULL,
    "reason" TEXT,
    "confirmed_by" TEXT NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "lms"."InstitutionCompletionStatus" NOT NULL DEFAULT 'pending_paii_review',
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "rejection_reason" TEXT,

    CONSTRAINT "enrollment_institution_completions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."assignment_submission_files" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_size" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignment_submission_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."languages" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "native_name" TEXT NOT NULL,
    "is_rtl" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "languages_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "lms"."currencies" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "fx_rate" DECIMAL(14,6) NOT NULL DEFAULT 1,
    "fx_rate_source" TEXT NOT NULL DEFAULT 'manual',
    "fx_rate_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "currencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."external_pdu_submissions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "certificate_id" TEXT NOT NULL,
    "certification_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "provider" TEXT,
    "description" TEXT,
    "activity_date" TIMESTAMP(3) NOT NULL,
    "proof_url" TEXT,
    "requested_pdu_value" DECIMAL(5,2),
    "status" "lms"."ExternalPduStatus" NOT NULL DEFAULT 'pending',
    "awarded_pdu_value" DECIMAL(5,2),
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "external_pdu_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."leadership_members" (
    "id" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "is_lead" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL,
    "hide_name_publicly" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "responsibilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bio" TEXT NOT NULL DEFAULT '',
    "expertise_areas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "image_url" TEXT NOT NULL DEFAULT '',
    "linkedin_url" TEXT NOT NULL DEFAULT '',
    "website_url" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leadership_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."access_review_logs" (
    "id" TEXT NOT NULL,
    "reviewed_by_user_id" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_review_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."data_subject_requests" (
    "id" TEXT NOT NULL,
    "requester_email" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL DEFAULT '',
    "request_type" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'new',
    "internal_notes" TEXT NOT NULL DEFAULT '',
    "resolved_by_user_id" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "data_subject_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."incident_log_entries" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "is_tabletop_exercise" BOOLEAN NOT NULL DEFAULT false,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "public_summary" TEXT NOT NULL DEFAULT '',
    "internal_description" TEXT NOT NULL DEFAULT '',
    "internal_root_cause" TEXT NOT NULL DEFAULT '',
    "internal_remediation" TEXT NOT NULL DEFAULT '',
    "detected_at" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "incident_log_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."system_components" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'operational',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."leads" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "interest" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "page_url" TEXT NOT NULL DEFAULT '',
    "organization" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."institutions" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" "lms"."InstitutionStatus" NOT NULL DEFAULT 'active',
    "logo_url" TEXT,
    "description" TEXT,
    "website" TEXT,
    "contact_email" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "has_access_pass" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "institutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."seat_price_tiers" (
    "id" TEXT NOT NULL,
    "min_seats" INTEGER NOT NULL,
    "max_seats" INTEGER,
    "price_per_seat" DECIMAL(10,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seat_price_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."institution_seat_licenses" (
    "id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "seats_purchased" INTEGER NOT NULL DEFAULT 0,
    "renewal_period_months" INTEGER NOT NULL DEFAULT 12,
    "expires_at" TIMESTAMP(3),
    "invite_token" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institution_seat_licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."seat_redemptions" (
    "id" TEXT NOT NULL,
    "seat_license_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "added_via" "lms"."SeatAddMethod" NOT NULL,
    "redeemed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seat_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."institution_applications" (
    "id" TEXT NOT NULL,
    "institution_name" TEXT NOT NULL,
    "institution_type" TEXT,
    "contact_name" TEXT NOT NULL,
    "contact_title" TEXT,
    "contact_email" TEXT NOT NULL,
    "contact_phone" TEXT,
    "website" TEXT,
    "domain" TEXT,
    "address_line1" TEXT,
    "city" TEXT,
    "state_province" TEXT,
    "postal_code" TEXT,
    "country" TEXT,
    "student_count" INTEGER,
    "programs_offered" TEXT,
    "wants_access_pass" BOOLEAN NOT NULL DEFAULT true,
    "message" TEXT,
    "partnership_category" TEXT,
    "existing_ai_programs" TEXT,
    "areas_of_interest" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "collaboration_description" TEXT,
    "expected_timeline" TEXT,
    "document_url" TEXT,
    "reference_number" TEXT,
    "status" "lms"."InstitutionApplicationStatus" NOT NULL DEFAULT 'pending',
    "rejection_reason" TEXT,
    "info_request_message" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "resulting_institution_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institution_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."revenue_share_rules" (
    "id" TEXT NOT NULL,
    "professor_user_id" TEXT,
    "course_id" TEXT,
    "professor_percentage" DECIMAL(5,2) NOT NULL,
    "paii_percentage" DECIMAL(5,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "revenue_share_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."revenue_transactions" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "professor_user_id" TEXT,
    "stripe_payment_intent_id" TEXT,
    "sale_amount" DECIMAL(10,2) NOT NULL,
    "professor_amount" DECIMAL(10,2) NOT NULL,
    "paii_amount" DECIMAL(10,2) NOT NULL,
    "professor_percentage" DECIMAL(5,2) NOT NULL,
    "paii_percentage" DECIMAL(5,2) NOT NULL,
    "professor_status" "lms"."RevenueShareStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revenue_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."institution_domains" (
    "id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "verification_method" TEXT NOT NULL DEFAULT 'email_domain',
    "verified_at" TIMESTAMP(3),
    "verification_token" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "institution_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."institution_memberships" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "role" "lms"."InstitutionRole" NOT NULL,
    "status" "lms"."InstitutionMembershipStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institution_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."institution_sso_configs" (
    "id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'custom',
    "issuer_url" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_secret" TEXT NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institution_sso_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "seats_purchased" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "price_per_seat" DECIMAL(10,2),
    "renewal_period_months" INTEGER NOT NULL DEFAULT 12,
    "subscription_expires_at" TIMESTAMP(3),
    "invite_token" TEXT,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."organization_removal_logs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "full_name" TEXT,
    "account_deleted" BOOLEAN NOT NULL,
    "removed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_removal_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."organization_admins" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."programs" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "code" TEXT,
    "short_description" TEXT,
    "description" TEXT,
    "overview" TEXT,
    "learning_outcomes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "target_audience" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "prerequisites" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "related_slugs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "duration_weeks" INTEGER,
    "estimated_hours" DECIMAL(5,1),
    "level" "lms"."CourseLevel" NOT NULL DEFAULT 'beginner',
    "thumbnail_url" TEXT,
    "status" "lms"."ProgramStatus" NOT NULL DEFAULT 'draft',
    "price" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "regional_prices" JSONB NOT NULL DEFAULT '{}',
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "faqs_json" JSONB NOT NULL DEFAULT '[]',
    "testimonials" JSONB NOT NULL DEFAULT '[]',
    "marketing_meta" JSONB NOT NULL DEFAULT '{}',
    "translations" JSONB NOT NULL DEFAULT '{}',
    "enrollment_type" TEXT,
    "enrollment_start_date" TIMESTAMP(3),
    "enrollment_end_date" TIMESTAMP(3),
    "max_learners" INTEGER,
    "access_duration_days" INTEGER,
    "allow_individual_course_purchase" BOOLEAN NOT NULL DEFAULT true,
    "director_user_id" TEXT,
    "certificate_title" TEXT,
    "certificate_description" TEXT,
    "created_by" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."program_instructors" (
    "id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "is_lead" BOOLEAN NOT NULL DEFAULT false,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_instructors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."program_courses" (
    "id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "special_type" "lms"."ProgramCourseSpecialType",
    "special_metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "program_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."program_enrollments" (
    "id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "lms"."ProgramEnrollmentStatus" NOT NULL DEFAULT 'active',
    "progress_percentage" INTEGER NOT NULL DEFAULT 0,
    "enrolled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "access_expires_at" TIMESTAMP(3),
    "stripe_payment_intent_id" TEXT,
    "amount_paid" DECIMAL(10,2),
    "organization_id" TEXT,

    CONSTRAINT "program_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."program_course_waivers" (
    "id" TEXT NOT NULL,
    "program_enrollment_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "reason" TEXT,
    "waived_by" TEXT NOT NULL,
    "waived_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_course_waivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."program_recommendations" (
    "id" TEXT NOT NULL,
    "professor_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "program_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."program_certificates" (
    "id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "program_enrollment_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "certificate_number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verification_url" TEXT,
    "status" "lms"."ProgramCertificateStatus" NOT NULL DEFAULT 'active',
    "revoked_at" TIMESTAMP(3),
    "revocation_reason" TEXT,

    CONSTRAINT "program_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."transcripts" (
    "id" TEXT NOT NULL,
    "transcript_number" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "program_enrollment_id" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transcripts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."transcript_shares" (
    "id" TEXT NOT NULL,
    "transcript_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "status" "lms"."TranscriptShareStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revocation_reason" TEXT,

    CONSTRAINT "transcript_shares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "consumed_tokens_jti_key" ON "lms"."consumed_tokens"("jti");

-- CreateIndex
CREATE INDEX "lab_sessions_user_id_status_idx" ON "lms"."lab_sessions"("user_id", "status");

-- CreateIndex
CREATE INDEX "lab_sessions_status_last_active_at_idx" ON "lms"."lab_sessions"("status", "last_active_at");

-- CreateIndex
CREATE INDEX "lab_progress_user_id_idx" ON "lms"."lab_progress"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_progress_user_id_lesson_id_key" ON "lms"."lab_progress"("user_id", "lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_sandbox_access_user_id_key" ON "lms"."lab_sandbox_access"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_sandbox_access_stripe_subscription_id_key" ON "lms"."lab_sandbox_access"("stripe_subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "glossary_terms_slug_key" ON "lms"."glossary_terms"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ai_tool_listings_slug_key" ON "lms"."ai_tool_listings"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "community_events_slug_key" ON "lms"."community_events"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "career_profiles_slug_key" ON "lms"."career_profiles"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "professor_students_professor_id_student_id_key" ON "lms"."professor_students"("professor_id", "student_id");

-- CreateIndex
CREATE INDEX "course_invitations_student_id_status_idx" ON "lms"."course_invitations"("student_id", "status");

-- CreateIndex
CREATE INDEX "course_invitations_professor_id_course_id_idx" ON "lms"."course_invitations"("professor_id", "course_id");

-- CreateIndex
CREATE INDEX "certification_recommendations_student_id_idx" ON "lms"."certification_recommendations"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "certification_recommendations_professor_id_student_id_certi_key" ON "lms"."certification_recommendations"("professor_id", "student_id", "certification_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_course_waivers_enrollment_id_course_id_key" ON "lms"."enrollment_course_waivers"("enrollment_id", "course_id");

-- CreateIndex
CREATE UNIQUE INDEX "institution_certification_deals_institution_id_certificatio_key" ON "lms"."institution_certification_deals"("institution_id", "certification_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_institution_completions_enrollment_id_key" ON "lms"."enrollment_institution_completions"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "currencies_code_key" ON "lms"."currencies"("code");

-- CreateIndex
CREATE INDEX "external_pdu_submissions_user_id_idx" ON "lms"."external_pdu_submissions"("user_id");

-- CreateIndex
CREATE INDEX "external_pdu_submissions_certificate_id_idx" ON "lms"."external_pdu_submissions"("certificate_id");

-- CreateIndex
CREATE INDEX "external_pdu_submissions_status_idx" ON "lms"."external_pdu_submissions"("status");

-- CreateIndex
CREATE INDEX "leadership_members_section_idx" ON "lms"."leadership_members"("section");

-- CreateIndex
CREATE INDEX "data_subject_requests_status_idx" ON "lms"."data_subject_requests"("status");

-- CreateIndex
CREATE INDEX "incident_log_entries_is_public_idx" ON "lms"."incident_log_entries"("is_public");

-- CreateIndex
CREATE INDEX "leads_email_idx" ON "lms"."leads"("email");

-- CreateIndex
CREATE UNIQUE INDEX "institutions_code_key" ON "lms"."institutions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "institutions_slug_key" ON "lms"."institutions"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "institution_seat_licenses_institution_id_key" ON "lms"."institution_seat_licenses"("institution_id");

-- CreateIndex
CREATE UNIQUE INDEX "institution_seat_licenses_invite_token_key" ON "lms"."institution_seat_licenses"("invite_token");

-- CreateIndex
CREATE UNIQUE INDEX "seat_redemptions_seat_license_id_user_id_key" ON "lms"."seat_redemptions"("seat_license_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "institution_applications_reference_number_key" ON "lms"."institution_applications"("reference_number");

-- CreateIndex
CREATE UNIQUE INDEX "institution_applications_resulting_institution_id_key" ON "lms"."institution_applications"("resulting_institution_id");

-- CreateIndex
CREATE UNIQUE INDEX "revenue_share_rules_professor_user_id_key" ON "lms"."revenue_share_rules"("professor_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "revenue_share_rules_course_id_key" ON "lms"."revenue_share_rules"("course_id");

-- CreateIndex
CREATE INDEX "revenue_transactions_course_id_idx" ON "lms"."revenue_transactions"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "institution_domains_domain_key" ON "lms"."institution_domains"("domain");

-- CreateIndex
CREATE INDEX "institution_domains_institution_id_idx" ON "lms"."institution_domains"("institution_id");

-- CreateIndex
CREATE INDEX "institution_memberships_institution_id_role_idx" ON "lms"."institution_memberships"("institution_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "institution_memberships_user_id_institution_id_key" ON "lms"."institution_memberships"("user_id", "institution_id");

-- CreateIndex
CREATE UNIQUE INDEX "institution_sso_configs_institution_id_key" ON "lms"."institution_sso_configs"("institution_id");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_invite_token_key" ON "lms"."organizations"("invite_token");

-- CreateIndex
CREATE INDEX "organization_removal_logs_organization_id_idx" ON "lms"."organization_removal_logs"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_admins_user_id_key" ON "lms"."organization_admins"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "programs_slug_key" ON "lms"."programs"("slug");

-- CreateIndex
CREATE INDEX "programs_slug_idx" ON "lms"."programs"("slug");

-- CreateIndex
CREATE INDEX "programs_status_idx" ON "lms"."programs"("status");

-- CreateIndex
CREATE UNIQUE INDEX "program_instructors_program_id_user_id_key" ON "lms"."program_instructors"("program_id", "user_id");

-- CreateIndex
CREATE INDEX "program_courses_program_id_sort_order_idx" ON "lms"."program_courses"("program_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "program_courses_program_id_course_id_key" ON "lms"."program_courses"("program_id", "course_id");

-- CreateIndex
CREATE INDEX "program_enrollments_program_id_status_idx" ON "lms"."program_enrollments"("program_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "program_enrollments_user_id_program_id_key" ON "lms"."program_enrollments"("user_id", "program_id");

-- CreateIndex
CREATE UNIQUE INDEX "program_course_waivers_program_enrollment_id_course_id_key" ON "lms"."program_course_waivers"("program_enrollment_id", "course_id");

-- CreateIndex
CREATE UNIQUE INDEX "program_recommendations_professor_id_student_id_program_id_key" ON "lms"."program_recommendations"("professor_id", "student_id", "program_id");

-- CreateIndex
CREATE UNIQUE INDEX "program_certificates_program_enrollment_id_key" ON "lms"."program_certificates"("program_enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "program_certificates_certificate_number_key" ON "lms"."program_certificates"("certificate_number");

-- CreateIndex
CREATE UNIQUE INDEX "transcripts_transcript_number_key" ON "lms"."transcripts"("transcript_number");

-- CreateIndex
CREATE UNIQUE INDEX "transcripts_user_id_program_id_key" ON "lms"."transcripts"("user_id", "program_id");

-- CreateIndex
CREATE UNIQUE INDEX "transcript_shares_token_key" ON "lms"."transcript_shares"("token");

-- CreateIndex
CREATE INDEX "assignment_submissions_lesson_id_user_id_is_latest_idx" ON "lms"."assignment_submissions"("lesson_id", "user_id", "is_latest");

-- CreateIndex
CREATE INDEX "courses_institution_id_idx" ON "lms"."courses"("institution_id");

-- CreateIndex
CREATE INDEX "enrollments_organization_id_idx" ON "lms"."enrollments"("organization_id");

-- CreateIndex
CREATE INDEX "lessons_parent_lesson_id_idx" ON "lms"."lessons"("parent_lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_invoice_number_key" ON "lms"."payments"("invoice_number");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_number_key" ON "lms"."payments"("receipt_number");

-- AddForeignKey
ALTER TABLE "lms"."users" ADD CONSTRAINT "users_last_organization_id_fkey" FOREIGN KEY ("last_organization_id") REFERENCES "lms"."organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."lessons" ADD CONSTRAINT "lessons_parent_lesson_id_fkey" FOREIGN KEY ("parent_lesson_id") REFERENCES "lms"."lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."lab_sessions" ADD CONSTRAINT "lab_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."lab_sessions" ADD CONSTRAINT "lab_sessions_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lms"."lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."lab_progress" ADD CONSTRAINT "lab_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."lab_progress" ADD CONSTRAINT "lab_progress_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lms"."lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."lab_sandbox_access" ADD CONSTRAINT "lab_sandbox_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."courses" ADD CONSTRAINT "courses_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."courses" ADD CONSTRAINT "courses_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."courses" ADD CONSTRAINT "courses_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "lms"."institutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."professor_students" ADD CONSTRAINT "professor_students_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."professor_students" ADD CONSTRAINT "professor_students_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."course_invitations" ADD CONSTRAINT "course_invitations_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."course_invitations" ADD CONSTRAINT "course_invitations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."course_invitations" ADD CONSTRAINT "course_invitations_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."certification_recommendations" ADD CONSTRAINT "certification_recommendations_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."certification_recommendations" ADD CONSTRAINT "certification_recommendations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."certification_recommendations" ADD CONSTRAINT "certification_recommendations_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "lms"."certifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."applications" ADD CONSTRAINT "applications_institution_deal_id_fkey" FOREIGN KEY ("institution_deal_id") REFERENCES "lms"."institution_certification_deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollments" ADD CONSTRAINT "enrollments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "lms"."organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollments" ADD CONSTRAINT "enrollments_institution_deal_id_fkey" FOREIGN KEY ("institution_deal_id") REFERENCES "lms"."institution_certification_deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollment_course_waivers" ADD CONSTRAINT "enrollment_course_waivers_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "lms"."enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollment_course_waivers" ADD CONSTRAINT "enrollment_course_waivers_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollment_course_waivers" ADD CONSTRAINT "enrollment_course_waivers_waived_by_fkey" FOREIGN KEY ("waived_by") REFERENCES "lms"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_certification_deals" ADD CONSTRAINT "institution_certification_deals_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "lms"."institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_certification_deals" ADD CONSTRAINT "institution_certification_deals_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "lms"."certifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollment_institution_completions" ADD CONSTRAINT "enrollment_institution_completions_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "lms"."enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollment_institution_completions" ADD CONSTRAINT "enrollment_institution_completions_confirmed_by_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "lms"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."enrollment_institution_completions" ADD CONSTRAINT "enrollment_institution_completions_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."assignment_submission_files" ADD CONSTRAINT "assignment_submission_files_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "lms"."assignment_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."external_pdu_submissions" ADD CONSTRAINT "external_pdu_submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."external_pdu_submissions" ADD CONSTRAINT "external_pdu_submissions_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "lms"."certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."external_pdu_submissions" ADD CONSTRAINT "external_pdu_submissions_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."payments" ADD CONSTRAINT "payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "lms"."organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."payments" ADD CONSTRAINT "payments_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "lms"."institutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_seat_licenses" ADD CONSTRAINT "institution_seat_licenses_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "lms"."institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."seat_redemptions" ADD CONSTRAINT "seat_redemptions_seat_license_id_fkey" FOREIGN KEY ("seat_license_id") REFERENCES "lms"."institution_seat_licenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."seat_redemptions" ADD CONSTRAINT "seat_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_applications" ADD CONSTRAINT "institution_applications_resulting_institution_id_fkey" FOREIGN KEY ("resulting_institution_id") REFERENCES "lms"."institutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."revenue_share_rules" ADD CONSTRAINT "revenue_share_rules_professor_user_id_fkey" FOREIGN KEY ("professor_user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."revenue_share_rules" ADD CONSTRAINT "revenue_share_rules_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."revenue_transactions" ADD CONSTRAINT "revenue_transactions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."revenue_transactions" ADD CONSTRAINT "revenue_transactions_professor_user_id_fkey" FOREIGN KEY ("professor_user_id") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_domains" ADD CONSTRAINT "institution_domains_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "lms"."institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_memberships" ADD CONSTRAINT "institution_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_memberships" ADD CONSTRAINT "institution_memberships_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "lms"."institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."institution_sso_configs" ADD CONSTRAINT "institution_sso_configs_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "lms"."institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."organization_removal_logs" ADD CONSTRAINT "organization_removal_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "lms"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."organization_admins" ADD CONSTRAINT "organization_admins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."organization_admins" ADD CONSTRAINT "organization_admins_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "lms"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."programs" ADD CONSTRAINT "programs_director_user_id_fkey" FOREIGN KEY ("director_user_id") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."programs" ADD CONSTRAINT "programs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_instructors" ADD CONSTRAINT "program_instructors_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "lms"."programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_instructors" ADD CONSTRAINT "program_instructors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_courses" ADD CONSTRAINT "program_courses_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "lms"."programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_courses" ADD CONSTRAINT "program_courses_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_enrollments" ADD CONSTRAINT "program_enrollments_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "lms"."programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_enrollments" ADD CONSTRAINT "program_enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_enrollments" ADD CONSTRAINT "program_enrollments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "lms"."organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_course_waivers" ADD CONSTRAINT "program_course_waivers_program_enrollment_id_fkey" FOREIGN KEY ("program_enrollment_id") REFERENCES "lms"."program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_course_waivers" ADD CONSTRAINT "program_course_waivers_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_course_waivers" ADD CONSTRAINT "program_course_waivers_waived_by_fkey" FOREIGN KEY ("waived_by") REFERENCES "lms"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_recommendations" ADD CONSTRAINT "program_recommendations_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_recommendations" ADD CONSTRAINT "program_recommendations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_recommendations" ADD CONSTRAINT "program_recommendations_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "lms"."programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_certificates" ADD CONSTRAINT "program_certificates_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "lms"."programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_certificates" ADD CONSTRAINT "program_certificates_program_enrollment_id_fkey" FOREIGN KEY ("program_enrollment_id") REFERENCES "lms"."program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."program_certificates" ADD CONSTRAINT "program_certificates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."transcripts" ADD CONSTRAINT "transcripts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."transcripts" ADD CONSTRAINT "transcripts_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "lms"."programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."transcripts" ADD CONSTRAINT "transcripts_program_enrollment_id_fkey" FOREIGN KEY ("program_enrollment_id") REFERENCES "lms"."program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."transcript_shares" ADD CONSTRAINT "transcript_shares_transcript_id_fkey" FOREIGN KEY ("transcript_id") REFERENCES "lms"."transcripts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

