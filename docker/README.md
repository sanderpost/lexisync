# LexiSync Docker (self-host)

Same codebase as Vercel. **One app container** + Postgres (+ optional Caddy for TLS / `cdn.*`).

## Quick start

```bash
cp .env.docker.example .env.docker
# edit secrets + domains + OPENAI_API_KEY

docker compose --env-file .env.docker up -d --build
curl -sS http://localhost:3000/api/health
```

### DNS / domains

| Host | Points to |
|------|-----------|
| `lexisync.example.com` | this server (app UI + API) |
| `cdn.lexisync.example.com` | same server (middleware rewrites to `/cdn/*`) |

```bash
docker compose --env-file .env.docker --profile tls up -d --build
```

### BYOK OpenAI

- Env: `OPENAI_API_KEY` + `OPENAI_BASE_URL=https://api.openai.com/v1`
- Or **Platform admin → AI pricing** (encrypted key + base URL + model + token $ rates)

### CDN storage

- Docker default: `CDN_STORAGE=fs` volume `/data/cdn`
- Vercel: `BLOB_READ_WRITE_TOKEN` (unchanged)

### Cron

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://lexisync.example.com/api/cron/outbox
```
