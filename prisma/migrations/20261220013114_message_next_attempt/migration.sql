-- DropIndex
DROP INDEX "MessageLog_status_idx";

-- AlterTable
ALTER TABLE "MessageLog" ADD COLUMN     "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "MessageLog_status_nextAttemptAt_idx" ON "MessageLog"("status", "nextAttemptAt");
