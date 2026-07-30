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

if [ "${SKIP_DB_PUSH:-0}" != "1" ]; then
  echo "[lexisync] prisma db push"
  if [ -x ./node_modules/.bin/prisma ]; then
    ./node_modules/.bin/prisma db push --skip-generate --accept-data-loss || true
  else
    echo "[lexisync] prisma binary missing — skip db push"
  fi
fi

mkdir -p "${CDN_DATA_DIR:-/data/cdn}"
echo "[lexisync] starting $*"
exec "$@"
