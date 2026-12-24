# LexiSync 2.0 — release notes (draft)

> Running draft for the single 2.0 release. Everything merged since 1.1.0 ships
> together as 2.0; there is no 1.2.0. The full list of changes is in
> [`CHANGELOG.md`](../CHANGELOG.md) under **Unreleased**.

LexiSync 2.0 is the first production-ready release for self-hosted, multi-organization
instances.

## Breaking changes

- **API keys are stored hashed.** Migration `20261214000000_hash_api_keys` replaces every
  stored API key (the organization secret key, the public key and scoped credentials) with
  its SHA-256 hash (`sha256$…`).
  - **Existing keys keep working**: lookups hash the key you present, so CLI, apps, CDN
    clients and MCP clients need no new keys.
  - **Full keys are no longer retrievable.** A key is shown in full only once, when it is
    created or rotated. Key lists show a short preview (`sk_abc…wxyz`): `GET /api/org/keys`
    and `GET /api/org` return previews. `POST /api/organizations` returns `null` keys when it
    reuses an existing organization.
  - The migration **cannot be reversed**. **Take a database snapshot before upgrading.**
- **Roles (behaviour change): existing members become managers.** 2.0 has seven roles (owner,
  admin, manager, developer, translator, reviewer, viewer). Migration
  `20261215120000_member_role_to_manager` rewrites every stored role `member` (memberships and
  open invitations) to `manager`, the role with the rights `member` had. Owners and admins are
  unchanged.
  - **Snapshot the database first, and record the role counts before and after**:
    `SELECT role, count(*) FROM "Membership" GROUP BY role;` (the migration cannot be told
    apart from managers created later, so the counts are your rollback record).
  - **Keys follow their creator.** An API key can never do more than the member who created it
    (a translator's key cannot publish). **Keys with no creator** (the organization keys and
    credentials created before 2.0) are not capped by a role: they stay limited by their scopes only.
    Settings → API keys (`/settings/api-keys`) lists them and marks them “rotate recommended”.
- **i18next 27 (behaviour change).** Plural lookup and empty translations follow i18next 27.
  - **A missing CLDR plural form uses that language's `_other` key before the fallback language.**
    Polish with only `cart.items_one` (`{{count}} produkt`), `cart.items_few` (`{{count}} produkty`)
    and `cart.items_other` (`{{count}} produktu`) — no `many` — returns `5 produktu` for count 5,
    instead of the English fallback `5 items`.
  - **Empty strings fall back like missing keys.** `returnEmptyString` defaults to `false`, so an
    empty translation is treated as missing and falls back (to the fallback language, the default
    value, or the key) instead of rendering blank.
  - **`fallbackLng` defaults to `false`.** i18next no longer implies `dev`. LexiSync still sets
    `fallbackLng` to `en` in `createLexiSyncI18n` and in the app.
  - **Language codes that look like markup or paths are rejected.** A code may use letters, digits,
    `-`, `_`, `@` and `.` only (no `..`, at most 128 characters). Anything else (a tag, a space, a
    path) is refused unless that exact code is configured (`supportedLngs`, `fallbackLng`, `preload`,
    or a language already in `resources`).
- **Project webhooks no longer reach internal addresses (behaviour change).** A project webhook
  can still target any host, but when it is sent the host name is resolved and every address must
  be public. Loopback, private, link-local, CGNAT, multicast/reserved and cloud-metadata
  addresses (IPv4 and IPv6, including IPv4-mapped forms) are refused, redirects are not followed
  (a `3xx` is a failed delivery) and the payload is capped at 256 KiB. A webhook that pointed at a
  service on your own network now fails with `blocked_address` in its delivery log. **To keep it
  working, add its host name or network to `WEBHOOK_ALLOW_PRIVATE_HOSTS`** (comma-separated host
  names and/or CIDRs, for example `ci.internal,10.20.0.0/16`). Cloud metadata addresses can only be
  opened with an explicit CIDR. Webhook URLs are never logged.
- **Project webhook creation validates the URL (behaviour change).** Creating a project webhook
  (dashboard and `POST /api/v1/projects/:id/webhooks`) now rejects an invalid or non-http(s) URL, a URL with
  credentials in it, and an IP literal in a blocked range (allowed through
  `WEBHOOK_ALLOW_PRIVATE_HOSTS`). Webhooks that are already stored are not re-checked.
- **Stricter TLS for `sslmode=require`** (Prisma 7 / node-pg): see below.

## Upgrade from 1.1.0

