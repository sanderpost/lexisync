# Manual checks before LexiSync 2.0

Short runbook for the manual checks that CI does not cover. Run them only when the
release go/no-go asks for it. Record the date, the image tag or commit, and the result
of each step. Nothing in this file has been run against production or the demo.

## 1. Role counts before and after the upgrade

Migration `20261215120000_member_role_to_manager` rewrites the role `member` to
`manager` (memberships and open invitations). It cannot be told apart from managers
created later, so the counts are the rollback record.

1. **Before** the upgrade, on the 1.1.0 database:

   ```sql
   SELECT role, count(*) FROM "Membership" GROUP BY role;
   ```

   Write down every row.
2. Upgrade to 2.0 (see [`release-2.0-notes.md`](release-2.0-notes.md), **Upgrade from 1.1.0**).
3. **After** the upgrade, run the same query and write down every row.

Expected:

- No row with role `member` after the upgrade.
- `manager` after = `manager` before + `member` before.
- `owner`, `admin` and every other role have the same count before and after.
- The total number of memberships is the same before and after.

Any other result: stop and report it; do not continue the release.

## 2. CSP and HSTS through the real proxy

Run from outside, through the proxy that serves the host (not directly against the
container port):

```bash
curl -sI https://<host>/login
```

Expected (from `proxy.ts`, `lib/csp.ts` and `next.config.ts`):

- Status `200`.
- `Content-Security-Policy:` present, **enforcing** (not `Content-Security-Policy-Report-Only`), with
  `default-src 'self'`, `script-src 'self' 'nonce-<value>' 'strict-dynamic'`,
  `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: https:`, `font-src 'self' data:`,
  `connect-src 'self'` plus the origins of `NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_CDN_URL` when set,
  `frame-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`,
  `base-uri 'self'`.
  - The nonce changes on every request; run the command twice and check that it differs.
  - `script-src` has no `'unsafe-inline'` and no `'unsafe-eval'`.
  - `connect-src` does not list `ai-gateway.vercel.sh`, `api.openai.com`, `*.openai.azure.com`,
    `*.s3.amazonaws.com` or `*.blob.vercel-storage.com`.
- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`. The app sends it
  only when the request reached it over https, directly or with `X-Forwarded-Proto: https`.
  If it is missing, the proxy is probably not forwarding `X-Forwarded-Proto: https`.
- Also present: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- Each header appears once. A proxy that adds its own CSP or HSTS must not produce a second,
  conflicting value.

Optional comparison over plain http (only if the proxy serves http): `curl -sI http://<host>/login`
without following the redirect shows no `Strict-Transport-Security` from the app.

## 3. AgentMail delivery on the demo

Mail is sent only when both `SMTP_URL` and `SMTP_FROM` are set. Use mailboxes you control.
For each mail, check that it arrives (also look in spam), that the sender is `SMTP_FROM`, and
that the link in it opens the demo over https.

1. **Invitation.** As an owner or admin, open **Settings → Members** and invite a test address
   that has no account yet.
   Expected: the invitation dialog shows the link, and the address receives
   "<inviter> invited you to <organization> on LexiSync". The link opens the invitation page
   and the invited address is fixed.
2. **Password reset.** On `/login`, choose "Forgot password?" and enter the address of a test
   account with a password.
   Expected: the page shows the same neutral confirmation for every address, and the account
   receives "LexiSync: reset your password". The link opens the reset page and works once;
   after the reset, earlier sessions of that user are signed out. The link is valid for 60 minutes.
   If "Forgot password?" is not offered, SMTP is not configured on the demo: record that.
3. **Notification.** With a second test account in the same organization, write a comment on a
   key that @mentions the first test account (for example `@<name>`, the part of its address
   before the `@`). The mentioned user must have email on for @mentions in
   **Settings → Notifications** (the default).
   Expected: the bell of the mentioned user shows the mention, and that user receives an email
   with the subject "<actor> mentioned you" and a link to the project.

Record for each mail: received yes/no, time to arrive, and any error in the app log
(the log does not contain mail contents).

## 4. Source Releases (OTAP)

On a test project (not production):

1. Register two releases: `lexisync release create 2.14.0 -p <projectId>`, publish it, then
   `lexisync release create 2.15.0 -p <projectId>`. `lexisync release list -p <projectId>` shows
   `2.14.0` as `frozen` and `2.15.0` as `open`.
2. Push a changed value with `lexisync sync --release 2.15.0`.
   `GET /cdn/<projectId>/2.15.0/preview/<lng>/<ns>` shows the new value;
   `GET /cdn/<projectId>/2.14.0/<lng>/<ns>` still shows the pinned `2.14.0` value.
3. Publish `2.15.0`. `GET /cdn/<projectId>/2.15.0/<lng>/<ns>` shows the new value and
   `2.14.0` is unchanged.
4. An unknown release on the preview route returns `404`.

## 5. Content Variants

On a test project:

1. In the **Variants** project tab, create root variant `tickets` and child variant
   `acme` with parent `tickets`. Add an active override on `tickets` and one on `acme`.
2. In the Translations editor, select `acme` in the Content variant switcher: inherited rows are
   muted with **Inherited**, overridden rows show **Override**. The switcher does not overflow at
   1280 px in English or Dutch.
3. Publish, then fetch `GET /cdn/<projectId>/<version>/variants/tickets/<lng>/<ns>` and
   `GET /cdn/<projectId>/<version>/variants/acme/<lng>/<ns>`: values follow
   child -> parent -> Base. An unknown variant returns `404`.
4. Download a **Project backup** and restore it as a new project: both variants, the parent of
   `acme`, the variant glossary terms and the overrides are there.

## 6. Project Overview & Publish Dialog

On a test project:

1. Open `/projects/<projectId>`: the **Overview** tab is active first in the tab bar, showing CDN status, headline KPIs, workflow/next actions, and per-language progress. Clicking a language count opens `/projects/<projectId>/translations?lang=<code>&status=<filter>` filtered accordingly.
2. Open **Translations** (`/projects/<projectId>/translations`) on a project with 0 variants: the Content variant switcher bar is hidden; after creating a variant it appears automatically.
3. Click **Publish** from either Overview or Translations: the Publish dialog opens with the **Approved only** toggle and publish/excluded counts; after publishing, it shows the published revision with copyable CDN URL and SDK snippet.
