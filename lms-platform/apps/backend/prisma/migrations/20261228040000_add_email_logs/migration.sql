-- CreateTable
CREATE TABLE "lms"."email_logs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "to_email" TEXT NOT NULL,
    "template" TEXT,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "provider_message_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_logs_user_id_created_at_idx" ON "lms"."email_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "email_logs_to_email_created_at_idx" ON "lms"."email_logs"("to_email", "created_at");

-- AddForeignKey
ALTER TABLE "lms"."email_logs" ADD CONSTRAINT "email_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "lms"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

