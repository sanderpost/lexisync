# Contributing to LexiSync

Thanks for taking the time to contribute. This document covers local development,
the pull-request process, and a few house rules so reviews go fast.

## Code of conduct

Everyone who interacts with the project is expected to follow
[`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md). Be specific, kind, and assume
good faith.

## Project layout

This is an npm workspaces monorepo:

```
app/         Next.js SaaS
components/  React UI primitives
lib/         Server utilities (Prisma, auth, revisions, publish, limits)
prisma/      Prisma schema
packages/    Published npm packages
examples/    Demos that double as integration smoke tests
```

## Development setup

```bash
npm install
cp .env.example .env.local        # then fill in real values
npx prisma migrate deploy   # schema changes: npx prisma migrate dev --name <change>
npm run dev                       # http://localhost:3000
```

You will need:

- Node.js 20+ and npm 10+
- A Postgres database (Neon dev branch works)
- OAuth credentials for at least one provider (GitHub is the easiest)
- Optional: an OpenAI-compatible API key for AI translate

## Pull-request checklist

- [ ] `npm run lint` is clean
- [ ] `npm run format:check` is clean (run `npm run format` first)
- [ ] `npm run build` succeeds locally
- [ ] Tests added or updated where behaviour changed
- [ ] Commit message follows Conventional Commits (`feat:`, `fix:`, `chore:`, …)
- [ ] PR description links any relevant issue

## House rules

- **Server code lives in `lib/`**, route handlers in `app/api/`. Do not embed
  Prisma calls in components — go through a `lib/` helper so scopes, limits, and
  audit-logging stay consistent.
- **All writes go through `lib/revisions.ts`** (or `lib/cdn-storage.ts` for the
  outbox). Avoid direct `prisma.translation.create/update` in route handlers.
- **Privileged actions** (`/api/org/keys`, `/api/admin/*`, account delete)
  call `lib/audit-log.ts`. Don’t skip it.
- **No secrets in commits.** Use `.env.local` locally and your deployment environment in production.
- **TypeScript strict** — no `any` without a comment, no `// @ts-ignore`.

## Adding API keys / scopes

1. Add the scope literal in `lib/auth.ts` (`ALL_SCOPES`).
2. Update `parseScopes` if the format is non-trivial.
3. Add an i18n string for any user-facing copy in `locales/en` and `locales/nl`.

## Adding a docs page

Product docs live in the Starlight site at [`site/src/content/docs/`](./site/src/content/docs/).
Add an MDX file there and register it in the `sidebar` in [`site/astro.config.mjs`](./site/astro.config.mjs).
See [`site/README.md`](./site/README.md). The app permanently redirects `/docs` and `/docs/*`
to the matching page on https://lexisync.app (or the docs home when there is no match).

## Releasing

**Release (app, Docker image, and npm packages)** — bump `version` in the root
`package.json` and in `packages/{lexisync,lexisync-react,lexisync-mcp}/package.json`
to the same `X.Y.Z`, move the `[Unreleased]` entries in `CHANGELOG.md` under the new
version, merge, then tag `vX.Y.Z` on `main`.
[`.github/workflows/release.yml`](./.github/workflows/release.yml) builds and pushes
`ghcr.io/sanderpost/lexisync:X.Y.Z`, `X.Y` and `latest`, and publishes all three npm
packages (with npm provenance once the repo is public). The tag version must match
each package's `package.json`. A manual dry run is available via
*Actions → Release → Run workflow*.
