-- ED-9: fuzzy translation memory via pg_trgm. Additive only.
-- Safe on existing installs: IF NOT EXISTS everywhere, and a database where
-- the extension cannot be created (no privilege / not installed) still
-- migrates; the app then hides fuzzy matches (exact/normalized keep working).
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm unavailable (%); fuzzy TM matches disabled', SQLERRM;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS "TranslationMemoryEntry_sourceNormalized_trgm_idx"
      ON "TranslationMemoryEntry" USING GIN ("sourceNormalized" gin_trgm_ops);
  END IF;
END
$$;
