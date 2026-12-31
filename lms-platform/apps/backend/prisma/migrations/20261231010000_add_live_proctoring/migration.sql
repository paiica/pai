-- Live proctoring. Additive only: new nullable columns on exam_attempts and
-- two new tables. No existing row is updated or deleted.
--
-- exam_attempts.exam_session_id links an attempt to the booked session it was
-- started from; paused_at / terminated_* record a proctor's pause or
-- termination. proctor_actions is the audit trail of warnings, pauses,
-- resumes and terminations. proctor_signals carries the short-lived WebRTC
-- connection set-up between a proctor's browser and a student's exam room.

-- AlterTable
ALTER TABLE "lms"."exam_attempts" ADD COLUMN     "exam_session_id" TEXT,
ADD COLUMN     "paused_at" TIMESTAMP(3),
ADD COLUMN     "terminated_at" TIMESTAMP(3),
ADD COLUMN     "terminated_by" TEXT,
ADD COLUMN     "termination_reason" TEXT;

-- CreateTable
CREATE TABLE "lms"."proctor_actions" (
    "id" TEXT NOT NULL,
    "attempt_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMP(3),

    CONSTRAINT "proctor_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."proctor_signals" (
    "id" TEXT NOT NULL,
    "attempt_id" TEXT NOT NULL,
    "proctor_id" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proctor_signals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "proctor_actions_attempt_id_created_at_idx" ON "lms"."proctor_actions"("attempt_id", "created_at");

-- CreateIndex
CREATE INDEX "proctor_signals_attempt_id_direction_created_at_idx" ON "lms"."proctor_signals"("attempt_id", "direction", "created_at");

-- CreateIndex
CREATE INDEX "proctor_signals_created_at_idx" ON "lms"."proctor_signals"("created_at");

-- CreateIndex
CREATE INDEX "exam_attempts_exam_session_id_idx" ON "lms"."exam_attempts"("exam_session_id");

-- AddForeignKey
ALTER TABLE "lms"."exam_attempts" ADD CONSTRAINT "exam_attempts_exam_session_id_fkey" FOREIGN KEY ("exam_session_id") REFERENCES "lms"."exam_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."proctor_actions" ADD CONSTRAINT "proctor_actions_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "lms"."exam_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms"."proctor_signals" ADD CONSTRAINT "proctor_signals_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "lms"."exam_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

