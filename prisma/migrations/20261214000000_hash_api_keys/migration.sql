-- P1-09: store API keys hashed only.
-- Adds preview columns, fills them from the current plaintext keys, then
-- replaces every stored key with `sha256$<hex>` of its value. Existing keys
-- keep working: lookups hash the presented key before comparing.
-- Not reversible (hashes cannot be turned back into keys). Take a database
-- snapshot before applying.

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "apiKeyPreview" TEXT,
ADD COLUMN "publicApiKeyPreview" TEXT;

-- AlterTable
ALTER TABLE "ApiCredential" ADD COLUMN "keyPreview" TEXT;

-- Backfill previews from the plaintext keys (only rows not hashed yet).
UPDATE "Organization"
SET "apiKeyPreview" = left("apiKey", 6) || '…' || right("apiKey", 4)
WHERE "apiKey" IS NOT NULL AND "apiKey" NOT LIKE 'sha256$%';

UPDATE "Organization"
SET "publicApiKeyPreview" = left("publicApiKey", 6) || '…' || right("publicApiKey", 4)
WHERE "publicApiKey" IS NOT NULL AND "publicApiKey" NOT LIKE 'sha256$%';

UPDATE "ApiCredential"
SET "keyPreview" = left("key", 6) || '…' || right("key", 4)
WHERE "key" NOT LIKE 'sha256$%';

-- Hash the stored keys (PostgreSQL built-in sha256(), no extension needed).
UPDATE "Organization"
SET "apiKey" = 'sha256$' || encode(sha256(convert_to("apiKey", 'UTF8')), 'hex')
WHERE "apiKey" IS NOT NULL AND "apiKey" NOT LIKE 'sha256$%';

UPDATE "Organization"
SET "publicApiKey" = 'sha256$' || encode(sha256(convert_to("publicApiKey", 'UTF8')), 'hex')
WHERE "publicApiKey" IS NOT NULL AND "publicApiKey" NOT LIKE 'sha256$%';

UPDATE "ApiCredential"
SET "key" = 'sha256$' || encode(sha256(convert_to("key", 'UTF8')), 'hex')
WHERE "key" NOT LIKE 'sha256$%';
