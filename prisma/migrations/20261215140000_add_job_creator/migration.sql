-- P2-07: who started a translate job, to notify them when it finishes. Additive only: one new
-- nullable column; no existing row changes.

-- AlterTable
ALTER TABLE "TranslateJob" ADD COLUMN     "createdById" TEXT;

