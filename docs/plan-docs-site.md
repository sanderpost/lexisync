# Plan — Replace the hosted app on lexisync.app with a docs site

Status: **Not started** · Owner: PO → Dev · Depends on: nothing (can run in parallel with the other plans)

## Goal

`lexisync.app` stops serving the hosted LexiSync app and serves a static
documentation site instead. LexiSync itself is **self-host only**: Docker image
`ghcr.io/sanderpost/lexisync` + npm packages `lexisync`, `lexisync-react`,
`lexisync-mcp`. No accounts, no data, no billing on lexisync.app.

## Current state (2026-11-29)

- Vercel project `lexisync` (`prj_ewPn6egcRyVMGA9ilptBpfgXIpmW`, team `sander-posts-projects`),
  Git-linked to `sanderpost/lexisync`, production branch `main`, region `fra1`.
- Domains on that project: `lexisync.app` (live, old code from ~38 days ago),
  `www.lexisync.app` (308 → apex), `cdn.lexisync.app` (serves published translation
  bundles from Vercel Blob).
- `vercel.json` on `main` has `git.deploymentEnabled.main = false` → pushes to `main`
  do **not** deploy. Production DB (Neon) lacks `ApiCredential.projectId/expiresAt`.
- Existing docs content: `lib/docs.ts` (18 sections) + `components/docs/sections.tsx`
  (~1,230 lines of JSX), rendered at `/docs/[slug]`. Sections `plans` and `billing` are
  obsolete.
- Published npm packages default to the hosted service:
  `packages/lexisync/lib/client.js` (`https://lexisync.app`, `https://cdn.lexisync.app`),
  `packages/lexisync-react/src/createI18n.ts` (`https://lexisync.app`).
  **Anyone using defaults depends on the hosted app + CDN.** See Phase 4.

## Stack recommendation

**Astro Starlight in a new top-level `site/` directory** (not `docs/`, which holds plans).

- Static output only (no server, no DB, no secrets) → near-zero maintenance and
  zero attack surface; built-in search (Pagefind), sidebar, dark mode, i18n.
- Content is plain Markdown/MDX, so contributors edit docs without touching the app.
- Keep it **out of the npm workspaces** (own `package.json` + lockfile) so the app's
  dependency/Dependabot churn and the CI lockfile issue don't couple to the site.
- Alternatives considered: Fumadocs/Nextra (Next.js, same stack as app but more moving
  parts and framework upgrades); reusing `/docs/[slug]` from the app (would keep
  deploying the whole Next app + Prisma for static pages — rejected).

## Content outline (`site/src/content/docs/`)

Keep the existing slugs where possible so old `/docs/<slug>` links (incl. npm
`homepage` URLs `lexisync.app/docs`, `lexisync.app/docs/react`) keep working.

1. `index` — What LexiSync is (open-source translation management + CDN publish), screenshots, "self-host in 5 minutes".
2. `get-started` — Self-host quickstart: `docker compose` with `docker-compose.ghcr.yml`, external Postgres, first admin user, first project.
3. `self-hosting/configuration` — env reference (generated from `.env.docker.example`): DB, `SESSION_SECRET`, `ENCRYPTION_KEY`, auth (`LOCAL_AUTH`, `ALLOW_PUBLIC_SIGNUP`, OAuth), URLs, CDN storage (`fs` vs Blob/S3), AI provider keys, optional limits (see remove-subscriptions plan).
4. `self-hosting/reverse-proxy` — Caddy (`docker/Caddyfile`), TLS, CDN path/domain.
5. `self-hosting/upgrade` — pull new tag, migrations, backup/restore of Postgres + CDN volume.
6. `concepts`, `workflow`, `translation-flow`, `revisions` — migrate from `sections.tsx`.
7. `cli` (`npx lexisync …`: init, sync, pull, publish, versions, check, status, diff, review, auth), `npm`, `i18next`, `react`.
8. `mcp` — from `docs/mcp.md`, updated tool list (11 tools in `packages/lexisync-mcp/src/server.ts`).
9. `cdn` / publish, `api`, `keys`, `ai`, `auto-translate`, `errors`.
10. `contributing` (from `CONTRIBUTING.md`), `security`, `changelog` (link).
- Drop: `plans`, `billing`, `dashboard` billing references.

## Phases

