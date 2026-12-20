-- Catch-up migration #3 (Dec 20, 2026).
--
-- Records the support ticket system, the membership system (Dec 19) and
-- the Dec 20 follow-ups (membership_free_certifications,
-- promo_codes.membership_plan_ids, organization_memberships), which were
-- added to schema.prisma and applied to the live database directly,
-- without a migration file.
--
-- DO NOT run this by hand on production. Production already has these
-- tables; `npm run db:baseline -- --yes` marks this migration as applied.
-- On a fresh database (local dev, CI, a new environment) it runs normally.

-- CreateEnum
CREATE TYPE "lms"."SupportTicketStatus" AS ENUM ('open', 'resolved');

-- CreateEnum
CREATE TYPE "lms"."MembershipBillingFrequency" AS ENUM ('monthly', 'annual', 'lifetime', 'one_time', 'custom');

-- CreateEnum
CREATE TYPE "lms"."MembershipStatus" AS ENUM ('active', 'expired', 'suspended', 'cancelled', 'pending');

-- CreateEnum
CREATE TYPE "lms"."MembershipPaymentStatus" AS ENUM ('paid', 'complimentary', 'refunded', 'pending', 'failed');

-- CreateEnum
CREATE TYPE "lms"."MembershipAssignmentSource" AS ENUM ('self_purchase', 'admin_individual', 'admin_bulk');

-- CreateEnum
CREATE TYPE "lms"."MembershipDiscountScope" AS ENUM ('all_courses', 'all_certifications', 'specific_course', 'specific_certification', 'category');

-- CreateEnum
CREATE TYPE "lms"."MemberResourceType" AS ENUM ('research', 'career');

-- AlterEnum
ALTER TYPE "lms"."PaymentType" ADD VALUE 'membership';

-- AlterTable
ALTER TABLE "lms"."course_enrollments" ADD COLUMN     "granted_via_membership_id" TEXT;

-- AlterTable
ALTER TABLE "lms"."payments" ADD COLUMN     "membership_id" TEXT;

