-- Guided course order per certification. Additive: one new column on
-- course_cert_recommendations. The only rows written are this new column,
-- filled once so each certification keeps the order its player shows today
-- (each course's Sort order, then title), numbered 1, 2, 3... per
-- certification. No other column or table is changed.

-- AlterTable
ALTER TABLE "lms"."course_cert_recommendations" ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0;

-- Backfill the new column only
UPDATE "lms"."course_cert_recommendations" r
SET "sort_order" = o.position
FROM (
  SELECT r2.course_id, r2.certification_id,
         ROW_NUMBER() OVER (PARTITION BY r2.certification_id ORDER BY c.sort_order ASC, c.title ASC)::int AS position
  FROM "lms"."course_cert_recommendations" r2
  JOIN "lms"."courses" c ON c.id = r2.course_id
) o
WHERE r.course_id = o.course_id AND r.certification_id = o.certification_id;
