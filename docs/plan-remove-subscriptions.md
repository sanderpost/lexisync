# Plan — Remove all subscription / billing / plan code

Status: **Done in code** (PR #27, `4451ad7`, 2026-12-01) — only open item: applying the migrations to the hosted prod DB (owner decision; see `plan-docs-site.md` Phase 4) · Owner: PO → Dev · Replaces `remove-subscriptions-plan.md`

## Goal

LexiSync is free, self-hosted open source. No Stripe, no plans, no pricing, no
paywalls, no "upgrade" copy. Usage limits become **optional operator settings,
unlimited by default**.

## Already done — `45902e9` (2026-11-03)

Stripe libs (`lib/stripe.ts`, `lib/billing.ts`, `lib/subscription.ts`), routes
(`/api/stripe/*`, `/api/webhooks/stripe`), `/dashboard/billing`, `/pricing` page
removed; plans collapsed to `pro`; root → login.

## Remaining inventory (verified on `main` @ `2f1a3a8`)

| Area | Where | What's left |
|---|---|---|
| DB | `prisma/schema.prisma` `Organization` | `stripeCustomerId` (`stripe_id`), `subscriptionId`, `subscriptionStatus`, `subscriptionPriceId`, `plan @default("free")`, `billingGraceUntil`, `billingSuspendedAt`, relation `billingEvents` |
| DB | `prisma/schema.prisma` | `model BillingEvent` (`stripeEventId`, `stripeObjectId`) |
| Plans/limits | `lib/plans.ts` | `PlanId`, `PLANS.pro` with `priceMonthly: 4.99`, `stripePriceIdEnv`, marketing `features[]`, `getStripePriceId`, `planFromPriceId`, `normalizePlanId`; SaaS caps (10 projects, 50k keys, 30k source words, 200 MB, 3M CDN reads/mo, 250k/h, $100/mo AI) |
| Plans/limits callers | `lib/write-limits.ts` ("Upgrade to Pro…"), `app/api/{catalog,sync,translations,org}/route.ts`, `app/api/v1/projects/[projectId]/{keys,translations}/route.ts`, `app/api/cdn/.../route.ts` ("…or upgrade"), `lib/i18n-intelligence/{budget,jobs}.ts` | read `PLANS`/caps |
| Billing gating | `lib/i18n-intelligence/jobs.ts` (~L1010) | selects `plan`, `billingSuspendedAt`, `subscriptionStatus`, `billingGraceUntil` |
| Feature flag | `lib/features.ts` (`isPricingEnabled`, `isPricingEnabledPublic`, `usePricingEnabled`) | used by `app/home-page.tsx`, `components/marketing-shell.tsx`, `components/i18n-provider.tsx` (`pricingEnabled` in context), `app/sitemap.ts`, `app/docs/[slug]/page.tsx`, `lib/docs.ts`, `components/docs/sections.tsx`, `app/api/org/route.ts` |
| Deploy mode | `lib/deploy-mode.ts` (`defaultPlanId`, `forceProFeatures`) used by `lib/auth.ts`, `lib/local-auth.ts`, `app/api/auth/local/status/route.ts`, `app/api/auth/providers/route.ts` (`defaultPlan`, `forcePro` in JSON) | |
| Stale build artefacts | `lib/deploy-mode.js`, `lib/deploy-mode.d.ts` (still free/pro + `STRIPE_SECRET_KEY` logic), `lib/auth.js`, `lib/auth.d.ts` (Stripe fields), `lib/prisma.js/.d.ts`, `lib/utils.js/.d.ts` | committed compiled copies — check importers, delete |
| UI | `components/onboarding-wizard.tsx` | plan step, prices, 3× `fetch('/api/stripe/checkout')` (route is gone), "billing portal" copy |
| UI | `app/home-page.tsx`, `components/marketing-shell.tsx`, `app/robots.ts`, `app/sitemap.ts` | `/pricing` links/entries (moot once the docs site replaces the app — see `plan-docs-site.md`) |
| UI | `app/admin/page.tsx`, `app/api/admin/overview/route.ts`, `components/admin-panel.tsx` | `subscriptionStatus` column |
| Docs (in-app) | `lib/docs.ts` slugs `plans`, `billing` (`requiresPricing`), `components/docs/sections.tsx` (`BillingSection`, €0/€4.99 table, "plan, billing" copy), `app/docs/page.tsx` ("billing") | |
| Auth/org creation | `lib/auth.ts`/`lib/auth.js` (`plan: defaultPlanId()`, `subscriptionStatus: 'active'`), `lib/local-auth.ts` (forces `plan: 'pro'`) | |
| Seed | `scripts/seed-ux-review.mjs` | `plan: 'pro', subscriptionStatus: 'active'` |
| Deps | `package.json` | `stripe`, `@stripe/stripe-js` |
| CSP | `next.config.ts` | `api.stripe.com` (connect-src, form-action), `js.stripe.com`, `hooks.stripe.com` (frame-src) |
| Env | `.env.example` | `FEATURE_PRICING`, `NEXT_PUBLIC_FEATURE_PRICING`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO` |
| Env | `.env.docker.example`, `docker-compose.yml`, `docker-compose.ghcr.yml`, `docker/README.md` | `SELF_HOST_DEFAULT_PLAN`, `FORCE_PRO_FEATURES`, `FEATURE_PRICING`, `NEXT_PUBLIC_FEATURE_PRICING` |
| Repo docs | `README.md` ("Stripe-ready billing — Free / Pro €4.99", `/pricing`, Stripe setup), `CONTRIBUTING.md` ("plans"), `SECURITY.md` (Stripe), `CHANGELOG.md` ("Pro defaults") | |
| Tests | `lib/plans.test.ts`, `lib/features.test.ts`, `lib/deploy-mode.test.ts`, `components/dashboard-shell.test.tsx`, `components/a11y.test.tsx`, `vitest.config.ts` (`lib/plans.ts` in coverage include) | |

Not billing (keep): `lib/ai-pricing.ts` + `/api/admin/ai-pricing` (AI token cost
ledger for operator budgets), `AiUsageLedger`, `WebhookSubscription` (outbound webhooks).

## Target design

- Replace `lib/plans.ts` with `lib/limits.ts`: one `Limits` object read from env,
  every cap **unlimited (`-1`) by default**:
  `LIMIT_MAX_PROJECTS`, `LIMIT_MAX_KEYS`, `LIMIT_MAX_LANGUAGES`, `LIMIT_MAX_NAMESPACES`,
  `LIMIT_MAX_VALUE_BYTES` (keep a sane default, e.g. 16 KiB, as input validation),
  `LIMIT_MAX_STORAGE_BYTES`, `LIMIT_CDN_READS_PER_HOUR`, `LIMIT_CDN_READS_PER_MONTH`,
  `LIMIT_MAX_SOURCE_WORDS`, `AI_BUDGET_MONTHLY_CENTS` (unset = no cap; org override stays),
  `AI_CONCURRENCY` (default 2).
- Limit errors say "Limit reached (set by your LexiSync administrator: `LIMIT_…`)". No "upgrade".
- Keep the CDN abuse rate limit (`lib/rate-limit.ts`) but configurable.

## Phases

### Phase 0 — Safety
- [x] Branch + worktree; tests green before starting.
- [x] **Migration baseline first** (see Phase 4): the repo has only one migration (`20260726174420_add_source_language`, 0 `CREATE TABLE`) for 30 models; schema is applied with `prisma db push --accept-data-loss` in `docker/entrypoint.sh`.

### Phase 1 — Limits instead of plans
- [x] Add `lib/limits.ts` (+ tests, 100% coverage) per target design.
- [x] Switch all callers listed above to `limits`; remove `PLANS`, `PlanId`, `getStripePriceId`, `planFromPriceId`, `normalizePlanId`, price/features fields.
- [x] Rewrite limit/"upgrade" messages (write-limits, CDN route).
- [x] `lib/i18n-intelligence/{budget,jobs}.ts`: AI budget from org override → env → unlimited; drop billing/subscription gating.
- **Accept:** `git grep -nE 'PLANS|PlanId|priceMonthly|[Uu]pgrade to' -- app lib components` empty; default install has no caps besides value-size validation.

### Phase 2 — Flags, deploy mode, auth
- [x] Delete `lib/features.ts` + tests; remove `pricingEnabled` from i18n context and all callers.
- [x] `lib/deploy-mode.ts`: remove `defaultPlanId`, `forceProFeatures`; remove `defaultPlan`/`forcePro` from both auth status routes.
- [x] `lib/auth.ts`, `lib/local-auth.ts`, seed: stop writing `plan`/`subscriptionStatus`.
- [x] Delete stale `lib/*.js` / `lib/*.d.ts` copies after confirming no importer (`git grep`), or regenerate if a package needs them.
- **Accept:** `git grep -niE 'pricing|forcePro|defaultPlan|SELF_HOST_DEFAULT_PLAN' -- app lib components scripts` only hits `ai-pricing`.

### Phase 3 — UI, docs, config
- [x] Onboarding wizard: remove plan step + Stripe calls; steps renumbered; tests updated.
- [x] Admin panel/overview: drop `subscriptionStatus`.
- [x] In-app docs: remove `plans`, `billing` sections + `requiresPricing`; clean copy. (If the docs site plan lands first, delete in-app marketing/docs pages instead.)
- [x] Remove `/pricing` from home, marketing shell, robots, sitemap.
- [x] Remove `stripe`, `@stripe/stripe-js`; regenerate lockfile with the CI npm version (see OSS plan).
- [x] CSP: drop all `stripe.com` hosts.
- [x] Env examples, compose files, `docker/README.md`: remove pricing/plan/Stripe vars; add `LIMIT_*` (commented, unlimited).
- [x] README/CONTRIBUTING/SECURITY/CHANGELOG: remove billing mentions.
- **Accept:** `git grep -niE 'stripe|subscription(Id|Status|PriceId)|billing|FEATURE_PRICING|/pricing'` returns no hits outside `CHANGELOG` history entries and `prisma/migrations`.

### Phase 4 — Database (migration; snapshot first)
- [x] **Baseline migrations:** generate `0_init` from the current schema *before* billing removal (`prisma migrate diff --from-empty --to-schema-datamodel …`), mark as applied on existing DBs (`prisma migrate resolve --applied 0_init`), document for self-hosters.
- [x] Include the pending `ApiCredential.projectId` (FK → Project, cascade) + `ApiCredential.expiresAt` in the baseline (or a separate migration if a DB already has `0_init` without them).
- [x] Migration `remove_billing`: drop `Organization.{stripe_id, subscriptionId, subscriptionStatus, subscriptionPriceId, plan, billingGraceUntil, billingSuspendedAt}`, drop table `BillingEvent`.
- [x] `docker/entrypoint.sh`: replace `prisma db push --accept-data-loss || true` with `prisma migrate deploy` (fail loudly); keep `SKIP_DB_PUSH` → rename `SKIP_MIGRATIONS`.
- [x] Upgrade notes: "take a DB backup/snapshot before upgrading" (`docker/README.md` → Upgrading).
- Tested on fresh DBs and on a legacy `db push` DB built from the pre-removal schema (not on a copy of prod).
- **Accept:** fresh DB: `migrate deploy` creates the full schema; existing DB (copy of a real one): baseline-resolve + deploy succeeds with no data loss in non-billing tables; `prisma migrate status` clean.

### Phase 5 — Verify
- [ ] typecheck, format, tests + coverage thresholds, `next build`, Docker image build, `docker compose -f docker-compose.ghcr.yml up` smoke (login, create project, sync, publish, CDN read).
  - Done in CI on every PR: typecheck, format, tests + coverage, `next build`, multi-arch image build, and an image smoke test (fresh Postgres → all migrations applied, `/api/health` db ok, idempotent restart). Still manual: login → project → sync → publish → CDN read.
- **Accept:** all green; final grep from Phase 3 clean.

Execute sequentially, one PR per phase (Phase 4 may ship with Phase 1–3 as one release).
