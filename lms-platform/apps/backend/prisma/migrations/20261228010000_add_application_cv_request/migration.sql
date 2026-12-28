-- A CV request is separate from a general document request: it is answered
-- by uploading a CV (which closes it), not by submitting documents.
ALTER TABLE "lms"."applications" ADD COLUMN     "cv_requested_at" TIMESTAMP(3),
ADD COLUMN     "cv_request_message" TEXT;
