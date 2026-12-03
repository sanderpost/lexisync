-- Remove AI pricing/budget remnants from the licensing era.
-- AI translate stays (BYOK + platform toggle + per-request limits).
-- Drops only AI cost/budget data; everything else is untouched.
-- Take a database backup/snapshot before applying.

-- 1. Platform AI config row: 'ai.pricing' -> 'ai.settings', dropping the token
--    rate fields. Model, base URL, toggle and per-request limits are kept.
--    (The BYOK key lives in the separate 'ai.secrets' row and is not touched.)
INSERT INTO "PlatformSetting" ("key", "value", "updatedAt", "updatedBy")
SELECT 'ai.settings',
       "value" - 'inputUsdPerMTok' - 'outputUsdPerMTok',
       CURRENT_TIMESTAMP,
       "updatedBy"
FROM "PlatformSetting"
WHERE "key" = 'ai.pricing'
ON CONFLICT ("key") DO NOTHING;

DELETE FROM "PlatformSetting" WHERE "key" = 'ai.pricing';

-- 2. Per-call AI cost ledger (only used for cents and monthly budget checks).
DROP TABLE IF EXISTS "AiUsageLedger";

-- 3. Org AI budget caps.
ALTER TABLE "Organization"
  DROP COLUMN IF EXISTS "aiBudgetMonthlyCents",
  DROP COLUMN IF EXISTS "aiBudgetPerRunCents";

-- 4. Job / job-item cost and budget columns.
ALTER TABLE "TranslateJob"
  DROP COLUMN IF EXISTS "costCentsEstimated",
  DROP COLUMN IF EXISTS "costCentsActual",
  DROP COLUMN IF EXISTS "budgetRunCents";

ALTER TABLE "TranslateJobItem"
  DROP COLUMN IF EXISTS "costCents";
