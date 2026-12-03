-- Editor v2 (ED-7): key metadata for translators.
-- Additive only: three nullable/defaulted columns on "Key". No data is
-- changed or removed, and the CDN payload does not include these fields.
-- Take a database snapshot before applying.

-- AlterTable
ALTER TABLE "Key" ADD COLUMN     "description" TEXT,
ADD COLUMN     "maxLength" INTEGER,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];
