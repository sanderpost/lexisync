# LexiSync — single container self-host

One **app** image. Postgres is **external** (you bring the URL).

```bash
cp .env.docker.example .env.docker
# set DATABASE_URL + SESSION_SECRET

docker compose --env-file .env.docker up -d --build
curl -s http://localhost:3000/api/health
```

Open the app → **Create platform admin** (first user).  
Later: **Platform admin → Accounts → Create local account**.

All orgs get **Pro** features when `SELF_HOST_DEFAULT_PLAN=pro` / `FORCE_PRO_FEATURES=true` (compose defaults).

## Env

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | External Postgres connection string |
| `SESSION_SECRET` | Cookie encryption (≥32 chars) |
| `LOCAL_AUTH` | Email/password login (default on when self-host) |
| `ALLOW_PUBLIC_SIGNUP` | Open registration (default off) |
| `SELF_HOST_DEFAULT_PLAN` | `pro` (default) or `free` |
| `FORCE_PRO_FEATURES` | Bypass billing gates → Pro limits |
| `OPENAI_*` | BYOK; also editable in admin UI |
| `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_CDN_URL` | Apex + cdn subdomain |

## Domains

- Apex → container `:3000`
- `cdn.*` → same container (middleware host rewrite)

```bash
docker compose --env-file .env.docker --profile tls up -d
```

## Vercel

Unchanged. Leave `SELF_HOSTED` unset; use Blob + OAuth + optional Stripe.

## Use the prebuilt image from GitHub Container Registry

Every push to `main` (and tags) publishes an image to GHCR:

```bash
docker login ghcr.io -u <your-github-username>
# PAT: scope "read:packages" — included in gh CLI login if you have it

docker pull ghcr.io/sanderpost/lexisync:latest

# External Postgres via env
docker run --rm -p 3000:3000 \
  -e DATABASE_URL="postgresql://user:pass@your-db:5432/lexisync?sslmode=require" \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  -e SELF_HOSTED=true -e LOCAL_AUTH=true \
  -e SELF_HOST_DEFAULT_PLAN=pro -e FORCE_PRO_FEATURES=true \
  -e NEXT_PUBLIC_APP_URL=http://localhost:3000 \
  -v lexisync_data:/data \
  ghcr.io/sanderpost/lexisync:latest
```

Tags: `latest` · `main` · `sha-<long>` · `vX.Y.Z` (on tag push).

Visibility: package inherits repo visibility (private). Share with collaborators by granting them `read:packages`.

Or use the Compose file as-is — set `app: image: ghcr.io/sanderpost/lexisync:latest` to skip the build step.
