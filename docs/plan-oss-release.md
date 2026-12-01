# Plan — Open-source release (GitHub public + GHCR image + npm)

Status: **In progress** — Phases 1–4 done in the repo (PRs #25, #28, #29); remaining items need the owner (secret rotation, settings that require a public repo, Phase 5) · Owner: PO → Dev · Depends on: `plan-remove-subscriptions.md` (Phases 1–4) for v1.0.0

## Decisions (2026-11-30)

- **Docker image is pushed to GHCR only on `v*` tags** (`latest` only from releases) — approved as a plan item; workflow not changed yet (Phase 4).
- npm majors without hosted defaults gate the `cdn.lexisync.app` shutdown (`plan-docs-site.md` Phase 4).

## Goal

`github.com/sanderpost/lexisync` public under MIT, green CI, a documented
self-host path, and a first **v1.0.0** release: Docker image
`ghcr.io/sanderpost/lexisync:1.0.0` + npm packages `lexisync`, `lexisync-react`,
`lexisync-mcp`.

## Current state (2026-11-29, `main` @ `2f1a3a8`)

- Repo is **private**; no git tags; `LICENSE` (MIT), `CODE_OF_CONDUCT`, `CONTRIBUTING`, `SECURITY`, `SUPPORT`, `CODEOWNERS`, `Dockerfile`, `docker-compose{,.ghcr}.yml` exist.
- **CI red**: `npm ci` fails on Node 20 / npm 10 — lockfile written by npm 11 is missing `magicast@0.3.5`. Behind it: Prettier fails on 51 files; coverage 98.1% lines / 95.9% functions vs 100% thresholds (branches 98.1% vs 99%).
- `docker-publish.yml` builds + pushes on every push to `main` (tags `main`, `sha-…`, `latest`) and on `v*` tags.
- `publish-lexisync.yml` publishes only `lexisync` (tag `lexisync-v*`). npm: `lexisync@0.2.1`, `lexisync-react@0.1.2` (repo says 1.0.0), `lexisync-mcp` unpublished.
- npm packages default to the hosted service (`https://lexisync.app`, `https://cdn.lexisync.app`) — breaks once the hosted app is gone (`plan-docs-site.md`).
- GitHub reports 9 Dependabot alerts (3 high, 6 moderate); local `npm audit`: 4 (3 high). `docs/security-risk-acceptance.md` covers braces #43.
- A test seed default password was hard-coded in `scripts/seed-ux-review.mjs` and docs, and is in git history (staging test accounts `*@lexisync.test`). Removed from the tree in PR #25.
- `README.md` describes the hosted SaaS ("Live", "Stripe-ready billing", Stripe setup).

## Phases

### Phase 1 — CI green
- [x] Pick one Node/npm for dev + CI: **Node 24 LTS** (Vercel project already uses 24.x). Add `.nvmrc` (`24`), `engines.node: ">=22"`, `packageManager: "npm@11.x"`; CI `setup-node` `node-version-file: .nvmrc`.
- [x] Regenerate `package-lock.json` with that npm (`rm -rf node_modules && npm install`), commit; verify `npm ci` on a clean runner.
- [x] `npx prettier --write` on the CI globs (one formatting-only commit; add to `.git-blame-ignore-revs`).
- [x] Coverage: add tests for the uncovered `lib/` units, or lower thresholds to measured values with a TODO (recommend: tests for new code stay at 100%, set global to current floor, ratchet up).
- [x] Bump GitHub Actions to Node-24-native versions (checkout/setup-node v5).
- **Accept:** CI green on `main` and on PRs; `npm ci` works on Node 24 from clean.

### Phase 2 — Security & hygiene
- [x] Run `gitleaks detect --log-opts="--all"` (full history) + GitHub secret scanning once public; triage every hit. Done 2026-12-01 (also on a mirror clone incl. PR refs): `main` history is clean; findings reported to the owner — **rotation + purge of old PR refs pending (owner)**. `gitleaks` now runs in CI. If a real secret is found: **rotate it**, then decide on history rewrite (`git filter-repo`) before going public.
- [x] Test password: remove the default from `scripts/seed-ux-review.mjs` (require `SEED_ADMIN_PASSWORD`), scrub from docs (PR #25). Open (owner): delete/rotate the `*@lexisync.test` accounts on any live DB. History rewrite not needed if the accounts are gone.
- [x] Confirm `.env*` (except examples), `docs/ux-baseline/*/credentials.md`, `coverage/`, `.vercel/` are git-ignored and absent from history.
- [x] Resolve Dependabot/npm audit highs (2026-12-01: `effect` via override — Prisma 7 still pins a vulnerable `effect`; `i18next` ≥ 26.3.4) (merge open dependabot PRs or overrides); document accepted risks in `docs/security-risk-acceptance.md`.
- [ ] Enable: Dependabot security updates ✅, secret scanning + push protection, CodeQL, private vulnerability reporting (`SECURITY.md` points to it). Secret scanning, private reporting and branch protection are unavailable on a private free-plan repo → enable right after going public. `codeql.yml` is in place and skips while private; `.github/dependabot.yml` added.
- **Accept:** gitleaks clean (or all hits rotated and documented); 0 open high alerts or each documented.

### Phase 3 — Self-host first docs & packaging
- [x] Rewrite `README.md` (screenshot still TODO): what it is, screenshot, **self-host quickstart** (`docker compose -f docker-compose.ghcr.yml up`), required env, links to the docs site, packages, contributing. Remove "Live", billing, Stripe.
- [x] `.env.docker.example` = complete, commented env reference (source for the docs site config page).
- [x] Docker image (+ `tini`, read-only app files, node healthcheck, runtime `NEXT_PUBLIC_*`, CI smoke test): non-root user, `HEALTHCHECK` on `/api/health`, OCI labels (source, license, version), multi-arch already on; `prisma migrate deploy` in entrypoint (from remove-subscriptions Phase 4).
- [x] npm packages 1.0.0 prepared (not published): next **major** removes hosted defaults — `apiUrl` (and `cdnUrl`) required, clear error if missing; update `homepage`/`repository` fields; README per package; `npm deprecate` older versions (owner, after publish) with a pointer to self-hosting. Publishing these majors unblocks the `cdn.lexisync.app` shutdown.
- [x] Publish workflow for all three packages (`publish-packages.yml`; provenance auto-enabled once public) (`lexisync-v*`, `lexisync-react-v*`, `lexisync-mcp-v*` tags or a single release workflow), npm provenance (`--provenance`), `NPM_TOKEN` as granular token.
- **Accept:** a newcomer can go from README to a running instance + published catalog using only the image and docs.

### Phase 4 — Release process
- [x] Docker workflow: build on PRs (no push), **push only on `v*` tags** (`latest` only from tags) — **decided 2026-11-30**. Optionally keep an `edge` tag from `main`.
- [x] Versioning (documented in `CHANGELOG.md` + `CONTRIBUTING.md`): SemVer; app version = git tag `vX.Y.Z` = image tag; packages versioned independently.
- [x] `CHANGELOG.md`: move `[Unreleased]` into `[1.0.0]`, rewrite for self-host audience (drop "Pro defaults", pricing).
- [ ] GitHub: issue templates (bug, feature, question → Discussions) ✅, PR template ✅, labels ✅, Discussions on ✅, release notes template (`.github/release.yml`) ✅, branch protection on `main` (required CI, no force push) — needs public repo (or GitHub Pro); note the CI coverage-badge job pushes to `main` directly.
- **Accept:** tagging `v1.0.0` produces image `1.0.0`, `1.0`, `latest` on GHCR and a GitHub Release with notes.

### Phase 5 — Go public
- [ ] Pre-flight: Phases 1–4 done; remove-subscriptions Phases 1–4 merged; docs site live (or README sufficient).
- [ ] Make repo public; make GHCR package public (package settings → visibility) and link it to the repo.
- [ ] Tag `v1.0.0`; publish npm majors; announce.
- **Accept:** anonymous `docker pull ghcr.io/sanderpost/lexisync:1.0.0` and `npm i lexisync lexisync-react lexisync-mcp` work; repo page shows MIT, README, green CI badge.