1. **Snapshot the database** (for example `pg_dump`) and back up the `/data` volume.
   With `CDN_STORAGE=fs` (the GHCR compose default), `/data` holds the published CDN files
   (`/data/cdn`) and the editor screenshots (`/data/cdn/_private/`), and the nightly project
   backups when `BACKUP_EXPORT_DIR` points inside `/data` (for example `/data/backups`).
   The API-key hashing migration cannot be undone. Record the role counts before the upgrade
   (see **Roles** above): `SELECT role, count(*) FROM "Membership" GROUP BY role;`
2. Pull the 2.0 image and start it. The container runs `prisma migrate deploy` on start:

   ```bash
   docker compose -f docker-compose.ghcr.yml --env-file .env.docker pull
   docker compose -f docker-compose.ghcr.yml --env-file .env.docker --profile postgres up -d
   ```

3. Check `GET /api/health` and sign in. Existing API keys and sessions keep working.

### Database migrations in 2.0

| Migration | Kind |
| --------- | ---- |
| `20261214000000_hash_api_keys` | Adds preview columns and **rewrites existing API keys to hashes**; irreversible |
| `20261214100000_add_password_reset` | Additive (`User.sessionsValidAfter`, `PasswordResetToken`, `PasswordResetAttempt`) |
| `20261214200000_add_replica_stores` | Additive (`RateLimitBucket`, `PresenceEntry`) |
| `20261215000000_add_user_locale` | Additive, nullable (`User.locale`) |
| `20261215100000_add_invitations` | Additive (`Invitation`, nullable `ApiCredential.createdById`) |
| `20261215110000_add_member_languages` | Additive (`Membership.languages`, `Invitation.languages`) |
| `20261215120000_member_role_to_manager` | **Data-changing**: roles `member` become `manager` (memberships and invitations); snapshot first, record role counts before and after |
| `20261215130000_add_notifications` | Additive (`Notification`, `NotificationPreference`) |
| `20261215140000_add_job_creator` | Additive, nullable (`TranslateJob.createdById`), no backfill |
| `20261215150000_add_review_queue_threshold` | Additive, nullable (`Project.reviewQueueThreshold`), no backfill |
| `20261215160000_add_notification_targets` | Additive (`NotificationTarget`, `NotificationTargetDelivery`) |
| `20261215170000_add_totp` | Additive, no backfill (`User.totpSecretEnc`, `User.totpEnabledAt`, `User.totpPendingEnc`, `Organization.requireTwoFactor` default false, table `TotpRecoveryCode`) |
| `20261215180000_add_tasks` | Additive (`Task`, `TaskKey`) |
| `20261215190000_add_language_review_required` | Additive, nullable (`ProjectLanguage.reviewRequired`), no backfill |
| `20261215200000_add_review_reason` | Additive, nullable (`Translation.reviewReason`), no backfill |
| `20261215210000_add_import_batch` | Additive (`ImportBatch`, `ImportBatchEntry`), no backfill |
| `20261216010000_add_oidc_identity` | Additive (`OidcIdentity`); no tokens stored, no existing row rewritten |
| `20261221000000_add_magic_link_tokens` | Additive (`MagicLinkToken`); only SHA-256 token hashes stored, no existing row rewritten |
| `20261223212000_add_source_releases` | Additive (`SourceRelease`, `SourceReleaseKey`, `SourceReleasePin`, nullable `PublicationManifest.releaseId`); no backfill, no runtime behavior change yet (SR-01) |
| `20261223233000_add_composable_variants` | Additive (`Variant`, `VariantGlossaryTerm`, `VariantOverride`, `VariantOverrideRevision`, nullable `TranslateJob.variantId`, `variantSlug` default `''` on `PublicationManifest`, `PublishedCatalog`, `PublishEvent`, `CdnDownloadDaily`); `PublishedCatalog` and `CdnDownloadDaily` unique keys expand to include `variantSlug`, existing rows get `''` (Base); no backfill, no runtime behavior change yet (VAR-01) |

### Uploads above 10 MB (#203)

Before this fix, `proxy.ts` buffered at most 10 MB of a request body (the Next.js default) and
silently dropped the rest. Uploads between 10 MB and their documented limit were cut off: the
file import (20 MB) and the translation memory import (20 MB) failed with a parse error, and a
glossary CSV import (20 MB) was **accepted with only the first 10 MB read**, so rows were lost
without an error. `experimental.proxyClientMaxBodySize` is now `110mb`, above the largest
documented upload (project backup restore, 100 MB). Each route still enforces its own limit.
Because of this, `proxy.ts` runs for `/api/projects/restore` again, so restore responses sent
over https carry HSTS like other API responses. If you imported a glossary CSV larger than
10 MB on a build before this fix, import it again.

