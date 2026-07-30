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
