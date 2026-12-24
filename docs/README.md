# docs/ index

Direction (2026-11-29): LexiSync is a free, open-source, **self-host only** project —
GitHub + Docker image `ghcr.io/sanderpost/lexisync` + npm packages `lexisync`,
`lexisync-react`, `lexisync-mcp`. No subscriptions, billing, plans or paywalls.
`lexisync.app` becomes a documentation site instead of the hosted app.

Executed or superseded plans are removed from this directory and live in git history
(cleanup commit `a0bcf93`).

## Plans (suggested order)

| # | Doc | Status | Summary |
|---|---|---|---|
| 1 | [plan-remove-subscriptions.md](./plan-remove-subscriptions.md) | **Done in code** (prod DB migration pending owner) | Remove remaining Stripe/plan/pricing code; limits → optional env (unlimited default); migration baseline + billing columns drop + pending `ApiCredential` columns. |
| 2 | [plan-oss-release.md](./plan-oss-release.md) | Phases 1–4 done; Phase 5 + owner items open | CI fix (Node/npm lockfile, Prettier, coverage), secrets scan, README for self-hosting, packages without hosted defaults, release process (Docker push on `v*` tags only — decided), go public with v1.0.0. |
| 3 | [plan-docs-site.md](./plan-docs-site.md) | Not started | Static Starlight site in `site/` (decided), new Vercel project, move `lexisync.app` to it; CDN stays until new npm majors ship; decommission prod data after final backup (deletion needs user go). |
| – | [ux-design-audit.md](./ux-design-audit.md) | Partially done | UI consistency backlog: `components/ui` primitives, `PageHeader`, surface tokens, `motion-safe`. |

Plans 2 and 3 can start in parallel with 1; the v1.0.0 release (plan 2, Phase 5) needs plan 1 done.

## Reference / process

| Doc | Notes |
|---|---|
| [mcp.md](./mcp.md) | MCP server. Tool list outdated (11 tools in `packages/lexisync-mcp/src/server.ts`); moves to the docs site. |
| [source-releases.md](./source-releases.md) | Source Releases: OTAP / CI-CD workflow (register, push with `release`, preview, publish, hotfix pins). |
| [variants.md](./variants.md) | Content Variants: 2-level inheritance, AI grammatical draft rewrites, stale/missing signals, CDN `/variants/{slug}` & SDK `variant` fallback. |
| [ci.md](./ci.md) | GitHub Action and GitLab CI template that run `lexisync sync`, `pull` and `publish`. |
| [security-risk-acceptance.md](./security-risk-acceptance.md) | Accepted dependency risks (braces #43, `effect` override). |
| [ux-review-rubric.md](./ux-review-rubric.md) | Per-release UX review standard; references hosted infra (Vercel preview, Neon, SSO) — update for self-host. |
| [ux-walkthrough-translation-management.md](./ux-walkthrough-translation-management.md) | QA walkthrough; seed password comes from `SEED_ADMIN_PASSWORD`. |

Open item from the 2026-11-07 UX review: **m4** — the `catalog-editor` monolith (done: removed with the legacy editor).