### Project backup, restore and nightly export (#200–#202)

- **Export:** **Import and export** → **Project backup** → **Download backup**, or
  `GET /api/projects/:id/backup` (project managers, owners and admins). The zip holds the project
  settings, keys and translations, the glossary (CSV), the project's translation memory (TMX 1.4)
  and the screenshots, with a `manifest.json` that carries a `schemaVersion`. It never holds
  secrets (API keys, provider keys, webhooks, notification targets, two-factor data, sessions)
  or members, and revision history is not included.
- **Restore:** **New project** → **Restore a project backup**, or `POST /api/projects/restore`
  with the zip as the body. A restore always creates a **new** project in your organization;
  existing projects are not touched. The limit is 100 MB.
- **Nightly export (optional, off by default):** set `BACKUP_EXPORT_DIR` to export every project
  once a day as a backup zip, keeping the newest `BACKUP_EXPORT_RETENTION` (default 7) per
  project. `BACKUP_EXPORT_HOUR` (UTC, default 2) sets when it runs. This does not replace the
  database snapshot: it holds project content only, not the whole database.
- Details: [`docs/project-backup.md`](project-backup.md).

### Review per language (optional)

A target language can require review. **Until you turn that on, nothing changes:** new and edited translations keep the status they have today, and the usual publish is unchanged. "Only approved" ("Alleen goedgekeurd") is a separate publish action: it writes the last approved revision and leaves out a translation that was never approved. It does nothing unless you choose it. Each review now also writes an audit row and the existing `review` webhook gains a `reason` field (null when the action was not a rejection, or the rejection had no reason). When review is required for a language, a new or changed value in that language is stored as unreviewed, so the editor shows it as needs review. The source language cannot require review. The column is null on existing rows, and null means not required.

### Prisma 7

- The app uses Prisma 7 (`prisma` / `@prisma/client` 7.10) with the `pg` driver adapter.
  The generated client lives in `generated/prisma` (git-ignored).
- The Prisma CLI and migrations read the database URL from `prisma.config.ts`:
  `POSTGRES_URL_NON_POOLING`, else `POSTGRES_PRISMA_URL`, else `DATABASE_URL`. The runtime
  uses `POSTGRES_PRISMA_URL`, else `DATABASE_URL`. The environment variables are the same as
  in 1.1.0.
- Only relevant when developing from source: see **Node.js** below.

### Node.js ≥ 22.18 (development and scripts)

Running LexiSync from the Docker image needs no Node.js on the host. When you develop from
source or run the seed scripts (`scripts/seed-ux-review.mjs`, `scripts/seed-editor-perf.mjs`),
use **Node.js ≥ 22.18**: the scripts import the generated TypeScript Prisma client directly
(`engines.node` is `>=22.18.0`).

### `sslmode=require`

node-pg (used by Prisma 7) treats `sslmode=require` like `verify-full`: it validates the
server certificate. A database URL with `sslmode=require` against a server that uses a
self-signed or otherwise untrusted certificate now fails instead of connecting without
verification. Use a certificate trusted by the container, or configure TLS verification
explicitly for that database. Connections without TLS (for example the bundled Postgres
service in `docker-compose.ghcr.yml`) are not affected.

### SMTP and password reset (optional)

- Set both `SMTP_URL` (for example `smtp://user:password@mail.example.com:587`) and
  `SMTP_FROM` to enable "Forgot password" on `/login`. Users then request a single-use reset
  link by email, valid for 60 minutes.
- Without SMTP, a platform admin creates a copyable reset link in
  **Platform admin → Accounts → Resetlink**.
- A completed reset signs out all sessions of that user.

### Generic OIDC single sign-on (optional)

A company can sign in with its own identity provider. Nothing changes until the variables are set.
API keys are not affected: a key never goes through this login or through two-factor authentication.