-- CreateTable
CREATE TABLE "lms"."support_tickets" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "lms"."SupportTicketStatus" NOT NULL DEFAULT 'open',
    "resolved_at" TIMESTAMP(3),
    "resolved_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."membership_plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "billing_frequency" "lms"."MembershipBillingFrequency" NOT NULL,
    "duration_days" INTEGER,
    "promotional_price" DECIMAL(10,2),
    "is_recommended" BOOLEAN NOT NULL DEFAULT false,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "status" TEXT NOT NULL DEFAULT 'active',
    "terms_and_conditions" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."membership_benefits" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT,
    "category" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_benefits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."membership_plan_benefits" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "benefit_id" TEXT NOT NULL,
    "limitation_text" TEXT,

    CONSTRAINT "membership_plan_benefits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."membership_free_courses" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "course_id" TEXT,
    "category" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_free_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."membership_discount_rules" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "scope" "lms"."MembershipDiscountScope" NOT NULL,
    "course_id" TEXT,
    "certification_id" TEXT,
    "category" TEXT,
    "discount_type" TEXT NOT NULL,
    "discount_value" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_discount_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."user_memberships" (
    "id" TEXT NOT NULL,
    "membership_number" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "status" "lms"."MembershipStatus" NOT NULL DEFAULT 'pending',
    "payment_status" "lms"."MembershipPaymentStatus" NOT NULL DEFAULT 'pending',
    "assignment_source" "lms"."MembershipAssignmentSource" NOT NULL DEFAULT 'self_purchase',
    "started_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "stripe_customer_id" TEXT,
    "stripe_subscription_id" TEXT,
    "amount_paid" DECIMAL(10,2),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "granted_by" TEXT,
    "grant_reason" TEXT,
    "verification_enabled" BOOLEAN NOT NULL DEFAULT true,
    "organization_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."member_resources" (
    "id" TEXT NOT NULL,
    "resource_type" "lms"."MemberResourceType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "file_url" TEXT,
    "external_url" TEXT,
    "thumbnail_url" TEXT,
    "is_downloadable" BOOLEAN NOT NULL DEFAULT true,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMP(3),
    "min_plan_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."member_offers" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "partner_name" TEXT NOT NULL,
    "partner_logo_url" TEXT,
    "discount_type" TEXT,
    "discount_value" DECIMAL(10,2),
    "promo_code" TEXT,
    "destination_url" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "eligible_plan_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "terms" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_tickets_user_id_idx" ON "lms"."support_tickets"("user_id");

-- CreateIndex
CREATE INDEX "support_tickets_status_idx" ON "lms"."support_tickets"("status");

-- CreateIndex
CREATE UNIQUE INDEX "membership_plans_slug_key" ON "lms"."membership_plans"("slug");

-- CreateIndex
CREATE INDEX "membership_plans_status_visibility_idx" ON "lms"."membership_plans"("status", "visibility");

-- CreateIndex
CREATE UNIQUE INDEX "membership_plan_benefits_plan_id_benefit_id_key" ON "lms"."membership_plan_benefits"("plan_id", "benefit_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_free_courses_plan_id_course_id_key" ON "lms"."membership_free_courses"("plan_id", "course_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_memberships_membership_number_key" ON "lms"."user_memberships"("membership_number");

-- CreateIndex
CREATE UNIQUE INDEX "user_memberships_stripe_subscription_id_key" ON "lms"."user_memberships"("stripe_subscription_id");

-- CreateIndex
CREATE INDEX "user_memberships_user_id_idx" ON "lms"."user_memberships"("user_id");

-- CreateIndex
CREATE INDEX "user_memberships_status_idx" ON "lms"."user_memberships"("status");

-- CreateIndex
CREATE INDEX "user_memberships_plan_id_idx" ON "lms"."user_memberships"("plan_id");

-- CreateIndex
CREATE INDEX "member_resources_resource_type_is_published_idx" ON "lms"."member_resources"("resource_type", "is_published");

-- CreateIndex
CREATE INDEX "member_offers_is_active_idx" ON "lms"."member_offers"("is_active");

-- AddForeignKey
ALTER TABLE "lms"."course_enrollments" ADD CONSTRAINT "course_enrollments_granted_via_membership_id_fkey" FOREIGN KEY ("granted_via_membership_id") REFERENCES "lms"."user_memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."payments" ADD CONSTRAINT "payments_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "lms"."user_memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."support_tickets" ADD CONSTRAINT "support_tickets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."support_tickets" ADD CONSTRAINT "support_tickets_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_plan_benefits" ADD CONSTRAINT "membership_plan_benefits_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "lms"."membership_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_plan_benefits" ADD CONSTRAINT "membership_plan_benefits_benefit_id_fkey" FOREIGN KEY ("benefit_id") REFERENCES "lms"."membership_benefits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_free_courses" ADD CONSTRAINT "membership_free_courses_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "lms"."membership_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_free_courses" ADD CONSTRAINT "membership_free_courses_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_discount_rules" ADD CONSTRAINT "membership_discount_rules_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "lms"."membership_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_discount_rules" ADD CONSTRAINT "membership_discount_rules_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms"."courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_discount_rules" ADD CONSTRAINT "membership_discount_rules_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "lms"."certifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."user_memberships" ADD CONSTRAINT "user_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."user_memberships" ADD CONSTRAINT "user_memberships_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "lms"."membership_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."user_memberships" ADD CONSTRAINT "user_memberships_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "lms"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."user_memberships" ADD CONSTRAINT "user_memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "lms"."organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."member_resources" ADD CONSTRAINT "member_resources_min_plan_id_fkey" FOREIGN KEY ("min_plan_id") REFERENCES "lms"."membership_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "lms"."promo_codes" ADD COLUMN     "membership_plan_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "lms"."membership_free_certifications" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "certification_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_free_certifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."organization_memberships" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "membership_free_certifications_plan_id_certification_id_key" ON "lms"."membership_free_certifications"("plan_id", "certification_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_memberships_user_id_organization_id_key" ON "lms"."organization_memberships"("user_id", "organization_id");

-- AddForeignKey
ALTER TABLE "lms"."membership_free_certifications" ADD CONSTRAINT "membership_free_certifications_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "lms"."membership_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."membership_free_certifications" ADD CONSTRAINT "membership_free_certifications_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "lms"."certifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."organization_memberships" ADD CONSTRAINT "organization_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."organization_memberships" ADD CONSTRAINT "organization_memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "lms"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

