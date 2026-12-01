#!/bin/sh
set -e
echo "[lexisync] entrypoint"

if [ -n "$DATABASE_URL" ]; then
  export POSTGRES_PRISMA_URL="${POSTGRES_PRISMA_URL:-$DATABASE_URL}"
  export POSTGRES_URL_NON_POOLING="${POSTGRES_URL_NON_POOLING:-$DATABASE_URL}"
fi

if [ -z "$SESSION_SECRET" ] || [ "${#SESSION_SECRET}" -lt 32 ]; then
  echo "[lexisync] WARNING: SESSION_SECRET missing or short — set a ≥32 char secret"
fi

# Database migrations (prisma migrate deploy). Fails loudly — back up first.
# SKIP_MIGRATIONS=1 (or legacy SKIP_DB_PUSH=1) skips this step.
if [ "${SKIP_MIGRATIONS:-${SKIP_DB_PUSH:-0}}" != "1" ]; then
  PRISMA="${PRISMA_CLI:-/opt/prisma-cli/node_modules/.bin/prisma}"
  if [ ! -x "$PRISMA" ]; then
    echo "[lexisync] ERROR: prisma binary missing — cannot migrate"
    exit 1
  fi
  echo "[lexisync] prisma migrate deploy"
  if ! OUT=$($PRISMA migrate deploy 2>&1); then
    echo "$OUT"
    if echo "$OUT" | grep -q "P3005"; then
      # Existing database created by `prisma db push` (pre-1.0 images):
      # mark the baseline as applied, then apply the remaining migrations.
      echo "[lexisync] existing schema without migration history — baselining"
      $PRISMA migrate resolve --applied 0_init
      $PRISMA migrate resolve --applied 20260726174420_add_source_language
      $PRISMA migrate deploy
    else
      echo "[lexisync] ERROR: migrations failed"
      exit 1
    fi
  else
    echo "$OUT"
  fi
fi

mkdir -p "${CDN_DATA_DIR:-/data/cdn}"
echo "[lexisync] starting $*"
exec "$@"
