# Changelog

All notable changes to LexiSync are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/) and this project adheres
to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Self-host: single-container Docker + external `DATABASE_URL`, local email/password auth, admin user create, Pro defaults.
- Platform admin **AI pricing** (token $/MTok, model, batch limits) — drives ledger cost and request gating.

- **Phase 3 — Automated language intelligence**: provider abstraction, translation memory (exact/normalized), glossary, style guide, auto-translate policies, translate jobs with budgets/retry/quarantine, provenance on revisions, dashboard Intelligence tab, and jobs APIs. Defaults **off**.
- Per-section docs pages at `/docs/[slug]` with per-page metadata, sitemap
  entries, and OpenGraph cards.
- Key rotation for `sk_…` / `pub_…` from Settings (with audit log entry).
- `lexisync` and `lexisync-react` packages on npm.
- PublicationManifest model, rollback flow, and per-key revision history.
- Scoped credentials (`read` / `source:write` / `translation:write` /
  `publish`) on `/api/org/keys`.
- Vercel AI Gateway integration for AI translate.
- Geo firewall (EU + NA) on Vercel.

### Changed

- Marketing homepage redesigned with shared theme tokens.
- Catalog editor i18n expanded to ~140 EN/NL keys.
- Stripe wiring landed behind `FEATURE_PRICING` flag.

### Fixed

- **Product core:** v1 writes via `writeTranslationValue`; fine-grained scopes; secured internal cleanup; AI→jobs; outbox cron; write rate limits.
- 404 on private GitHub App logins for non-owners — recommend classic
  OAuth App for product login.
- AI translate 500 caused by `response_format` rejected by AI Gateway.
