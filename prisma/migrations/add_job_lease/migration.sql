-- AlterTable
ALTER TABLE "WebhookJob" ADD COLUMN     "leaseToken" TEXT;

-- CreateIndex
CREATE INDEX "WebhookJob_status_lockedAt_idx" ON "WebhookJob"("status", "lockedAt");
