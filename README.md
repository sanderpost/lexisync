# LexiSync

[![coverage](./badges/coverage.svg)](./coverage/index.html)
[![CI](https://github.com/sanderpost/lexisync/actions/workflows/ci.yml/badge.svg)](https://github.com/sanderpost/lexisync/actions/workflows/ci.yml)

Developer-first translation management (Locize-style) — sync from your repo, edit in the
dashboard, publish versioned CDN catalogs with reproducible manifests.

> **Live**: <https://lexisync.app> · **Docs**: <https://lexisync.app/docs> · **Status**: <https://lexisync.app/api/health>
> **Packages**: [`lexisync`](https://www.npmjs.com/package/lexisync) ·
> [`lexisync-react`](https://www.npmjs.com/package/lexisync-react)

---

## What you get

- **Working copy → publish → CDN** with one push (`lexisync publish -v production`).
- **Reproducible history** — every write is a `TranslationRevision`, every publish is a
  `PublicationManifest` (revision IDs + value snapshots). Roll back a CDN tag without
  rewriting the editor.
- **Versioned JSON over HTTPS** — `GET /cdn/{projectId}/{version}/{lng}/{ns}` from
  edge-cached Blob storage. Long-cache immutable hash URLs for build-time pinning.
- **Type-safe SDKs** — npm CLI + i18next backend + React Provider.
- **Stripe-ready billing** — Free / Pro €4.99 plans, customer portal, grace window.
- **Audit log + outbox** — every privileged action recorded; CDN writes idempotent.

---

## Monorepo layout

```
.
├── app/                     Next.js 15 SaaS (App Router)
│   ├── (marketing)          /, /docs, /pricing
│   ├── (auth)               /login
│   ├── dashboard/           /dashboard, /projects/[id], /settings, /billing, /admin
│   └── api/                 REST + v1 openapi.json
├── components/              React UI primitives + docs sections
├── lib/                     Server utilities: prisma, auth, revisions, publish, billing
├── prisma/                  Prisma schema + migrations
├── packages/
│   ├── lexisync             npm CLI + i18next backend
│   └── lexisync-react       React Provider + hooks (vitest, 100% coverage)
└── examples/
    └── basic-app            Node + Vite demo of the full sync → publish → CDN loop
```

---

## Docker (self-host)

See [`docker/README.md`](./docker/README.md) — single app container + Postgres, optional `cdn.*` via Caddy. Vercel deploy unchanged.

## Quick start (local)

```bash
# 1. Clone + install
git clone https://github.com/sanderpost/lexisync.git
cd lexisync
npm install

# 2. Configure
cp .env.example .env.local
# Fill DATABASE_URL, SESSION_SECRET, OAuth + Stripe + AI Gateway keys.

# 3. Database
npx prisma db push

# 4. Run
npm run dev          # http://localhost:3000

# 5. Try the example app
cd examples/basic-app && npm install && npm run dev:web
```

---

## Scripts

| Command                                           | What it does                                      |
| ------------------------------------------------- | ------------------------------------------------- |
| `npm run dev`                                     | Next.js dev server                                |
| `npm run build`                                   | Build packages, generate Prisma client, build app |
| `npm run start`                                   | Production server                                 |
| `npm run lint`                                    | `next lint`                                       |
| `npm run format` / `format:check` / `format:diff` | Prettier                                          |
| `npm run db:push` / `db:studio`                   | Prisma push / GUI                                 |
| `npm run test:react`                              | vitest in `packages/lexisync-react` (coverage)    |
| `npm run build:packages`                          | Build all packages                                |
| `npm run publish:lexisync`                        | Publish `lexisync` to npm                         |

---

## Architecture

```text
              ┌──────────────────────────────────────────────┐
              │                  Web app                     │
              │  Next.js 15 · App Router · TypeScript strict │
              └─────────────┬─────────────┬──────────────────┘
                            │             │
                write path  │             │  read path
                            ▼             ▼
              ┌────────────────────┐   ┌─────────────────────┐
              │  Postgres (Neon)   │   │  Vercel Blob CDN    │
              │  revisions,        │   │  versioned JSON     │
              │  manifests,        │   │  immutable hashes   │
              │  outbox events     │   │                     │
              └────────┬───────────┘   └────────▲────────────┘
                       │                        │
                       └─ outbox drains ────────┘
                          (publish, AI validate)
```

Every meaningful write goes through `lib/revisions.ts → writeTranslationValue`, which:
appends a `TranslationRevision` with origin + actor, marks other languages `stale`
on source change, and dedupes `QualityIssue` rows.

Publish builds a `PublicationManifest` (entries = revision IDs + value snapshots) inside
the same transaction, enqueues `OutboxEvent('publish.artifacts')`, and the outbox drain
uploads Blob slices + upserts `PublishedCatalog`. Retries are idempotent (content-hash
URLs, same outbox key).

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
| Platform helpers     | `lib/{utils,plans,features,docs,cdn-*,rate-limit}.ts`    |
| npm `lexisync`       | `packages/lexisync/lib/{backend,client,config-store}.js` |
| npm `lexisync-react` | `packages/lexisync-react/src/{createI18n,index}.ts`      |

Next.js route handlers / React shells are intentionally out of unit-coverage
scope (they need DB/OAuth/Stripe). CI fails if thresholds drop below 100%.

The coverage badge in this README is refreshed on every push to `main` by
`.github/workflows/ci.yml`.

## Security & limits

- Security policy: [`SECURITY.md`](./SECURITY.md).
- Geo firewall: **EU + NA only** on Vercel.
- Plan limits and abuse caps live in [`lib/plans.ts`](./lib/plans.ts) and
  [`lib/write-limits.ts`](./lib/write-limits.ts).
- CSP is in **report-only** mode today; flip to enforcing after triaging initial
  violations. Headers are defined in `next.config.ts`.

---

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md). For security issues, follow
[`SECURITY.md`](./SECURITY.md). Code of conduct: [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE) © Sander Post.
