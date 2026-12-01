-- Catch-up for databases that were created with `prisma db push` before
-- per-project API keys existed (baseline-resolved installs, hosted DB).
-- No-op on databases created from 0_init.
ALTER TABLE "ApiCredential" ADD COLUMN IF NOT EXISTS "projectId" TEXT;
ALTER TABLE "ApiCredential" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ApiCredential_projectId_fkey'
  ) THEN
    ALTER TABLE "ApiCredential"
      ADD CONSTRAINT "ApiCredential_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
