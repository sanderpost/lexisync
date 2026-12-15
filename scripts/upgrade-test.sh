#!/usr/bin/env bash
# Runs with bash 3.2+ (macOS) and bash 5 (CI). JSON bodies are built in variables because
# bash 3.2 mis-parses escaped quotes inside "$(...)".
# P1-10: upgrade from the released image 1.1.0 to the image built from this commit,
# and restore a backup into an empty database.
#
#   1. start ghcr.io/sanderpost/lexisync:1.1.0 on an empty Postgres, seed through the API
#      (admin, project, translations, published version v1, API keys)
#   2. back up: pg_dump + CDN volume
#   3. start the new image on the same database and volume
#   4. check: migrations applied, /api/health 200, login 200, published CDN file
#      byte-identical, API keys created on 1.1.0 still authenticate (200)
#      (P2-02: a legacy 'member' seeded on 1.1.0 is a manager now, the owner is unchanged)
#   5. restore the dump into an empty database (+ CDN volume) and start the new image
#
# Env: NEW_IMAGE (default lexisync:local), OLD_IMAGE (default ghcr.io/sanderpost/lexisync:1.1.0),
#      UPGRADE_TEST_PREFIX (container/volume name prefix, default p110).
set -euo pipefail

NEW_IMAGE=${NEW_IMAGE:-lexisync:local}
OLD_IMAGE=${OLD_IMAGE:-ghcr.io/sanderpost/lexisync:1.1.0}
P=${UPGRADE_TEST_PREFIX:-p110}
NET=$P-net
PG=$P-pg
OLD=$P-old
NEW=$P-new
REST=$P-restored
PORT=${UPGRADE_TEST_PORT:-53181}
RPORT=${UPGRADE_TEST_RESTORE_PORT:-53182}
WORK=$(mktemp -d)
SECRET=upgrade-test-session-secret-0123456789abcdef
JSON='Content-Type: application/json'
EMAIL=admin@upgrade.test
PASS=adminpass123

fail() { echo "FAIL: $*" >&2; exit 1; }
cleanup() {
  if [ "${KEEP:-0}" != 1 ]; then
    docker rm -f "$OLD" "$NEW" "$REST" "$PG" >/dev/null 2>&1 || true
    docker volume rm "$P-data" "$P-restore-data" >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

dburl() { echo "postgresql://lexisync:upgradetest@$PG:5432/$1"; }
psql_() { local db=$1; shift; docker exec "$PG" psql -U lexisync -d "$db" -tA "$@"; }

wait_health() {
  local url=$1 name=$2
  for _ in $(seq 1 60); do
    curl -fsS "$url/api/health" >/dev/null 2>&1 && return 0
    [ "$(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null)" = true ] || break
    sleep 2
  done
  docker logs "$name" 2>&1 | tail -40 >&2 || true
  fail "$name did not become healthy"
}

start_app() { # name image db volume hostport
  docker run -d --name "$1" --network "$NET" -p "127.0.0.1:$5:3000" \
    -v "$4:/data" \
    -e DATABASE_URL="$(dburl "$3")" \
    -e SESSION_SECRET="$SECRET" -e SELF_HOSTED=true -e LOCAL_AUTH=true \
    "$2" >/dev/null
}

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

echo "== setup"
docker network create "$NET" >/dev/null
docker volume create "$P-data" >/dev/null
docker run -d --name "$PG" --network "$NET" -e POSTGRES_USER=lexisync \
  -e POSTGRES_PASSWORD=upgradetest -e POSTGRES_DB=lexisync postgres:16 >/dev/null
for _ in $(seq 1 30); do docker exec "$PG" pg_isready -U lexisync >/dev/null 2>&1 && break; sleep 2; done

echo "== 1. start $OLD_IMAGE and seed"
docker pull -q "$OLD_IMAGE" >/dev/null
start_app "$OLD" "$OLD_IMAGE" lexisync "$P-data" "$PORT"
A="http://127.0.0.1:$PORT"
wait_health "$A" "$OLD"
jar=$WORK/jar
REGISTER_BODY="{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"name\":\"Admin\"}"
LOGIN_BODY="{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}"
[ "$(code -c "$jar" -H "$JSON" -d "$REGISTER_BODY" "$A/api/auth/local/register")" = 200 ] \
  || fail "bootstrap admin on 1.1.0"

# 1.1.0 returns the plaintext org keys here.
keys=$(curl -fsS -b "$jar" "$A/api/org/keys")
SK=$(echo "$keys" | sed -n 's/.*"apiKey":"\([^"]*\)".*/\1/p')
PUB=$(echo "$keys" | sed -n 's/.*"publicApiKey":"\([^"]*\)".*/\1/p')
CRED=$(curl -fsS -b "$jar" -H "$JSON" -d '{"name":"upgrade-test","scopes":["read"]}' "$A/api/org/keys" \
  | sed -n 's/.*"key":"\([^"]*\)".*/\1/p')
case "$SK$PUB$CRED" in *sha256\$*) fail "1.1.0 returned hashed keys";; esac
[ -n "$SK" ] && [ -n "$PUB" ] && [ -n "$CRED" ] || fail "could not read API keys from 1.1.0"