- Set `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. Optional: `OIDC_DISPLAY_NAME`
  (the button label) and `OIDC_SCOPES` (default `openid email profile`). The client secret is read
  from the environment only and is never logged. Tokens are not stored.
- Register the callback `{NEXT_PUBLIC_APP_URL}/api/auth/callback/oidc` on the provider. LexiSync
  uses the authorization code flow with PKCE (S256), `state` and `nonce`, and checks the
  id_token (issuer, audience, expiry, nonce, and the signature from the provider's JWKS).
- An email the provider has not confirmed (`email_verified` is not true) is refused and is not
  linked to an existing account. A confirmed email is linked to the account that already has
  that address. Two-factor authentication still applies after the callback when that user has
  turned it on. The page you were heading to is kept with the existing returnTo check.
- Optional domain map: `OIDC_DOMAIN_MAP=acme.com:acme:translator` (comma-separated
  `domain:organization-slug:role`). Only a verified email is added, and only when that person is
  not a member yet. An existing membership is left as it is. **Owner and admin are rejected.**
  If the map contains either role, single sign-on does not start. Allowed roles: manager,
  developer, translator, reviewer, viewer.
- Password sign-in stays as it is unless you set `PASSWORD_LOGIN_DISABLED=true`. That hides the
  password form and refuses password sign-in. **Break-glass:** an instance administrator can
  still sign in with a password (the sign-in page offers "Instance administrator sign-in"), and
  an empty database can still create the first administrator. Unset `PASSWORD_LOGIN_DISABLED`
  to turn password sign-in back on for everyone.
- Migration `20261216010000_add_oidc_identity` is additive (table `OidcIdentity`). No existing
  row is rewritten.

### Deprecated: `AI_GATEWAY_API_KEY` / `AI_GATEWAY_BASE_URL`

`AI_GATEWAY_API_KEY` and `AI_GATEWAY_BASE_URL` still work as aliases of `OPENAI_API_KEY` and
`OPENAI_BASE_URL`, but log a deprecation warning the first time they are used. Rename them to
the `OPENAI_*` variables before a future release removes the aliases.

### Multiple replicas (optional)

- `RATE_LIMIT_STORE=postgres` and `PRESENCE_STORE=postgres` (both default to `memory`) share
  rate limits and editor presence between app replicas through the database. With `postgres`,
  the login/registration limit also applies across all replicas. See the **Scaling** page in
  the self-hosting docs.

### Encryption key and rotation

`ENCRYPTION_KEY` (fallback `SESSION_SECRET`) encrypts stored AI and translation provider keys and
the Slack / Microsoft Teams webhook URLs. **Rotating it makes those values unreadable until they
are entered again.** If you run without `ENCRYPTION_KEY`, set it to your current `SESSION_SECRET`
value now, so a later `SESSION_SECRET` rotation no longer touches stored secrets.

### Notification targets (optional)

`NOTIFICATION_TEAMS_EXTRA_HOSTS` adds host names (`name.example.com`, `*.example.com`) that
Microsoft Teams notification targets may use, next to the built-in Microsoft hosts. Slack and
Teams targets always refuse internal addresses; `WEBHOOK_ALLOW_PRIVATE_HOSTS` does not apply to them.

### Security changes

- Project webhooks are SSRF-guarded (see **Breaking changes**).
- Generic OIDC (optional) uses the authorization code flow with PKCE, state and nonce, and
  checks the id_token. An unverified email is not linked. A domain map cannot grant owner or
  admin. See **Generic OIDC single sign-on** above.
- The login "returnTo" parameter only accepts same-origin relative paths (no open redirect).
- Login and registration are limited to 10 attempts per 15 minutes per client IP and email
  address (`429` with `Retry-After`).
- Every login, OAuth callback and registration starts a fresh session.
- Registration after the first admin stays closed unless `ALLOW_PUBLIC_SIGNUP=true`.
- The Content-Security-Policy is enforcing (it was report-only), with a nonce per request for
  scripts. It no longer allows browser connections to `ai-gateway.vercel.sh`, `api.openai.com`,
  `*.openai.azure.com`, `*.s3.amazonaws.com` or `*.blob.vercel-storage.com`: the app calls those
  from the server only. If you run a customised front end that fetches from other hosts in the
  browser, see `docs/security-headers.md`. HSTS is sent only on https requests, and pages are
  rendered per request.

## Source Releases (OTAP)

Source Releases let one project serve several app releases at the same time, for example
`2.14.0` in production while `2.15.0` is on Test/Acc. Details: [source-releases.md](./source-releases.md).

- **What's new:** a *source release* (`SourceRelease`) is a named app/source version with its own
  key manifest and a status: `open`, `frozen` or `archived`. The name is the CDN version tag.
  Registering a new release freezes the previous open release by default and pins its values, so
  later edits no longer change it. Frozen releases can be hotfixed with pins without touching the
  working copy or newer releases. Tags that are not registered as a source release keep the old
  behavior.
- **CDN paths:**
  - `GET /cdn/:projectId/:release/:lng/:ns` serves a registered release (open: last publish of
    the manifest's working copy; frozen: pinned values).
  - `GET /cdn/:projectId/:release/preview/:lng/:ns` and
    `GET /cdn/:projectId/:release/preview/languages` return the unpublished working copy limited
    to the release's key manifest (Dev/Test). Unknown or archived releases return `404`.
- **API:** `GET/POST /api/v1/projects/:projectId/releases`, `GET .../releases/:name`,
  `POST .../releases/:name/freeze`, `POST .../releases/:name/keys`,
  `PUT .../releases/:name/pins`. Push endpoints accept `release` to add keys to an open release
  and every newer open release.
- **SDK:** `release` (alias `saveMissingRelease`) on the `lexisync` i18next backend sends missing
  keys to that release; `preview: true` together with `version: '<release>'` reads the preview
  route. `lexisync-react` forwards both.
- **CLI:** `lexisync release create <name> [--from <release>] [--no-freeze-previous] [--keys-from <path>]`,
  `lexisync release list`, `lexisync release freeze <name>`, and `lexisync sync --release <name>`.
- **MCP:** `create_release`, `list_releases`, `freeze_release`, and optional `release` on
  `set_translation`.
- **Database:** additive migration `20261223212000_add_source_releases` (see the migration table).

## Composable Content Variants

Content Variants are terminology- or customer-specific overlays on top of a project's **Base**
translations. In the Dashboard UI the feature is called **Content variants** (NL: **Contentvarianten**);
API, CDN, SDK and MCP use `variant`. Details: [variants.md](./variants.md).

- **What's new:** root variants (inherit from Base) and child variants (inherit from a root
  variant), at most 2 levels. Only sparse overrides are stored. Resolution and publish use
  `child active override -> parent active override -> Base active translation`; draft overrides
  are never published. AI generation (`variant_generate`) writes grammatically rewritten
  **draft** overrides from a variant's `terminologyInstruction` and glossary terms. Base edits mark
  dependent overrides **stale**, and the quality endpoint reports stale and missing overrides.
- **Dashboard:** **Project Settings -> Content variants** to create, edit, archive variants and
  generate AI drafts; a compact Content variant switcher in the Translations editor shows
  inherited, override, draft and stale rows with **Activate draft** and **Reset to inherited**.
- **CDN paths:**
  - `GET /cdn/:projectId/:version/variants/:slug/:lng/:ns` and
    `GET /cdn/:projectId/:version/variants/:slug/languages`
  - `GET /cdn/:projectId/:version/preview/variants/:slug/:lng/:ns` (Dev/Test preview)
  - Unknown or archived `slug` returns `404`. Projects without variants publish as before.
- **SDK:** `variant` and optional `variantFallback` (default `true`: fall back to Base on `404`)
  in `lexisync` and `lexisync-react`.
- **MCP:** `list_variants` and `generate_variant_overrides`.
- **Project backup:** export and restore include Content Variants (variants with their parent,
  terminology instruction and archive state, variant glossary terms and overrides with
  draft/active, review status, origin and stale). Parents are stored by slug, so the hierarchy is
  kept when ids change. Backups without variants (for example from 1.1.0) restore as before.
  Source Releases and the variant override revision history are not part of a backup.
- **Database:** additive migration `20261223233000_add_composable_variants` (see the migration table).

## Other changes in 2.0

These notes describe the upgrade and the behaviour changes. The user-facing changes below are
listed in [`CHANGELOG.md`](../CHANGELOG.md) under **Unreleased** and are not repeated here:

- Team invitations and member management, the seven roles and per-language assignments (P2-01, P2-02).
- Two-factor authentication, including requiring it per organization (P2-08).
- Notifications: the bell, preferences, review-queue events, Slack and Microsoft Teams targets (P2-07).
- Tasks and My tasks (P2-12).
- File formats in the CLI and downloads (P2-03), file import with preview, apply, undo and export (P2-04),
  and translation memory and glossary import and export (P2-11).
- DeepL and Google Translate providers (P2-06).
- GitHub Action and GitLab CI template (P2-10).
- Colour contrast and accessibility fixes, stored user language, and the auth pages in Dutch and English.

CI, test and build changes are internal and are listed only in `CHANGELOG.md`.
