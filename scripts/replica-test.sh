#!/usr/bin/env bash
# P1-07: check that rate limits and presence are shared by two app replicas.
# Expects the stack from docker-compose.replica-test.yml to be up.
set -euo pipefail

A="http://127.0.0.1:${APP1_PORT:-53171}"
B="http://127.0.0.1:${APP2_PORT:-53172}"
LIMIT=6
fail() { echo "FAIL: $*" >&2; exit 1; }

for url in "$A" "$B"; do
  for i in $(seq 1 60); do
    curl -fsS "$url/api/health" >/dev/null 2>&1 && break
    sleep 2
  done
  curl -fsS "$url/api/health" >/dev/null || fail "$url not healthy"
done

jar1=$(mktemp); jar2=$(mktemp)
trap 'rm -f "$jar1" "$jar2"' EXIT
json='Content-Type: application/json'

# Two users: admin (bootstrap) via replica 1, second user created by the admin.
curl -fsS -c "$jar1" -H "$json" -d '{"email":"admin@replica.test","password":"adminpass123","name":"Admin"}' \
  "$A/api/auth/local/register" >/dev/null || fail "bootstrap admin"
curl -fsS -b "$jar1" -H "$json" -d '{"email":"ilse@replica.test","password":"ilsepass123","name":"Ilse"}' \
  "$A/api/admin/users" >/dev/null || fail "create second user"
# The admin-created user gets its own workspace; add it to the admin's org so both
# can open the same project (there is no invite flow yet).
docker compose -f docker-compose.replica-test.yml -p "${COMPOSE_PROJECT:-lxreplica}" exec -T postgres \
  psql -U lexisync -d lexisync -qc "INSERT INTO \"Membership\" (id, \"userId\", \"organizationId\", role, \"createdAt\") SELECT 'replica-test-m', u.id, a.\"organizationId\", 'member', now() FROM \"User\" u, \"Membership\" a JOIN \"User\" au ON au.id = a.\"userId\" WHERE u.email = 'ilse@replica.test' AND au.email = 'admin@replica.test' ON CONFLICT DO NOTHING" \
  || fail "add second user to admin org"
# Login picks the oldest membership; drop the user's own workspace membership so the
# session uses the admin's org.
docker compose -f docker-compose.replica-test.yml -p "${COMPOSE_PROJECT:-lxreplica}" exec -T postgres \
  psql -U lexisync -d lexisync -qc "DELETE FROM \"Membership\" WHERE id <> 'replica-test-m' AND \"userId\" = (SELECT id FROM \"User\" WHERE email = 'ilse@replica.test')" \
  || fail "select admin org for second user"
curl -fsS -c "$jar2" -H "$json" -d '{"email":"ilse@replica.test","password":"ilsepass123"}' \
  "$B/api/auth/local/login" >/dev/null || fail "login second user"

project=$(curl -fsS -b "$jar1" -H "$json" -d '{"name":"Replica","baseLanguage":"en","languages":[{"code":"en"},{"code":"nl"}]}' \
  "$A/api/org" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
[ -n "$project" ] || fail "create project"

# ── Presence: admin edits on replica 1, Ilse polls replica 2 and sees it. ──
curl -fsS -b "$jar1" "$A/api/catalog/changes?projectId=$project&client=tab-admin&editing=k1:nl" >/dev/null
seen=$(curl -fsS -b "$jar2" "$B/api/catalog/changes?projectId=$project&client=tab-ilse")
echo "presence on replica 2: $seen" | grep -o '"presence":\[[^]]*\]'
echo "$seen" | grep -q '"presence":\[{[^]]*"name":"Admin"[^]]*"keyId":"k1","lang":"nl"' \
  || fail "presence from replica 1 not visible on replica 2"
# And the other way round.
curl -fsS -b "$jar2" "$B/api/catalog/changes?projectId=$project&client=tab-ilse&editing=k2:nl" >/dev/null
seen=$(curl -fsS -b "$jar1" "$A/api/catalog/changes?projectId=$project&client=tab-admin&editing=k1:nl")
echo "$seen" | grep -q '"presence":\[{[^]]*"name":"Ilse"' \
  || fail "presence from replica 2 not visible on replica 1"
echo "presence shared across replicas: ok"

# ── Rate limit: LIMIT_CDN_READS_PER_IP_PER_HOUR=$LIMIT, alternate replicas. ──
codes=""
for i in $(seq 1 $((LIMIT + 2))); do
  if [ $((i % 2)) -eq 1 ]; then url=$A; else url=$B; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' -H 'x-forwarded-for: 203.0.113.7' \
    "$url/api/cdn/$project/latest/en/common")
  codes="$codes $code"
done
echo "CDN status codes alternating replicas:$codes"
n429=$(echo "$codes" | tr ' ' '\n' | grep -c '^429$' || true)
first=$(echo "$codes" | awk '{print $1}')
last=$(echo "$codes" | awk '{print $NF}')
[ "$first" != "429" ] || fail "first request was limited"
[ "$last" = "429" ] || fail "limit not enforced across replicas"
[ "$n429" -eq 2 ] || fail "expected 2 limited responses, got $n429"
echo "rate limit shared across replicas: ok"

# ── Login limit (P1-09): 10 per 15 min per IP + email, shared across replicas. ──
codes=""
for i in $(seq 1 12); do
  if [ $((i % 2)) -eq 1 ]; then url=$A; else url=$B; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "$json" -H 'x-forwarded-for: 203.0.113.8' \
    -d '{"email":"nobody@replica.test","password":"wrong-password"}' \
    "$url/api/auth/local/login")
  codes="$codes $code"
done
echo "login status codes alternating replicas:$codes"
n429=$(echo "$codes" | tr ' ' '\n' | grep -c '^429$' || true)
first=$(echo "$codes" | awk '{print $1}')
last=$(echo "$codes" | awk '{print $NF}')
[ "$first" = "401" ] || fail "first login attempt should be 401, got $first"
[ "$last" = "429" ] || fail "login limit not enforced across replicas"
[ "$n429" -eq 2 ] || fail "expected 2 limited login responses, got $n429"
# Same IP, other email is counted separately.
code=$(curl -s -o /dev/null -w '%{http_code}' -H "$json" -H 'x-forwarded-for: 203.0.113.8' \
  -d '{"email":"other@replica.test","password":"wrong-password"}' "$A/api/auth/local/login")
[ "$code" = "401" ] || fail "other email from same IP should not be limited, got $code"
echo "login limit shared across replicas: ok"

# ── Registration limit (P1-09): 10 per 15 min per IP + email, shared. ──
codes=""
for i in $(seq 1 12); do
  if [ $((i % 2)) -eq 1 ]; then url=$A; else url=$B; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "$json" -H 'x-forwarded-for: 203.0.113.9' \
    -d '{"email":"new@replica.test","password":"long-enough-password","name":"New"}' \
    "$url/api/auth/local/register")
  codes="$codes $code"
done
echo "register status codes alternating replicas:$codes"
n429=$(echo "$codes" | tr ' ' '\n' | grep -c '^429$' || true)
first=$(echo "$codes" | awk '{print $1}')
last=$(echo "$codes" | awk '{print $NF}')
[ "$first" != "429" ] || fail "first registration attempt was limited"
[ "$last" = "429" ] || fail "registration limit not enforced across replicas"
[ "$n429" -eq 2 ] || fail "expected 2 limited registration responses, got $n429"
echo "registration limit shared across replicas: ok"
