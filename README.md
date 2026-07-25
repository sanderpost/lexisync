# LexiSync

Developer-first translation management (Locize-style): working copy → translate → **publish versioned CDN catalogs** with reproducible manifests, Stripe subscriptions, 5-step onboarding.

## Monorepo

| Path                      | What                                            |
| ------------------------- | ----------------------------------------------- |
| `/` (Next.js)             | SaaS app, dashboard, catalog editor, CDN API    |
| `packages/lexisync`       | npm CLI + i18next backend                       |
| `packages/lexisync-react` | React Provider/hooks (**100% vitest coverage**) |
| `examples/basic-app`      | Node + Vite React demo of the full workflow     |

## Locize-style workflow

1. Create org/project → copy **project id** + secret **apiKey**
2. Fill working copy (`latest`) via `lexisync sync` and/or `saveMissing` (creates **revisions**)
3. Translate in dashboard → cell history, stale badges, optional AI
4. `lexisync publish -v production` → **PublicationManifest** + outbox → CDN tag
5. App loads `version: "production"` (or pull into release)
6. Optional: **Restore to CDN** from an older manifest without editing the working copy

CDN: `GET /api/cdn/{projectId}/{version}/{lng}/{namespace}`  
Docs: https://lexisync.app/docs (see **Revisions & rollback**)

## Reproducibility (short)

- Every write → `TranslationRevision` (+ `SourceRevision` on reference language)
- Every publish → `PublicationManifest` entries (revision IDs + value snapshots)
- Side effects via `OutboxEvent` (`publish.artifacts`) — retry-safe
- Rollback = rematerialize CDN from a prior manifest
- Scoped API keys: `read` | `source:write` | `translation:write` | `publish`

## Develop

```bash
cp .env.example .env
npm install
npx prisma db push
npm run dev

npm run test:react          # lexisync-react @ 100% coverage
cd examples/basic-app && npm run dev:web
```

## Publish packages

```bash
npm run publish:lexisync    # npm login required
# lexisync-react: cd packages/lexisync-react && npm publish
```

## Deploy

Vercel + Neon Postgres + Stripe webhook + Vercel Blob. See `/docs` on the live app.
