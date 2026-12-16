# LexiSync — Docker self-hosting

One **app** container (`ghcr.io/sanderpost/lexisync`) plus Postgres — bundled via a compose
profile, or any external Postgres 14+.

## Quick start (prebuilt image)

```bash
git clone https://github.com/sanderpost/lexisync.git && cd lexisync
cp .env.docker.example .env.docker
# edit .env.docker: SESSION_SECRET (openssl rand -hex 32) and POSTGRES_PASSWORD
# (also in DATABASE_URL)

docker compose -f docker-compose.ghcr.yml --env-file .env.docker --profile postgres up -d
curl -s http://localhost:3000/api/health     # {"ok":true,"db":"ok",...}
```

Open <http://localhost:3000> → **Create platform admin** (the first user).
Later: **Platform admin → Accounts → Create local account**.

LexiSync is free and has no plans: every feature is available. Usage limits are optional
(`LIMIT_*`, unlimited by default).

External Postgres instead: set `DATABASE_URL` to your database and leave out
`--profile postgres`.

Build from source instead of pulling: `docker compose --env-file .env.docker up -d --build`
(`docker-compose.yml`, external Postgres).

## Configuration

[`.env.docker.example`](../.env.docker.example) is the complete, commented reference. The
essentials:

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Postgres connection string (required) |
| `SESSION_SECRET` | Session signing, ≥ 32 chars (required) |
| `ENCRYPTION_KEY` | Encrypts stored secrets (BYOK AI keys, provider keys, Slack/Teams webhook URLs); defaults to `SESSION_SECRET`. Changing it makes stored secrets unreadable until re-entered |
| `WEBHOOK_ALLOW_PRIVATE_HOSTS` | Optional. Host names / CIDRs that project webhooks may reach although they are internal (blocked by default) |
| `NOTIFICATION_TEAMS_EXTRA_HOSTS` | Optional. Extra host names accepted for Microsoft Teams notification targets |
| `NEXT_PUBLIC_APP_URL` | Public base URL of this instance |
| `NEXT_PUBLIC_CDN_URL` | Optional dedicated CDN host; default `{NEXT_PUBLIC_APP_URL}/cdn` |
| `LOCAL_AUTH` / `ALLOW_PUBLIC_SIGNUP` | Email/password login (on) / open registration (off) |
| `PASSWORD_LOGIN_DISABLED` | Optional. `true` turns password sign-in off. Unset changes nothing. An instance administrator can still sign in, and an empty database can still create the first administrator. Unset it to turn password sign-in back on |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Optional generic OIDC. Callback `{NEXT_PUBLIC_APP_URL}/api/auth/callback/oidc`. The client secret is never logged |
| `OIDC_DISPLAY_NAME`, `OIDC_SCOPES` | Optional button label, and scopes (default `openid email profile`) |
| `OIDC_DOMAIN_MAP` | Optional. `domain:org-slug:role`, comma-separated. Verified emails only. Never `owner` or `admin` |
| `GITHUB_*`, `GOOGLE_*`, `MICROSOFT_*` | Optional OAuth providers |
| `OPENAI_*`, `AI_TRANSLATE_MODEL` | Bring-your-own-key AI translation (also editable in admin UI) |
| `LIMIT_*` | Optional caps; unlimited when unset |
| `SKIP_MIGRATIONS` | `1` skips `prisma migrate deploy` on start |
| `LEXISYNC_IMAGE_TAG` | Image tag for `docker-compose.ghcr.yml` (pin a version in production) |

`NEXT_PUBLIC_*` values are read at **runtime** by the server; the image is not baked to a
specific domain.

## Single sign-on (optional)

Leave the `OIDC_*` variables unset and nothing changes. To use your own identity provider, set
`OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`, and register this callback on the
provider:

```text
{NEXT_PUBLIC_APP_URL}/api/auth/callback/oidc
```

LexiSync loads `{OIDC_ISSUER}/.well-known/openid-configuration` and uses the authorization code
flow with PKCE. The client secret stays in the environment and is never logged. An email the
provider has not confirmed is not linked to an existing account.

`OIDC_DOMAIN_MAP=acme.com:acme:translator` adds a verified `@acme.com` address to the
organization `acme` as a translator, when that person is not a member yet. Owner and admin are
not allowed in the map; with either role, single sign-on does not start.

`PASSWORD_LOGIN_DISABLED=true` turns the password form off. An instance administrator can still
sign in with a password (break-glass: "Instance administrator sign-in" on `/login`), and the
first account on an empty database can still be created. Unset the variable to turn password
sign-in back on for everyone. API keys are not affected.

## Domains & TLS

- Apex → container `:3000`.
- Optional `cdn.<domain>` → same container (host-based rewrite to `/cdn/...`).

```bash
# APP_DOMAIN + ACME_EMAIL in .env.docker, DNS for APP_DOMAIN and cdn.APP_DOMAIN → this host
docker compose -f docker-compose.ghcr.yml --env-file .env.docker --profile postgres --profile tls up -d
```

## Image

- Tags (published on release tags `v*` only): `X.Y.Z`, `X.Y`, `latest`, `sha-<commit>`.
  Pin `X.Y.Z` in production.
- `linux/amd64` and `linux/arm64`.
- Runs as non-root user `nextjs` (uid 1001) under `tini`; application files are read-only
  for that user. Writable: `/data` (volume — CDN files) and `.next` cache.
- `HEALTHCHECK` calls `GET /api/health` (200 when the database is reachable).
- OCI labels: source, license (MIT), version, revision.

Plain `docker run`:

```bash
docker run -d -p 3000:3000 \
  -e DATABASE_URL="postgresql://user:pass@your-db:5432/lexisync?sslmode=require" \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  -e NEXT_PUBLIC_APP_URL=http://localhost:3000 \
  -v lexisync_data:/data \
  ghcr.io/sanderpost/lexisync:latest
```

## Upgrading

The container runs `prisma migrate deploy` on start. **Back up your database first.**

```bash
docker compose -f docker-compose.ghcr.yml --env-file .env.docker pull
docker compose -f docker-compose.ghcr.yml --env-file .env.docker --profile postgres up -d
```

Databases created by pre-1.0 images (which used `prisma db push`) are baselined automatically
on first start, after which the remaining migrations (incl. dropping the old billing columns)
are applied.

## Vercel

Not supported — LexiSync is self-host only (Docker).
