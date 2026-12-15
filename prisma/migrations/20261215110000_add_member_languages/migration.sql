-- P2-02: languages assigned to a translator or reviewer. Additive only: two new columns with an
-- empty-list default; no existing row changes value. (The role change member -> manager is a
-- separate, later migration that needs PO approval.)

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN "languages" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Invitation" ADD COLUMN "languages" TEXT[] DEFAULT ARRAY[]::TEXT[];
