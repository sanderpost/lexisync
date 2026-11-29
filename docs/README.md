# docs/ index

Plans that were fully executed or superseded have been removed from this
directory; they remain in git history (see "Removed" below for the commits).

Direction (2026-11-29): LexiSync is a free, open-source, self-hostable project
(GitHub + public container image on GHCR). No subscriptions, billing, plans or
paywalls.

## Open plans

| Doc | Type | Status | Notes |
|---|---|---|---|
| [remove-subscriptions-plan.md](./remove-subscriptions-plan.md) | Plan | **Partially done** | `45902e9` removed Stripe libs/routes, billing + pricing pages, collapsed plans to `pro`. Still left: Stripe fields + `BillingEvent` in `prisma/schema.prisma`; `stripe` / `@stripe/stripe-js` deps; Stripe hosts in CSP (`next.config.ts`); `FEATURE_PRICING` / `isPricingEnabled` gating (`lib/features.ts`, docs, sitemap, robots, marketing links to `/pricing`); onboarding wizard still calls `/api/stripe/checkout` and shows prices; Billing docs section (`lib/docs.ts`, `components/docs/sections.tsx`); `lib/plans.ts` price/Stripe fields and SaaS quotas (`lib/write-limits.ts`); `SELF_HOST_DEFAULT_PLAN` / `FORCE_PRO_FEATURES` env + stale `lib/deploy-mode.js` / `.d.ts`; `subscriptionStatus` in admin/auth; README "Stripe-ready billing". |
| [ux-design-audit.md](./ux-design-audit.md) | Plan | **Partially done** | Toolbar (v3/v4) and single editor density shipped. Not done: `components/ui/` primitives, `PageHeader`, `bg-white` → surface token (76 occurrences), `motion-safe:` gating. |

## Reference / process

| Doc | Type | Notes |
|---|---|---|
| [mcp.md](./mcp.md) | Reference | MCP server docs. Tool list is outdated (server now exposes 11 tools, see `packages/lexisync-mcp/src/server.ts`). |
| [security-risk-acceptance.md](./security-risk-acceptance.md) | Record | braces #43 risk acceptance. |
| [ux-review-rubric.md](./ux-review-rubric.md) | Process | Per-release UX review standard. References hosted infra (Vercel preview, Neon branches, SSO) that needs updating for self-hosting. |
| [ux-walkthrough-translation-management.md](./ux-walkthrough-translation-management.md) | Process | QA walkthrough checklist for the rubric. Same hosted-infra caveat. |

Open item carried over from the 2026-11-07 UX review: **m4** — dev-facing
refactor of the `catalog-editor` monolith (optional, no spec).

## Removed (executed or superseded)

| Doc | Evidence |
|---|---|
| apikeys-cli-auth-plan.md, ux-spec-api-keys.md | `40bf860` per-project keys w/ expiry + OAuth CLI auth (`app/api/cli/*`, `app/api/projects/[projectId]/keys`) |
| route-cleanup-plan.md | `33c8c6e` /dashboard prefix dropped, `/settings` danger zone; `3f85ce3` |
| ux-refactor-plan.md, ux-spec-slice1-2.md | Slices 1–5: `ea5092d`, `bc35be8`, `ec74dd4`, `28c29c3` |
| ux-baseline/ux-review-2026-11-07/* (7 findings files) | Review cycle closed in round 7 (all findings fixed except m4) |
| ux-component-inventory.md | Draft scan used as review input (`8609237`) |
| ux-dashboard-shell-a11y, ux-editor-shell-a11y, ux-settings-a11y, ux-readiness-badge, ux-token-migration, ux-publish-cta-hierarchy, ux-empty-states, ux-loading-skeleton, ux-onboarding-copy | All verified fixed in the round 7 sign-off |
| ux-review-translations-tab (v1–v4), ux-review-translations-table | `0479a06`, `f9cea16`, `8609237`, `2b05608`, `159c154` (v4 test ids all present) |
| ux-review-vertical-section-indicator | Superseded: removed from key column in `5297f8b` |
| ux-review-add-key-editor, -api-keys-empty, -create-project, -language-multiselect-shared, -project-danger-zone, -shell-slide | `8aedd28`, `371983e`, `73f9e33`, `efb4f1c`, `ad0dd0f`, `c4cce39` |
