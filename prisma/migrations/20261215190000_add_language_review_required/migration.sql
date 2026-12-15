-- P2-05: per-language "review required". Additive only: one new nullable
-- column (null = not required). No existing row is rewritten.

-- AlterTable
ALTER TABLE "ProjectLanguage" ADD COLUMN "reviewRequired" BOOLEAN;
