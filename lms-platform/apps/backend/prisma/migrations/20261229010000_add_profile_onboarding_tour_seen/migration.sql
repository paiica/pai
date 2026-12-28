-- TAVI's first-visit portal tour. Existing profiles are added as "seen"
-- (the tour is for new students), then the default flips to false so every
-- profile created from now on gets the tour once. Both steps are DDL only;
-- no existing row is updated.

-- AlterTable
ALTER TABLE "lms"."profiles" ADD COLUMN     "onboarding_tour_seen" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "lms"."profiles" ALTER COLUMN "onboarding_tour_seen" SET DEFAULT false;
