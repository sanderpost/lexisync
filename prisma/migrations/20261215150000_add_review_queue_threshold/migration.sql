-- P2-07: per-project review-queue limit for notifications. Additive only: one new nullable
-- column (null = the default, 25); no existing row changes, no backfill.

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "reviewQueueThreshold" INTEGER;

