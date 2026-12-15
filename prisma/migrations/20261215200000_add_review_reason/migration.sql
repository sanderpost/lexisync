-- P2-05: a reviewer's reason for rejecting a translation. Additive only:
-- one new nullable column. No existing row is rewritten.

-- AlterTable
ALTER TABLE "Translation" ADD COLUMN "reviewReason" TEXT;