### Phase 1 — Build the site (branch, no infra changes)
- [ ] Scaffold Starlight in `site/` (own lockfile; Node 22/24).
- [ ] Port content from `components/docs/sections.tsx` + `lib/docs.ts` to MDX (drop plans/billing; replace "sign up at lexisync.app" with self-host instructions).
- [ ] Add self-hosting pages (2–5 above) based on `docker/README.md`, `docker-compose*.yml`, `.env.docker.example`.
- [ ] `site/vercel.json`: redirects (below), security headers; no crons.
- [ ] CI job: `npm ci && npm run build` in `site/` + link checker on PRs touching `site/**`.
- **Accept:** `npm run build` in `site/` produces static output; all existing doc slugs resolve; no mention of pricing/plans/sign-up.

### Phase 2 — Stand up a separate Vercel project (reversible)
- [ ] Create new Vercel project `lexisync-docs`, Root Directory `site`, framework Astro, Git-linked to the same repo, production branch `main`, "Ignored Build Step" = only build when `site/` changed.
- [ ] Verify on its `*.vercel.app` preview/production URL.
- **Accept:** docs site live on the `*.vercel.app` URL; old project and `lexisync.app` untouched.

### Phase 3 — Cut over the domain
- [ ] Publish a "LexiSync is now self-host only" notice on the old app (banner/email — see Phase 4) **before** cutover.
- [ ] Move `lexisync.app` + `www.lexisync.app` from project `lexisync` to `lexisync-docs`. Keep `cdn.lexisync.app` on the old project during the wind-down.
- [ ] Redirects in `site/vercel.json`:
  - `/login`, `/onboarding/*`, `/projects/*`, `/settings*`, `/admin*`, `/dashboard*` → `/hosted-service-ended` (explains self-hosting + export).
  - `/pricing` → `/`.
  - `/docs/:slug` → `/:slug` (or keep `/docs` base path — pick one; keeping `/docs` base avoids redirects).
  - `/cdn/:path*` → rewrite to the old project's URL until CDN wind-down ends (old `lexisync` client uses `https://lexisync.app/cdn/...` as fallback).
  - `/api/*` → static 410 page (or rewrite to old project during wind-down).
- **Accept:** `lexisync.app` serves docs; old app routes land on the notice page; `cdn.lexisync.app` and `/cdn/*` still serve bundles.

### Phase 4 — Existing hosted users & data (USER DECISION, destructive at the end)
- [ ] Inventory orgs/projects/last activity from the admin panel (`/admin`) — read-only.
- [ ] Notify users (email + in-app banner): date hosted service ends; how to export (`npx lexisync pull`, `/api/v1` exports) and self-host; CDN keep-alive date.
- [ ] Notice period (recommend **60 days**), then app read-only, then off.
- [ ] CDN wind-down: keep `cdn.lexisync.app` serving existing published bundles for a further period (recommend **until 6 months after notice**), then remove.
- [ ] Decommission (each step only with explicit user go, after a final backup):
  - [ ] Final Neon snapshot/branch + `pg_dump` stored offline (retain 90 days) → delete prod Neon DB/project.
  - [ ] Export Vercel Blob contents (archive) → delete Blob store.
  - [ ] Remove env vars/secrets from project `lexisync` (DB URLs, `SESSION_SECRET`, OAuth, Stripe, OpenAI/AI Gateway, `BLOB_READ_WRITE_TOKEN`), revoke the underlying keys at each provider.
  - [ ] Remove cron `/api/cron/outbox`, then delete/archive Vercel project `lexisync`.
- **Accept:** no user data or live secrets remain in Vercel/Neon/Blob; backups documented.

### Phase 5 — Vercel deploys after cutover
- The app no longer deploys to Vercel at all. Remove `git.deploymentEnabled` + `crons` + `buildCommand` from root `vercel.json` (or delete it) only **after** the old project is deleted/disconnected from Git — until then keep `main: false` so a push can never redeploy the hosted app.
- The docs project deploys from `main` normally (only when `site/` changes).
- Do **not** apply the pending `ApiCredential` migration to the old prod DB unless the hosted app must run again during the notice period (then: snapshot → migrate → redeploy).

## Risks
- Apps in the wild using package defaults (`lexisync.app`, `cdn.lexisync.app`) break at CDN shutdown → long CDN wind-down + package major release (see `plan-oss-release.md`).
- Moving the domain loses `/api/*` for any CLI/MCP user still pointing at the hosted app → notice + 410 page.