pid=$(curl -fsS -b "$jar" -H "$JSON" -d '{"name":"Upgrade","baseLanguage":"en","languages":[{"code":"en"},{"code":"nl"}]}' "$A/api/org" \
  | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
[ -n "$pid" ] || fail "create project on 1.1.0"
put() { # identifier lang value
  TRANSLATION_BODY="{\"projectId\":\"$pid\",\"namespace\":\"common\",\"identifier\":\"$1\",\"languageCode\":\"$2\",\"value\":\"$3\"}"
  [ "$(code -H "x-api-key: $SK" -H "$JSON" -d "$TRANSLATION_BODY" "$A/api/translations")" = 200 ] \
    || fail "save translation $1/$2"
}
put hello en Hello; put hello nl Hallo; put bye en Goodbye; put bye nl "Tot ziens"
PUBLISH_BODY="{\"projectId\":\"$pid\",\"version\":\"v1\"}"
curl -fsS -b "$jar" -H "$JSON" -d "$PUBLISH_BODY" "$A/api/publish" | grep -q '"status":"published"' \
  || fail "publish v1 on 1.1.0"
CDN="/api/cdn-files/cdn/$pid/v1/nl/common.json"
curl -fsS "$A$CDN" > "$WORK/cdn-old.json" || fail "fetch published CDN file on 1.1.0"
grep -q '"hello":"Hallo"' "$WORK/cdn-old.json" || fail "published CDN file has unexpected content: $(cat "$WORK/cdn-old.json")"
for k in "$SK" "$PUB" "$CRED"; do
  [ "$(code -H "x-api-key: $k" "$A/api/v1/projects")" = 200 ] || fail "API key does not authenticate on 1.1.0"
done
echo "seeded on 1.1.0: project $pid, v1 published, 3 API keys"

# P2-02: a pre-2.0 organization has a legacy role "member" (1.1.0 had no way to invite, so it is
# inserted directly). The 2.0 data migration must turn it into "manager" and leave the owner alone.
psql_ lexisync -c "INSERT INTO \"User\"(id,email,\"updatedAt\") VALUES ('legacy-member-user','legacy-member@upgrade.test',now())" >/dev/null
psql_ lexisync -c "INSERT INTO \"Membership\"(id,\"userId\",\"organizationId\",role) SELECT 'legacy-member-ms','legacy-member-user',id,'member' FROM \"Organization\" LIMIT 1" >/dev/null
role_of() { psql_ "$1" -c "select role from \"Membership\" where \"userId\"='$2'"; }
ADMIN_ID=$(psql_ lexisync -c "select id from \"User\" where email='$EMAIL'")
roles_before=$(psql_ lexisync -c 'select role||'"'"'='"'"'||count(*) from "Membership" group by role order by role' | tr '\n' ' ')
[ "$(role_of lexisync legacy-member-user)" = member ] || fail "legacy member was not seeded"
[ "$(role_of lexisync "$ADMIN_ID")" = owner ] || fail "bootstrap admin is not an owner on 1.1.0"
echo "membership roles before the upgrade: $roles_before"

echo "== 2. back up (pg_dump + CDN volume)"
docker exec "$PG" pg_dump -U lexisync -d lexisync -Fc > "$WORK/lexisync.dump"
[ -s "$WORK/lexisync.dump" ] || fail "pg_dump empty"
docker run --rm -v "$P-data:/data:ro" -v "$WORK:/backup" alpine tar -czf /backup/cdn.tgz -C /data . >/dev/null
docker stop "$OLD" >/dev/null

echo "== 3. start $NEW_IMAGE on the same database and volume"
start_app "$NEW" "$NEW_IMAGE" lexisync "$P-data" "$PORT"
wait_health "$A" "$NEW"

echo "== 4. checks after upgrade"
logs=$(docker logs "$NEW" 2>&1)
echo "$logs" | grep -q 'prisma migrate deploy' || fail "new image did not run migrations"
echo "$logs" | grep -q 'All migrations have been successfully applied' || fail "migrations did not succeed"
echo "$logs" | grep -q 'Applying migration `20261214000000_hash_api_keys`' || fail "hash_api_keys migration was not applied during upgrade"
[ "$(code "$A/api/health")" = 200 ] || fail "/api/health not 200 after upgrade"
curl -fsS "$A/api/health" | grep -q '"db":"ok"' || fail "health db not ok"
[ "$(code -c "$WORK/jar2" -H "$JSON" -d "$LOGIN_BODY" "$A/api/auth/local/login")" = 200 ] \
  || fail "login not 200 after upgrade"
curl -fsS "$A$CDN" > "$WORK/cdn-new.json" || fail "fetch published CDN file after upgrade"
cmp -s "$WORK/cdn-old.json" "$WORK/cdn-new.json" || fail "published CDN file changed after upgrade"
echo "published CDN file byte-identical: ok"
hashed=$(psql_ lexisync -c 'select count(*) from "Organization" where "apiKey" like '"'"'sha256$%'"'"'')
[ "$hashed" = 1 ] || fail "org key was not hashed by the upgrade migration"
for pair in "org secret:$SK" "public:$PUB" "scoped:$CRED"; do
  name=${pair%%:*}; k=${pair#*:}
  code=$(code -H "x-api-key: $k" "$A/api/v1/projects")
  [ "$code" = 200 ] || fail "1.1.0 $name API key got $code after upgrade, expected 200"
  code=$(code -H "Authorization: Bearer $k" "$A/api/v1/me")
  [ "$code" = 200 ] || fail "1.1.0 $name API key (Bearer) got $code on /api/v1/me after upgrade, expected 200"
done
[ "$(code -H 'x-api-key: sk_not_a_real_key' "$A/api/v1/projects")" = 401 ] || fail "bogus key should get 401"
echo "API keys created on 1.1.0 still authenticate after upgrade: ok"

# P2-02: the data migration (member -> manager) ran; the owner is unchanged.
[ "$(role_of lexisync legacy-member-user)" = manager ] || fail "pre-2.0 member did not become manager after the upgrade"
[ "$(role_of lexisync "$ADMIN_ID")" = owner ] || fail "owner changed after the upgrade"
[ "$(psql_ lexisync -c "select count(*) from \"Membership\" where role='member'")" = 0 ] || fail "a member role is left after the upgrade"
roles_after=$(psql_ lexisync -c 'select role||'"'"'='"'"'||count(*) from "Membership" group by role order by role' | tr '\n' ' ')
echo "membership roles after the upgrade: $roles_after (before: $roles_before)"
echo "pre-2.0 member is now manager, owner unchanged: ok"

echo "== 5. restore the backup into an empty database"
docker exec "$PG" psql -U lexisync -d postgres -qc 'CREATE DATABASE lexisync_restore'
docker exec -i "$PG" pg_restore -U lexisync -d lexisync_restore --no-owner < "$WORK/lexisync.dump" \
  || fail "pg_restore"
docker volume create "$P-restore-data" >/dev/null
docker run --rm -v "$P-restore-data:/data" -v "$WORK:/backup:ro" alpine tar -xzf /backup/cdn.tgz -C /data >/dev/null
start_app "$REST" "$NEW_IMAGE" lexisync_restore "$P-restore-data" "$RPORT"
R="http://127.0.0.1:$RPORT"
wait_health "$R" "$REST"
rlogs=$(docker logs "$REST" 2>&1)
echo "$rlogs" | grep -q 'prisma migrate deploy' || fail "restored container did not run migrations"
echo "$rlogs" | grep -q 'All migrations have been successfully applied' || fail "migrations on restored database did not succeed"
[ "$(code "$R/api/health")" = 200 ] || fail "/api/health not 200 on restored database"
[ "$(code -c "$WORK/jar3" -H "$JSON" -d "$LOGIN_BODY" "$R/api/auth/local/login")" = 200 ] \
  || fail "login not 200 on restored database"
curl -fsS "$R$CDN" > "$WORK/cdn-restored.json" || fail "fetch published CDN file on restored database"
cmp -s "$WORK/cdn-old.json" "$WORK/cdn-restored.json" || fail "published CDN file differs on restored database"
for pair in "org secret:$SK" "public:$PUB" "scoped:$CRED"; do
  name=${pair%%:*}; k=${pair#*:}
  code=$(code -H "x-api-key: $k" "$R/api/v1/projects")
  [ "$code" = 200 ] || fail "1.1.0 $name API key got $code on restored database, expected 200"
done
[ "$(psql_ lexisync_restore -c 'select count(*) from "Translation"')" = "$(psql_ lexisync -c 'select count(*) from "Translation"')" ] \
  || fail "translation count differs after restore"
[ "$(role_of lexisync_restore legacy-member-user)" = manager ] || fail "restored pre-2.0 member is not a manager"
[ "$(role_of lexisync_restore "$ADMIN_ID")" = owner ] || fail "restored owner changed"
echo "restore into empty database: ok"
echo "upgrade + backup test: ok"
