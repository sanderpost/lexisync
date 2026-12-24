# LexiSync

[![CI](https://github.com/sanderpost/lexisync/actions/workflows/ci.yml/badge.svg)](https://github.com/sanderpost/lexisync/actions/workflows/ci.yml)
[![coverage](./badges/coverage.svg)](./vitest.config.ts)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**Open-source, self-hosted translation management for i18next apps.** Sync keys from your
repo, translate in a web editor (optionally with your own AI key), and publish versioned JSON
catalogs that your apps load from your own server.

Free and MIT licensed — no subscriptions, plans or paywalls. You run it; your data stays with you.

- **Docker image**: `ghcr.io/sanderpost/lexisync` · **npm**: [`lexisync`](https://www.npmjs.com/package/lexisync) (CLI + i18next backend) ·
  [`lexisync-react`](https://www.npmjs.com/package/lexisync-react) · [`lexisync-mcp`](https://www.npmjs.com/package/lexisync-mcp)
- **Docs**: [https://lexisync.app](https://lexisync.app) · [`docker/README.md`](./docker/README.md) (self-hosting) ·
  API discovery at `/api/v1` and OpenAPI at `/api/v1/openapi.json` on your instance

![The LexiSync translation editor: keys with their English source and German, French and Dutch translations, namespaces and status filters on the left, and the Context panel on the right](./docs/assets/screenshot-editor.png)

---

## Self-host in 2 minutes

Requirements: Docker with Compose v2.

```bash
git clone https://github.com/sanderpost/lexisync.git && cd lexisync
cp .env.docker.example .env.docker
# edit .env.docker: SESSION_SECRET (openssl rand -hex 32) and POSTGRES_PASSWORD (also in DATABASE_URL)

docker compose -f docker-compose.ghcr.yml --env-file .env.docker --profile postgres up -d
curl -s http://localhost:3000/api/health
```

Open <http://localhost:3000> and create the platform admin (first user). Then create a
project, add languages and an API key in the dashboard.

| Required env | |
|---|---|
| `DATABASE_URL` | Postgres 14+ (bundled with `--profile postgres`, or external) |
| `SESSION_SECRET` | ≥ 32 random characters |
| `NEXT_PUBLIC_APP_URL` | Public URL of your instance (default `http://localhost:3000`) |

Everything else (OAuth, AI translation, limits, TLS via Caddy, dedicated CDN host) is optional —
see [`.env.docker.example`](./.env.docker.example) and [`docker/README.md`](./docker/README.md).

## Use it from your app

```bash
npm install lexisync i18next
npx lexisync config api-url https://lexisync.example.com   # your instance — there is no default
npx lexisync config api-key <sk_…>
npx lexisync config project-id <projectId>
npx lexisync sync -f ./locales/en.json -l en
npx lexisync publish -v production
```

```js
import i18next from 'i18next';
import LexiSyncBackend from 'lexisync';

await i18next.use(LexiSyncBackend).init({
  backend: {
    apiUrl: 'https://lexisync.example.com', // required
    projectId: '<projectId>',
    version: 'production',
  },
  fallbackLng: 'en',
});
```

React: [`packages/lexisync-react`](./packages/lexisync-react) · CLI and backend:
[`packages/lexisync`](./packages/lexisync) · MCP server for AI agents:
[`packages/lexisync-mcp`](./packages/lexisync-mcp). CI: [`docs/ci.md`](./docs/ci.md). Source Releases / OTAP: [`docs/source-releases.md`](./docs/source-releases.md). Content Variants: [`docs/variants.md`](./docs/variants.md).

---

## What you get

- **Working copy → publish → CDN** with one command (`lexisync publish -v production`).
- **Reproducible history** — every write is a `TranslationRevision`, every publish is a
  `PublicationManifest` (revision IDs + value snapshots). Roll back a published version without
  touching the editor.
- **Versioned JSON over HTTP** — `GET /cdn/{projectId}/{version}/{lng}/{ns}` served by your
  instance (filesystem storage by default), plus long-cache immutable hash URLs.
- **SDKs** — npm CLI, i18next backend, React provider, MCP server.
- **AI translation (BYOK)** — any OpenAI-compatible endpoint, configured in Platform admin → AI settings.
- **Audit log + outbox** — privileged actions recorded; CDN writes idempotent.

---

## Develop

```bash
nvm use                # Node 24 (.nvmrc), npm 11
npm ci
cp .env.example .env.local   # DATABASE_URL, SESSION_SECRET, …
npx prisma migrate deploy
npm run dev            # http://localhost:3000
```

Example app: `cd examples/basic-app && npm run dev:web`.

### Monorepo layout

```
.
├── app/                     Next.js app (App Router): dashboard, editor, admin, REST + /api/v1
├── components/              React UI
├── lib/                     Server utilities: prisma, auth, revisions, publish, limits
├── prisma/                  Prisma schema + migrations
├── docker/                  Entrypoint, healthcheck, Caddyfile, self-host guide
├── packages/
│   ├── lexisync             npm CLI + i18next backend
│   ├── lexisync-react       React Provider + hooks
│   └── lexisync-mcp         MCP server (tools + transports)
└── examples/
    └── basic-app            Node + Vite demo of the sync → publish → CDN loop
```

### Scripts

| Command                                           | What it does                                      |
| ------------------------------------------------- | ------------------------------------------------- |
| `npm run dev`                                     | Next.js dev server                                |
| `npm run build`                                   | Build packages, generate Prisma client, build app |
| `npm run start`                                   | Production server                                 |
| `npm run format` / `format:check`                 | Prettier                                          |
| `npm run db:migrate` / `db:migrate:dev` / `db:studio` | Apply / create Prisma migrations / GUI        |
| `npm test` / `npm run test:coverage`              | Vitest (+ coverage)                               |
| `npm run test:react`                              | Vitest in `packages/lexisync-react` (coverage)    |
| `npm run build:packages`                          | Build `lexisync-react` and `lexisync-mcp`         |

### Architecture

```text
              ┌──────────────────────────────────────────────┐
              │                  Web app                     │
              │  Next.js · App Router · TypeScript strict    │
              └─────────────┬─────────────┬──────────────────┘
                            │             │
                write path  │             │  read path
                            ▼             ▼
              ┌────────────────────┐   ┌─────────────────────┐
              │  Postgres          │   │  CDN storage        │
              │  revisions,        │   │  (fs volume or      │
              │  manifests,        │   │   blob storage)     │
              │  outbox events     │   │  versioned JSON     │
              └────────┬───────────┘   └────────▲────────────┘
                       │                        │
                       └─ outbox drains ────────┘
                          (publish, AI validate)
```

Every meaningful write goes through `lib/revisions.ts → writeTranslationValue`, which
appends a `TranslationRevision` with origin + actor, marks other languages `stale` on source
change, and dedupes `QualityIssue` rows. Publish builds a `PublicationManifest` inside the same
transaction, enqueues `OutboxEvent('publish.artifacts')`, and the outbox drain writes the
catalog slices and upserts `PublishedCatalog`. Retries are idempotent (content-hash URLs, same
outbox key).

---

## Testing

Unit tests run with [Vitest](https://vitest.dev) and target **100% coverage** on the
pure/package surface (see `vitest.config.ts` `coverage.include`):

```bash
npm test                 # vitest run
npm run test:coverage    # + lcov/html + json-summary
node scripts/coverage-badge.mjs   # regenerate badges/coverage.svg
```

| Area                 | Path                                                     |
| -------------------- | -------------------------------------------------------- |
| Platform helpers     | `lib/{utils,limits,cdn-*,rate-limit}.ts`                  |
| npm `lexisync`       | `packages/lexisync/lib/{backend,client,config-store}.js` |
| npm `lexisync-react` | `packages/lexisync-react/src/{createI18n,index}.ts`      |

Next.js route handlers / React shells are intentionally out of unit-coverage
scope (they need DB/OAuth). CI fails if coverage drops below the thresholds in
`vitest.config.ts`.

The coverage badge in this README is generated by `scripts/coverage-badge.mjs`
(CI uploads `badges/` as an artifact; it is not committed automatically).

## Security & limits

- Security policy and private vulnerability reporting: [`SECURITY.md`](./SECURITY.md).
- Optional limits and abuse caps (`LIMIT_*`) live in
  [`lib/limits.ts`](./lib/limits.ts) and [`lib/write-limits.ts`](./lib/write-limits.ts).
- Security headers: an enforcing Content-Security-Policy with a per-request nonce, HSTS (https
  only), nosniff, Referrer-Policy and frame-ancestors 'none'. See
  [`docs/security-headers.md`](./docs/security-headers.md).

---

## Contributing

Issues and pull requests are welcome — see [`CONTRIBUTING.md`](./CONTRIBUTING.md) and the
[changelog](./CHANGELOG.md). Questions: GitHub Discussions. Security issues: follow
[`SECURITY.md`](./SECURITY.md) (private reporting, not public issues). Code of conduct:
[`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE) © Sander Post.
