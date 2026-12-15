# End-to-end tests (Playwright)

P1-03: browser tests against a **production build** and a Postgres database seeded with
`scripts/seed-ux-review.mjs`. CI (`.github/workflows/e2e.yml`) runs Chromium and WebKit
as two shards each, merges the blob reports, and uploads the HTML report as the
`playwright-report` artifact. A shard that fails also uploads its traces and screenshots.
The editor perf budget is a separate job with one worker. The shard jobs and the perf job run at the same time.

## Layout

- `playwright.config.ts`: projects `chromium` and `webkit`, `trace: 'retain-on-failure'`,
  `screenshot: 'only-on-failure'`.
- `start-standalone.mjs`: starts `.next/standalone/server.js` behind a local HTTPS proxy with a
  throwaway self-signed certificate. HTTPS is needed because the production session cookie is
  `Secure`, and WebKit does not store Secure cookies sent over plain http.
- `fixtures.ts`: the seeded accounts.
- `tests/`: the specs. P1-03 adds a smoke suite (health, login page, sign in, wrong password,
  anonymous redirect); the scenario suites follow in P1-04 and P1-05.

## Run locally

```bash
# 1. A Postgres database (example: a throwaway container on port 55433)
docker run -d --name lexisync-e2e-pg -p 127.0.0.1:55433:5432 \
  -e POSTGRES_USER=lexisync -e POSTGRES_PASSWORD=lexisync -e POSTGRES_DB=lexisync postgres:16

export DATABASE_URL=postgresql://lexisync:lexisync@127.0.0.1:55433/lexisync
export SESSION_SECRET=$(openssl rand -hex 32)
export SEED_ADMIN_PASSWORD=<a password of at least 12 characters>

# 2. Schema, seed, production build
npx prisma migrate deploy
node scripts/seed-ux-review.mjs
npm run build

# 3. Browsers (once) and tests
npx playwright install chromium webkit
npm run test:e2e
```

Set `E2E_BASE_URL` to test an already running instance instead of starting the build.

## Password reset (P1-06)

`tests/password-reset.spec.ts` covers the reset-by-email flow without real SMTP. Start a test
mailbox, for example Mailpit:

```bash
docker run -d --name lexisync-e2e-mail -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 \
  axllent/mailpit:v1.35.1
export SMTP_URL=smtp://127.0.0.1:1025 SMTP_FROM='LexiSync e2e <noreply@lexisync.test>'
export MAILPIT_URL=http://127.0.0.1:8025
# The scenario creates its own user through the admin API.
export PLATFORM_ADMIN_EMAILS=ux-review-owner@lexisync.test
```

The test creates a dedicated user, requests a reset link on `/forgot-password`, reads the link
from the Mailpit API, and checks that the new password works, the old password and sessions
from before the reset do not, and the link works only once. CI starts Mailpit as a service
(`.github/workflows/e2e.yml`).


## Organization API keys

`tests/org-api-keys.spec.ts` signs in as the seeded owner, opens Settings → API keys, and checks
that a key with no creator shows the rotate hint. It creates a scoped key (the secret is shown
once and is gone after reload), rotates it, and revokes the replacement. axe runs on Chromium,
including the create, secret and confirm dialogs. The organization-wide secret is not rotated, so
other scenarios keep using the seeded key.

## Accessibility and performance (P1-05)

- tests/a11y.spec.ts: axe-core (WCAG 2.x A/AA, including colour contrast) on the dashboard, the
  editor, project settings, account settings and the platform admin; fails on any serious or
  critical violation. Chromium only. /admin needs PLATFORM_ADMIN_EMAILS set to the seeded owner.
- tests/a11y-dialogs.spec.ts: the same axe check on the screenshot view, glossary quick add,
  propagate offer, save conflict and bulk bar. `dialog-fixtures.ts` creates a project for the
  check (and deletes it), then opens the dialog (screenshot upload, a source-text selection,
  duplicate keys, a 409 save, a bulk selection). The UX Review Demo seed is not written.
  Chromium only.
- tests/perf.spec.ts: the editor on a 10,000 keys x 10 languages project ("Perf 10k") must be
  usable within 3 s, and ArrowDown (keydown to next paint) must have p95 < 100 ms locally and
  < 250 ms on CI. Seed the project with node e2e/seed-perf.mjs (after the demo seed). It is
  heavy: prefer running it in CI. Locally, run Playwright with --workers=1.

## First admin on an empty database (bootstrap)

tests/bootstrap.spec.ts runs in its own Playwright project, "bootstrap", against a second app
instance on a migrated database without users. It fills in the bootstrap form on /login, checks
that the new account is a platform admin, and that registration is closed afterwards. The project
and the second server only exist when E2E_EMPTY_DATABASE_URL is set; CI creates the database
lexisync_empty and sets it (see e2e.yml). Locally it is skipped unless you create such a database;
prefer CI.
