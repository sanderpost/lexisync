-- LexiSync is free and self-hosted: drop all subscription/billing state.
-- Take a database backup/snapshot before applying.
ALTER TABLE IF EXISTS "BillingEvent" DROP CONSTRAINT IF EXISTS "BillingEvent_organizationId_fkey";
DROP TABLE IF EXISTS "BillingEvent";

DROP INDEX IF EXISTS "Organization_stripe_id_key";
DROP INDEX IF EXISTS "Organization_subscriptionId_key";

ALTER TABLE "Organization"
  DROP COLUMN IF EXISTS "billingGraceUntil",
  DROP COLUMN IF EXISTS "billingSuspendedAt",
  DROP COLUMN IF EXISTS "plan",
  DROP COLUMN IF EXISTS "stripe_id",
  DROP COLUMN IF EXISTS "subscriptionId",
  DROP COLUMN IF EXISTS "subscriptionPriceId",
  DROP COLUMN IF EXISTS "subscriptionStatus";
