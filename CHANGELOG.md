# Changelog

All notable changes to LexiSync are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/) and this project adheres
to [Semantic Versioning](https://semver.org/).

The app/Docker image and the npm packages `lexisync` and `lexisync-react` are released together
from git tags `vX.Y.Z`. `lexisync-mcp` is versioned and published separately.

## [Unreleased]

- Project Overview quickstart & Connect card (UX-05): before the first publish, the Overview shows a 3-step **Quickstart** (`Snelstart`) with live checkmarks: **Connect & push** (`Koppel & push`) links to Org Settings → API keys and shows copyable CLI commands (`npx lexisync auth <public URL>` + `npx lexisync sync -p <projectId> -f "./locales/{lng}.json"`) plus Import / Add key fallbacks; **Translate** (`Vertaal`) links to add a target language and to the Translations editor (with `status=incomplete` when items are incomplete); **Publish & load in your app** (`Publiceer & laad in je app`) opens the Publish dialog with **Publish to production** and offers tabbed, copyable React (`lexisync-react`) and i18next (`i18next-http-backend`) snippets. After the first publish, a collapsible **Connect your app (CLI & SDK)** (`Koppel je app (CLI & SDK)`) card, collapsed by default, keeps the CLI, React and i18next snippets available. Snippets use the real project id, the published version tag and the public app/CDN URL; a loopback server fallback is replaced by the browser origin when the dashboard is opened on a public host.

- Dark-mode editor caret, header release switcher, single Translations hotfix editor & Git-style Releases tab (UX-04): fixed invisible dark-mode CodeMirror text caret by setting `caretColor: 'var(--lx-ink)'` on `.cm-content` and `color-scheme: light` / `dark` on `:root` / `.dark`. Added an interactive release context pill (`: Werk-kopie` / `: Working copy` or `: <release>` with open/frozen badge) next to the project name in the shared navbar to switch between Working copy and any Source Release. Unified hotfix pin editing into the standard Translations editor via `/projects/[projectId]/translations?release=<name>`: frozen releases load pinned entries into the standard CodeMirror grid with a top hotfix banner, save directly to `/api/projects/[id]/releases/[name]/pins`, and offer one-click Republish and Back to working copy; open releases filter to the release manifest with a dismissible context banner. Removed the separate Hotfix-pins textarea modal and restructured the Releases tab into three fully EN/NL-localized sections: **Live channels** (floating CDN tags with direct Publish and new-channel form), **Source Releases** (visual `basedOn` lineage tree with direct Edit hotfix / Open in editor links), and **Publication history & Diff** (preserving the BUG-06 expandable CDN URLs drawer).

- Shared project layout & Quality tab UX (UX-03): all project tabs (`/projects/[projectId]` and its translations, variants, quality, intelligence, releases, cdn, settings, import and memory routes) now share one `layout.tsx` with the top navbar and project tab bar, so switching tabs no longer redraws the navigation or shifts the layout; the Translations editor renders its top-bar actions into that shared tab bar. On the Quality tab a language is **Ready** (`Gereed`) only when it has no errors, no empty values and no unapproved translations; languages with only unapproved translations show amber **Needs review** (`Te reviewen`), and languages with errors or empty values show red **Not ready** (`Geblokkeerd`). Non-zero readiness cells, the Needs review pill and the language code link into the Translations editor with the matching language and status/flag filter (`flag=stale`, `flag=issues` are accepted alongside `flags`). Bulk operations default Origin to Any (`Alle`), the buttons read Approve / Reject / Reopen (`Goedkeuren` / `Afwijzen` / `Heropenen`) with the live match count, and a read-only `op=bulk_preview` shows how many rows and which sample keys will be affected before you act (buttons are disabled when nothing matches). The Quality tab is fully translated in English and Dutch.

- CDN URLs & publish deduplication (BUG-06): publish responses, the post-publish banner and Publication manifests now show public CDN URLs (`/cdn/{projectId}/{version}/{lng}/{ns}` and `/cdn/{projectId}/immutable/{hash}/{lng}/{ns}`, or the dedicated CDN host) built from `NEXT_PUBLIC_APP_URL`, reverse-proxy `x-forwarded-host`/`x-forwarded-proto` or the request origin, instead of the internal `http://127.0.0.1:3000/api/cdn-files/...` storage URL. The immutable `/cdn/.../immutable/...` route now also serves self-hosted file storage when no internal app URL is configured. Publishing again with identical content no longer creates a duplicate PublicationManifest: the API returns `unchanged: true` with the live manifest and URLs (pass `force: true` to re-publish anyway), and the Publish dialog and Releases banner show a neutral “No changes since last publish on {{version}}” / “Geen wijzigingen sinds laatste publicatie op {{version}}” notice. Each published manifest row in Publication manifests has an expandable CDN URLs drawer with the tag and immutable URLs and one-click Copy buttons. The CDN & audit tab now refers to the public `/cdn/…` route and is fully translated in English and Dutch.

- Neutral theme + accent colors (UI-12): the app-wide base palette is now neutral white/stone in light mode and neutral graphite/charcoal in dark mode (no blue-slate cast; legacy `slate-*` utilities resolve to neutral zinc). Five selectable accent colors (**Lavender** default, **Emerald**, **Amber**, **Blue**, **Monochrome**), each with WCAG AA (≥ 4.5:1) light and dark variants, are available in the profile menu and on Profile → Appearance. The choice is stored in `localStorage` (`lexisync.accent`) and applied as `data-accent` on `<html>` before hydration to avoid a flash. Primary buttons, active states, links, and focus rings use the semantic accent tokens (EN + NL labels).

- Project Overview KPI consistency & deep links (UX-02): the **Ready to publish** (`Klaar om te publiceren`) card now counts keys and languages instead of key × language rows: before the first publish it shows publishable keys with the total language count (source included), afterwards keys and languages with unpublished changes since the last publish (`All live` / `Alles live` when clean). **Incomplete translations** (`Onvolledige vertalingen`, formerly Pending review & translation) counts needs review + draft + untranslated target items, with a per-language breakdown. **Total reviewed** fixes singular/plural (`1 key · 1 doeltaal`). All three cards are clickable links into the Translations editor with the matching filter pre-selected. The editor and `/api/catalog` accept `status=incomplete` (needs review | draft | untranslated), also shown in the sidebar filter. Needs-review items now also appear under Needs attention and keep onboarding step 3 open.

- Operations Center fixes (BUG-05): any active (queued, running, blocked) job in your organization can now be cancelled from the Operations Center, also when it was started in another tab or device or before a reload; members without translate permission in every language see Read-only / Alleen-lezen. Active jobs show Cancel / Annuleren instead of a dismiss ✕, and dismissing a finished row is remembered in localStorage across closing and reloading (pruned to the current list). The operations popover and the notification panel span the viewport on mobile instead of running off the left edge. The Operations Center copy, job statuses and job types are now bundled in English and Dutch.
- Project Overview & editor progressive disclosure (UX-01): added a dedicated **Overview** (`Overzicht`) landing tab as the first project tab (`/projects/[projectId]`) showing CDN & live revision status, headline KPIs, a state-adaptive workflow panel (4-step getting-started checklist with SDK snippet when unpublished; compact Needs attention list or All caught up state when live), active Source Releases summary, and per-language progress with clickable deep links into the Translations editor. Moved the Translations editor to `/projects/[projectId]/translations` with backward-compatible redirects for editor query-param deep links on `/projects/[projectId]`. In the Translations editor, the Content variant switcher is now hidden when a project has 0 active variants, and **Approved only** (`Alleen goedgekeurd`) moved into the shared Publish dialog alongside publish counts and post-publish revision + CDN/SDK copy confirmation.
- Top bar operations indicator (UI-11): the operations bell in the top bar now renders inline next to the notification bell instead of as a floating, unclickable bell emoji in the bottom-right corner. It uses a Lucide activity icon, opens the operations list as a top-bar popover, and closes on click outside or Escape.
- Translations editor fixes (BUG-04): approving a non-empty draft (single-row Approve / R and bulk Approve) now promotes it to active and reviewed; empty translations still cannot be approved. Clearing a target translation no longer starts an auto-translate job (the source-write hook also fired for target writes, and its fill-missing job refilled the cleared value from translation memory). Revisions written by a translate job are attributed to the user who started it, and history shows System / Systeem for revisions without a user. The notification bell formats timestamps in the active UI language.
- Project Variants tab (UI-10): Content variants now have their own project tab **Variants** (NL: **Varianten**) at `/projects/[id]/variants`, right after Translations. It shows Base and the variants with their inheritance chain (Base, tickets, acme) and summary pills (overrides, drafts, stale, missing suggestions, terminology rules), and a workspace per variant with **Overrides** (inherited Base/Parent value next to the variant override, filter pills, activate draft, reset to inherited), **Terminology & AI** (terminology instruction, labeled responsive terminology rules form, AI draft generation with dry-run preview) and **Settings & CDN** (name, read-only slug, parent, copyable CDN path and SDK snippet, archive). The Content variants section is removed from Project Settings; old `?section=variants` / `?section=content-variants` links and the editor's Manage links go to the new tab. This also fixes the raw `settingsNav.contentVariants` key and the overflowing terminology rules form.

- Org Settings (UI-09): **API keys** (NL: API-sleutels) is now a section in the Org Settings sidebar under Access, below Two-factor authentication, and the Organization API keys manager renders inside the shared `SettingsLayout`. `/settings/api-keys` redirects to `/settings?section=api-keys` (same sign-in and two-factor setup redirects as before), the redundant “Back to settings” link is removed, and the link in the General card opens the same section. Permissions are unchanged.

- Project backup & 2.0 docs (REL-01): project backup export and restore now include Content Variants (variants with parent hierarchy by slug, variant glossary terms and overrides with content/review status and stale); older backups without variants still restore. Source Releases and the variant override revision history are listed as excluded. `docs/release-2.0-notes.md` and `docs/release-2.0-checks.md` now cover Source Releases (OTAP) and Composable Content Variants.

- Content Variants Dashboard UI, MCP tools, docs & E2E (VAR-07): added session-authenticated `/api/projects/[projectId]/variants/...` routes, **Content variants** (NL: **Contentvarianten**) management in Project Settings (`?section=variants`) with terminology rules and AI draft generation preview/trigger, compact Translations toolbar variant switcher with inherited/override/draft/stale/missing filtering and one-click draft activation / reset to inherited, MCP tools (`list_variants`, `generate_variant_overrides`), `docs/variants.md`, and Playwright E2E coverage (`e2e/tests/variants.spec.ts`).

- Variant stale detection & quality signals (VAR-06): added `lib/variant-quality.ts`. Base translation value changes now mark dependent `VariantOverride` rows `stale = true` on all non-archived variants: a source-language change marks every language override of the key, a target-language change marks only that `(keyId, languageCode)`. Hooked into the shared `writeTranslationValue` path (dashboard/catalog edit, `/api/translations`, v1 translations/keys/missing, sync, import, AI jobs, review edit-and-approve, revision restore, publish backfill), the MCP `setTranslation` tool and import-batch undo; no-op saves, status-only changes and projects without variants do no extra override writes, and partial Prisma mocks are tolerated. `upsertVariantOverride` still clears `stale`. New `evaluateVariantQuality` / `evaluateVariantQualityBySlug` report `staleOverrides` (`variant_stale`), `missingOverrides` (`variant_missing_override`, glossary + inflection-aware, inheriting parent terms; covered by an own override or an active parent override for child variants), the draft override count and a summary, optionally filtered by `languageCode`. Exposed read-only `GET /api/v1/projects/:projectId/variants/:slug/quality`. These signals are advisory and do not affect Base quality gates or `blockPublishOn`.

- Composable Variants AI generation (VAR-05): added `lib/variant-ai.ts` with glossary-driven candidate discovery (`findVariantCandidateKeys`, word-boundary + inflection-aware matching, `skipExisting` keeping stale overrides, explicit `keyIds`), full-sentence grammatical rewrite prompts (carrying parent + child `terminologyInstruction` and applicable `VariantGlossaryTerm` rows), and post-generation validation (placeholders, ICU/plurals, markup, and glossary compliance with inflection tolerance). Extended `TranslateJob` (`type: "variant_generate"`, `variantId`) in `lib/i18n-intelligence/jobs.ts` to persist passing rewrites as **draft** `VariantOverride` + `VariantOverrideRevision` (`origin: "ai"`, `reviewStatus: "unreviewed"`, `basedOnBaseRevisionId`) without touching Base translations or Base TM, quarantining validation failures. Exposed `POST /api/v1/projects/:projectId/variants/:slug/generate` with `dryRun: true` preview support, RBAC, and rate limiting.

- SDK variant support (VAR-04): `lexisync` (i18next backend, `cdnUrl`, `getTranslations`) and `lexisync-react` (`LexiSyncConfig`) accept optional `variant` and `variantFallback` (default `true`). A non-empty `variant` on a named version reads `.../{version}[/preview]/variants/{variant}/{lng}/{ns}` (published or preview, app host or dedicated CDN host); empty/whitespace variants and `version: "latest"` keep the Base URLs unchanged. When a variant bundle or variant languages listing returns HTTP 404 (unknown, unpublished or archived variant), the SDK retries once against the matching Base URL unless `variantFallback: false`; other errors never fall back. New client helpers `cdnLanguagesUrl` and `getCdnLanguages` cover the languages listing with the same fallback.

- Composable Variants publish resolution & CDN routes (VAR-03): extended `lib/cdn-paths.ts` and `lib/cdn-storage.ts` with variant storage/URL paths (`cdn/:projectId/:version/variants/:slug/:lng/:ns.json`, `_languages.json`, and immutable hash paths) while keeping Base paths unchanged. `publishWithManifest` (and `POST /api/publish`, `POST /api/v1/projects/:projectId/versions`) now accepts an optional `variants?: string[]` parameter (defaulting to all active variants; zero extra manifests when a project has no variants; 404/400 on unknown/archived slugs), composes `Source Release × Variant` with `child -> parent -> Base` precedence (excluding draft overrides and honoring `onlyApproved`), persists `variantSlug` on `PublicationManifest`, `PublishedCatalog`, and `PublishEvent`, and supports per-variant rollback. Added published and Source Release preview CDN routes under `/cdn/:projectId/:version/variants/:variantSlug/...` and `/cdn/:projectId/:version/preview/variants/:variantSlug/...` (returning 404 on unknown/archived variants, recording `CdnDownloadDaily` with `variantSlug`), plus dedicated CDN-host rewrites in `proxy.ts`.

- Composable Variants service layer & v1 API (VAR-02): added `lib/variants.ts` and `lib/variants-http.ts` with slug validation (rejecting reserved slugs `base`, `immutable`, `latest`, `current`, `preview`, `variants`), strict 2-level hierarchy enforcement (`Base -> parent -> child`), `Variant` and `VariantGlossaryTerm` CRUD, sparse `VariantOverride` upserts with append-only `VariantOverrideRevision` history and `basedOnBaseRevisionId` tracking, and `resolveVariantTranslations` (`child -> parent -> Base` with active/draft filtering). Exposed v1 routes under `/api/v1/projects/:projectId/variants` (`GET/POST`, `/:slug` `GET/PATCH/DELETE`, `/:slug/glossary`, `/:slug/overrides`, and `/:slug/resolved`) with RBAC and rate-limiting.

- Composable Variants schema (VAR-01): additive migration `20261223233000_add_composable_variants` adds `Variant` (per-project unique `slug`, optional `parent`, terminology instruction, `archivedAt`), `VariantGlossaryTerm`, sparse `VariantOverride` and append-only `VariantOverrideRevision`, plus nullable `TranslateJob.variantId` and `variantSlug` (default `''` = Base) on `PublicationManifest`, `PublishedCatalog`, `PublishEvent` and `CdnDownloadDaily`. The `PublishedCatalog` and `CdnDownloadDaily` unique keys now include `variantSlug`; existing callers pass `variantSlug: ''`, so runtime behavior is unchanged.

- Source Releases dashboard UI (SR-07): added session-authenticated project release endpoints (`GET/POST /api/projects/:projectId/releases`, `POST .../releases/:name/freeze`, `GET/PUT .../releases/:name/pins` with search & language filtering and RBAC `read`/`publish` gating) and a **Source Releases** panel on the project **Releases** tab with status badges, key/pin counts, latest publish timestamps, copyable preview CDN URLs, Create Release & Freeze confirmation modals, and a Hotfix Pins editor with one-click republish (EN + NL, full light/dark mode).

- Source Releases MCP, docs and E2E (SR-06): MCP gains `create_release` (`projectId`, `name`, optional `basedOn`, `keys`, `freezePrevious`), `list_releases` and `freeze_release`, and `set_translation` accepts an optional `release` that adds the key to that open release and newer open releases (409 when frozen/archived); omitting it keeps the previous behavior. New guide `docs/source-releases.md` (OTAP / CI-CD workflow), linked from the README and CLI/MCP docs. New Playwright E2E `e2e/tests/source-releases-otap.spec.ts` proves 2.14.0 Prod vs 2.15.0 Test/Acc isolation through preview, publish, republish and hotfix pins.

- Source Releases CDN preview (SR-05): new public CDN routes `GET /cdn/:projectId/:version/preview/:lng/:ns` (`.json` suffix accepted) and `GET /cdn/:projectId/:version/preview/languages` return the working copy scoped to a registered Source Release's key manifest (open or frozen; live working-copy values, drafts excluded), with the same CORS and short cache headers as `latest`. Unknown project, unknown release or archived release returns 404. The CDN host proxy rewrites `/:projectId/:version/preview/...` paths. SDK: `lexisync` i18next backend option `preview: true` (and `lexisync-react` `LexiSyncConfig.preview`) reads the preview route when `version` is a named release; omitted/`false` or `version: 'latest'` keeps existing URLs.

- Source Releases publish (SR-04): `publishWithManifest` (used by `POST /api/publish` and `POST /api/v1/projects/:projectId/versions`) is release-aware. Publishing to a registered open release includes only that release's keys from the publishable working copy; a frozen release publishes only its `SourceReleasePin` values (pins keep their `translationRevisionId`), so later edits or new keys for newer releases never leak in. Manifests store `releaseId`, and publish results and the `publish` webhook payload include `releaseId` (null for unregistered tags). Publishing or rolling back an archived release returns 409; rollback onto a release tag keeps `releaseId`. For open releases the quality gate only considers blocking issues on keys in the release; frozen releases skip the working-copy gate. Unregistered version tags behave as before.

- Source Releases push targeting (SR-03): `POST /api/sync`, `POST /api/translations` (saveMissing), `POST /api/v1/projects/:projectId/missing`, `POST /api/v1/projects/:projectId/keys` and `PUT /api/v1/projects/:projectId/translations` accept an optional `release` (body or `?release=` query). The release must exist (404) and be open (409 if frozen/archived; 400 for invalid names), checked before any key is written. Pushed keys are added to that release and every newer open release; frozen and archived releases are never touched. Omitting `release` keeps the previous behavior. CLI: `lexisync sync --release <name>`. i18next backend: `release` (alias `saveMissingRelease`) option for saveMissing, independent of `version`; `lexisync-react` forwards it.

- Source Releases API & CLI (SR-02): new v1 endpoints `GET/POST /api/v1/projects/:projectId/releases`, `GET .../releases/:name`, `POST .../releases/:name/freeze`, `POST .../releases/:name/keys` and `PUT .../releases/:name/pins` (hotfix pins on frozen releases), backed by `lib/source-releases.ts`. Creating a release is idempotent, seeds its key manifest from all project keys, a `basedOn` release or explicit keys, and by default freezes the previous open release; freezing pins values from the release's latest published manifest, or from the non-draft working copy if it was never published. The CLI gains `lexisync release create <name> [--from <release>] [--no-freeze-previous] [--keys-from <path>]`, `lexisync release list` and `lexisync release freeze <name>`. Publishing and push endpoints are unchanged (SR-03/SR-04).

- Database: additive migration `20261223212000_add_source_releases` adds the Source Releases schema (SR-01): `SourceRelease` (per-project unique `name`, `status` open/frozen/archived, optional `basedOn` release), `SourceReleaseKey` (key manifest), `SourceReleasePin` (pinned values for frozen releases/hotfixes), and nullable `PublicationManifest.releaseId`. No backfill and no runtime behavior change yet.

- Example app: `examples/basic-app` React UI now uses the current `lexisync-react` API (`createLexiSyncI18n()` + `react-i18next` `I18nextProvider`/`useTranslation`) instead of the removed `LexiSyncProvider`/`useLexiSync`, and CI (`Test and pack npm packages`) now runs `npm run build:web -w lexisync-example-basic` so the example can't drift again.

- Build: aligned the monorepo on Vite 8 (removed the obsolete `vite` ^6.4.4 override; `@vitejs/plugin-react` ^6.4.0 in the example app).

- Project tabs no longer shift when switching between Translations and other project tabs (UI-08): the Translations editor top bar used `px-2 sm:px-3` while every other project route used `px-3 sm:px-4` (a 4px horizontal jump) and wrapped the tabs in an extra flex container; all project routes now render the same shared `ProjectTabBar` (identical height, padding, border and spacing) with the editor controls in a right-side `actions` slot, and `html` reserves a stable scrollbar gutter so moving between the fixed-height editor and scrollable pages causes no scrollbar-width shift.

- Quality readiness now treats keys with no translation row for a configured language as empty: per-language `keys`/`empty` use the full key count, untranslated languages are no longer reported as ready, and Run check / publish gating flag missing rows as `empty_value`.

- GitHub-style two-column Settings (UI-07): new reusable `SettingsLayout` shell (centered `max-w-6xl`, grouped left nav with icons, active highlight and accent bar, mobile section select) applied to Org Settings (General, Access: Members / Two-factor authentication, Preferences: Notifications, Danger zone) and Project Settings (General, Content: Languages, Integrations: API keys / Webhooks, Data: Backup & export for `project.manage`, Danger zone); only the selected section renders, synced with `?section=<key>` (unknown or not-permitted keys fall back to General) so deep links and back/forward work and switching lands at the top; EN + NL labels and unit tests; E2E specs deep-link to the moved sections.

- Settings no longer jumps to the bottom on open (BUG-02): removed `autoFocus` from the project API keys empty-state "Create your first key" button, which grabbed focus (scrolling the page down to it) once the keys list loaded empty on Project Settings; added a regression test guarding all Org and Project Settings panels against auto-focus/auto-scroll on mount.

- Single-row full-width project tab bar with Settings tab and responsive More/Meer overflow (NAV-03): rendered one GitHub-style full-width tab row (`Translations`, `Quality`, `Intelligence`, `Releases`, `CDN & audit`, and `Settings`) directly below the top navbar across all project routes (including Settings, Import, and Memory), removed the redundant `Projects / <name> /` breadcrumb from project sub-headers, added a ResizeObserver-driven `More ▾` / `Meer ▾` overflow dropdown (with active-overflow indicator, outside-click, and Escape close) so tabs never clip or wrap, and kept Translations editor controls (`+ Add key`, `View`, `Publish`, `Only approved`, inspector toggle) unclipped at 1280px–1440px in EN and NL in light and dark mode.

- Full-width top navbar, non-pinnable hamburger drawer, and profile dropdown (NAV-02): removed the permanent left sidebar and mobile bottom nav so all pages use full viewport width. Added a GitHub-style full-width top navbar with hamburger drawer trigger, LX logo, dynamic context breadcrumb (`Dashboard`, `{org-slug} / {project-name}`, or top-level page title), compact search trigger, Projects and My tasks icon buttons, and a profile dropdown housing user info, `/profile` link, Theme selector (`System`/`Light`/`Dark`), Language selector (moved from topbar), Org settings, Admin (platform admins only), Sign out, and build version footer. Added a portaled non-pinnable slide-over drawer with primary navigation (Dashboard, Tasks, Docs in new tab), searchable `{org-slug}/{project-name}` project switcher, and build version footer in light and dark mode (EN + NL).

- Org slug management and compact GitHub-style search modal (NAV-01): added `lib/org-slug.ts` for lowercase kebab-case slug sanitization, validation, and `-2`/`-3` collision suffixing, editable Organization slug in Org Settings (`PATCH /api/org` with format/length validation and 409 uniqueness check), and `orgSlug` exposure in `/api/projects` and shell props (keeping `/projects/[id]` URLs unchanged). Replaced the full-width topbar search bar with a compact GitHub-style trigger (`/` and `⌘K`/`Ctrl+K`) opening a portaled full-viewport modal with zero layout shift, `localStorage`-persisted Recent projects, searchable `{org-slug}/{project-name}` project jumping, editor commands, and quick navigation in light and dark mode (EN + NL).
- Fix Translations editor header overflow (UI-06): at 1280/1440px with the sidebar open (notably in `nl`), the breadcrumb/tabs group now shrinks (project name truncates) (`min-w-0`) while the action buttons stay `shrink-0`, and the verbose publish-count text is shown only from `2xl` (otherwise as the Publish button tooltip), so Only approved and the inspector toggle never clip.
- Fix console errors (BUG-01): `GET /api/intelligence?action=list_jobs&scope=org` returned 400 because the `projectId` check ran before the org-scope branch; org-wide listing now runs first and the Operations Center poller stops on 4xx instead of looping. Fix React hydration error #418: the i18n provider rendered the saved/browser language on the first client render while SSR used English; it now hydrates with the default and switches after mount. Remove the deprecated `interest-cohort` feature from the `Permissions-Policy` header.

- Fix dark-mode topbar (UI-04): the dashboard header and mobile bottom nav rendered light in dark mode because `dark:bg-lx-surface/90` (opacity modifier on a var()-based token) produced no CSS; now uses opaque `dark:bg-lx-surface` with `border-lx-line`. Same fix for the operations center header, editor key screenshots, language grid and pane splitter; unit tests now catch opacity-modified light backgrounds and opacity modifiers on lx-surface/lx-line tokens. The sidebar Docs link (desktop rail, mobile drawer, mobile bottom nav and More sheet) now opens in a new tab with rel="noopener noreferrer" (UI-05).
- Platform Admin SMTP settings, hardened magic-link login, and strict login rate limiting (AUTH-01): DB-backed SMTP configuration in Platform Admin (host, port, username, encrypted password at rest via ENCRYPTION_KEY, from address, TLS mode, and test email action) with automatic fallback to SMTP_* env vars; single-use 5-minute SHA-256-hashed magic-link login (POST /api/auth/magic-link/request and scanner-safe POST /api/auth/magic-link/verify via /login/magic) that is 2FA-aware, prevents user enumeration, invalidates prior unused tokens, and writes auth.magic_link.* audit events; strict login rate limiting (5 failed password attempts per 15 min per email+IP + 25 per IP; 60s cooldown + 3/15m per email + 15/15m per IP for magic-link requests; 20/15m per IP for magic-link verify) with 429 Retry-After and safe reverse-proxy client IP extraction. Additive migration 20261221000000_add_magic_link_tokens.
### Added
- Dark mode core (UI-03a): full `html.dark` CSS theme tokens (`--lx-*`, `color-scheme: dark`, dark scrollbars) and dark-mode styling across the app shell, sidebar, topbar, command palette, notification bell, operations center, projects home, `/profile`, `/projects/new` (create & restore), and auth pages (`/login`, `/login/magic`, `/login/two-factor`, `/invite`, `/forgot-password`, `/reset-password`).
- Dark mode translation editor (UI-03b): full dark-mode styling across the translation editor shell, sidebar/namespace tree, virtualized language grid, sticky headers/cells, inline CodeMirror and fallback editors (CSS-variable themed), bulk action bar, right-hand inspector/context/assist/history/comments/screenshots panels, glossary quick-add, propagate offer, view settings popover, shortcut help, add-key/reject/publish dialogs, and status bar, with zero editor perf budget regression.
- Dark mode project tabs, org settings, and platform admin (UI-03c): completes full dark-mode coverage across Quality, Intelligence, Releases, CDN & audit, Project Settings, Webhooks, Import/Export, TM & Glossary, Tasks, Org Settings (Members, API keys, Notifications, 2FA), Platform Admin (including Mail / SMTP), onboarding, and marketing surfaces, removes all remaining `bg-lx-ink` backdrops/buttons, pairs all light surfaces and semantic badges with WCAG AA `dark:` styles, and adds a zero-specificity dark-mode fallback for native form controls.
- Profile page (`/profile`) showing signed-in user info (name, email, workspace, role), a persisted Theme selector (System / Light / Dark) with no-flash initialization, and the Sign out button moved from the sidebar. The sidebar footer now links the signed-in user block to `/profile` and displays the app build version (release tag or 7-char commit hash).
- Project Settings shows the Project backup card (Download backup) for users with `project.manage`, the same gate as the import page and `GET /api/projects/:id/backup`.

### Fixed
- Settings > Members: the Role select is disabled and Remove is hidden for the sole remaining owner, with a hint (EN/NL) that another member must be made owner first. The server already refused these changes. Email addresses no longer wrap mid-address.
- `/projects/new` is left-aligned with the app's `p-4 sm:p-6` padding; Create a project and Restore a project backup are matching cards with styled inputs and file picker.
- Uploads between 10 MB and their documented limit are no longer cut off. When `proxy.ts` runs, Next.js buffers at most 10 MB of a request body by default and silently drops the rest. Above 10 MB the file import (P2-04, 20 MB) and the translation memory import (P2-11, 20 MB) failed with a parse error, and a glossary CSV import (P2-11, 20 MB) was accepted with only the first 10 MB read. `experimental.proxyClientMaxBodySize` is now `110mb`, above the largest documented upload (backup restore, 100 MB). Because of that, `proxy.ts` runs for `/api/projects/restore` again, so restore responses sent over https carry HSTS like other API responses. The routes still enforce their own limits. No migration.

### Changed
- Editor UI polish: removed the topbar sidebar-toggle button (`Ctrl/Cmd+B` shortcut remains) so the project breadcrumb/tabs stay aligned when switching tabs, and unified outer padding across Quality, Intelligence, Releases, and CDN project tabs.
- Project webhooks: the URL is also checked when a webhook is created, in the dashboard (POST /api/quality `op=webhook_create`) and through POST /api/v1/projects/:id/webhooks. Refused: a URL that is not valid, a protocol other than http or https, credentials (username or password) in the URL, and an IP literal in a loopback, private, link-local, CGNAT, multicast/reserved or cloud-metadata range, also in decimal, hex, octal, short or IPv4-mapped form, unless the address is allowed by `WEBHOOK_ALLOW_PRIVATE_HOSTS`. The error names `WEBHOOK_ALLOW_PRIVATE_HOSTS` for a blocked address; the dashboard shows it in English or Dutch. Host names are not resolved when a webhook is created; the check when the webhook is sent stays the real guard. Existing webhooks are not changed. No migration.
- Security: project webhooks are guarded against server-side request forgery (pre-2.0). They can still target any host, but the host is resolved when the webhook is sent and a connection to a loopback, private, link-local, CGNAT, multicast/reserved or cloud-metadata address (IPv4, IPv6 and IPv4-mapped forms) is refused. The connection goes to the checked address (no second lookup, so DNS rebinding does not work), redirects are never followed (a 3xx is a failed delivery), a delivery times out after 10 seconds and the payload is capped at 256 KiB. Failures are stored as short codes (`blocked_address`, `redirect`, `timeout`, `network`, `too_large`, `invalid_url`, `HTTP <status>`) and the URL is never logged. **Behaviour change:** webhooks to internal targets now fail unless the operator lists the host name or CIDR in the new `WEBHOOK_ALLOW_PRIVATE_HOSTS`. The Azure wire server (`168.63.129.16`) is now also blocked for Slack and Teams targets. New `NOTIFICATION_TEAMS_EXTRA_HOSTS` adds host names for Teams notification targets. `ENCRYPTION_KEY` already existed as the dedicated key (fallback `SESSION_SECRET`); the docs now state that rotating it makes stored secrets (provider keys, Slack/Teams URLs) unreadable until re-entered. No migration.
- CI: the E2E browser install is a single attempt again. Aborting apt after 90 seconds and retrying failed the WebKit shards, because the new apt could not take the dpkg lock while the first one was still exiting. A cache hit still installs only the OS packages.
- CI speed: E2E shards Chromium (plus the first-admin bootstrap scenario) and WebKit, two shards each, and merges the blob reports into one HTML report. Each shard installs only its own browser, cached by Playwright version (OS packages only on a cache hit), and uses the npm cache and the Next.js build cache. The editor perf budget is its own job with one worker and the same budgets. The required check name E2E (Playwright, Chromium + WebKit) is the aggregate job: it always reports and passes only when every shard and the perf job passed. The test set is unchanged.
- CI speed: the image build on main (image-main.yml) now builds arm64 on a native arm64 runner instead of QEMU, runs amd64 and arm64 in parallel, and also runs nightly, so arm64 coverage is not lost when several merges land close together.
- CI speed: the multi-arch (amd64 + arm64, QEMU) image build no longer runs on every pull request. PRs and merge queue runs build amd64 once in the required Image smoke test; the arm64 build runs after merge on push to main (new image-main.yml) and in the tag release as before. Pull request wall clock drops from ~18 to ~4 min. Required check names are unchanged.
- CI: the CI, E2E, Upgrade, CodeQL and Release workflows now also run on the `merge_group` event, so required checks report for GitHub merge queue runs. In-progress runs are only cancelled for pull request pushes.
- Colour contrast sweep. Muted text that was still under WCAG AA 4.5:1 on light backgrounds now uses slate-600, the same treatment as the earlier editor and dashboard pass: command palette hints, the operations center (dismiss control, read-only note, cancelled and empty-language chips on slate-100), the release compare language code, the language multiselect (native name and the selected count), the CDN "Loading…" line, an empty glossary target, the section ellipsis, and the sand-canvas notes on the marketing page and new-project page. The small sky eyebrow on the marketing page is solid sky-700 (the 90% tint was 4.4:1). Organization and signed-in labels in the sidebar moved from slate-400 to slate-300 so they stay muted on the ink rail without dropping under 4.5:1 (slate-600 on that rail would fail). The project-tree filter placeholder and empty line on the same rail use slate-400, which clears the dark background. Sign-in pages keep slate-400 on their dark background.

### Added
- Docs: 2.0 release prep. The draft 2.0 release notes add the upload fix (#203: uploads over 10 MB were cut by the proxy buffer, and a glossary CSV import silently lost rows) and project backup export, restore and the optional nightly export (#200–#202, `BACKUP_EXPORT_DIR` off by default). They say what the `/data` volume holds and list the user-facing changes that are left to this changelog. The docs site gets an "Upgrading to 2.0" section and a 2.0 entry. New runbook `docs/release-2.0-checks.md` for the manual pre-2.0 checks (role counts, CSP and HSTS through the proxy, mail delivery on the demo). No migration.
- Nightly project backups (P2-13, part 3), off by default. When `BACKUP_EXPORT_DIR` is set, the server exports every project once a day (from `BACKUP_EXPORT_HOUR`, UTC, default 2) as a backup zip to `<BACKUP_EXPORT_DIR>/<organization slug>/<project id>/lexisync-backup-<name>-<yyyy-mm-dd>.zip` and keeps the newest `BACKUP_EXPORT_RETENTION` (default 7) per project; only files with that name pattern are deleted. A project already exported today is skipped, a file is written as `.partial` and renamed when complete, and a lock file keeps replicas on a shared volume from running at the same time. A failing project is logged by id and skipped. Started from the new `instrumentation.ts` when the Node.js server starts; no new workflow or cron. Documented in Self-hosting → Configuration, `docs/project-backup.md`, `.env.example`, `.env.docker.example` and both compose files. No migration.
- Project backup restore (P2-13, part 2). `POST /api/projects/restore` with the backup zip as the body (optional `?name=`) restores it as a **new** project in the organization of the session; no existing project or data is changed. Needs project.manage (the right that creates projects), and the organization is always the session's, so nobody can restore into an organization where they lack that right. The "New project" page has a "Restore a project backup" ("Projectbackup terugzetten") section. Everything is checked before anything is written: zip paths that leave the archive are refused, the body and the unpacked size are capped at 100 MB and 5000 files, a backup with a newer `schemaVersion` is refused with 422 and a message to upgrade LexiSync, and duplicate keys, unknown languages, broken screenshot links and files that are not PNG, JPEG or WebP are refused. The instance limits apply (`LIMIT_MAX_PROJECTS`, `LIMIT_MAX_KEYS`, `LIMIT_MAX_LANGUAGES`, `LIMIT_MAX_NAMESPACES`, value size). Settings, languages, namespaces, keys and translations are written in one transaction; every value gets revision 1 with origin `restore`, and an approved value is approved at that revision. Screenshots are stored again under the new project; glossary and translation memory go through the P2-11 importers (20 000 rows each). If a later step fails, the new project is deleted again. One audit row `project.backup.restore`. `proxy.ts` no longer runs for this one path, because the proxy buffers at most 10 MB of a request body. No migration.
- Project backup export (P2-13, part 1). `GET /api/projects/:id/backup` downloads the whole project as one zip, and the import and export screen has a "Project backup" ("Projectbackup") section for project managers. The zip holds `manifest.json` (format `lexisync-project-backup`, `schemaVersion` 1, counts, and what is left out), `project.json` (name, description, source and reference language, languages with review setting, namespaces, quality and auto-translate config, style guide, review threshold), `keys.json` (keys with description, max length, tags and screenshot links; translations with value, draft or active, review status, reject reason, origin and stale), `glossary.csv` (the P2-11 glossary CSV), `translation-memory.tmx` (the project's own memory as TMX 1.4) and `screenshots/`. Revision history is not included. Never included: API keys and their hashes, organization keys, machine translation provider keys, webhooks and their secrets, notification targets, members and invitations, two-factor secrets and recovery codes, sessions and sign-in accounts, organization-wide translation memory, comments, tasks, audit log, publish history, import batches, translate jobs and quality issues. Needs project.manage. A project above 100 MB, 5000 files or 100 000 keys is refused with 413. One download writes one audit row (`project.backup.export`). Storage paths and database ids are not in the zip. No migration.
- Translation memory and glossary screen (P2-11, part 3). Project settings links to "Translation memory and glossary" ("Vertaalgeheugen en glossary"). The screen downloads the translation memory as TMX 1.4 and the glossary as CSV or TBX. It uploads a TMX, CSV or TBX file and shows a preview (new, duplicate, conflict, languages left out, warnings) before anything is written. A project manager chooses skip or overwrite and imports; others can preview and export only. English and Dutch. No migration.
- Glossary import and export (P2-11, part 2). A project's glossary can be exported and imported as CSV or TBX. `GET /api/projects/:id/glossary-file?format=csv|tbx` and `GET /api/v1/projects/:id/glossary-file?format=csv|tbx` download it (CSV by default). `POST` the same paths with `{ content, format?, mode: "preview"|"import", conflict: "skip"|"overwrite" }`, or with the raw file and those fields as query parameters; without `format`, a file that starts with `<` is read as TBX. The CSV columns are `sourceTerm`, `languageCode`, `targetTerm`, `kind`, `caseSensitive`, `notes` and `enabled`; a blank language applies to every target language. TBX reads `termEntry`/`langSec`/`termSec` (and TBX-Core `conceptEntry`/`langSet`/`tig`); `administrativeStatus` decides the kind when present (forbidden, deprecated, superseded or obsolete is forbidden, admitted or preferred is preferred, any other value is required). Preview needs read. Import needs project.manage (and, for an API key, source:write). A term matches a stored term when the source term and the language match; it is a duplicate when target, kind, case sensitivity, notes and enabled are the same, else a conflict: skip keeps the stored term, overwrite keeps the last one in the file. A language the project does not have as a target language is reported and left out. The file is refused above 20 MB or 20 000 terms, and TBX with a document type or an entity declaration is refused. One import writes one audit row (`glossary.import`) in the same transaction as the terms. No migration.
- Translation memory import and export (P2-11, part 1). TMX 1.4 can be previewed and imported for one project, and exported again. `GET /api/projects/:id/tmx` and `GET /api/v1/projects/:id/tmx` return this project's memory only (not another project, and not organization-wide entries). `POST` the same paths with `{ content, mode: "preview"|"import", conflict: "skip"|"overwrite" }`, or with the raw TMX and those fields as query parameters. Preview needs read. Import needs project.manage (and, for an API key, source:write). A pair matches an existing row when the normalized source, the normalized target and the two languages match. The same source and languages with a different target is a conflict: skip leaves the stored target, overwrite keeps the last target in the file. Languages in the file are matched to the project's languages (`en_US` is `en-US`); a language the project does not have is reported and left out. The file is refused above 20 MB or 20 000 pairs, and when it contains a document type or an entity declaration. Entities are not expanded. One import writes one audit row (`tm.import`) in the same transaction as the rows. No migration.
- Import, part 4: export (P2-04). The import screen also downloads the project. Choose the format, the languages and the namespaces, "Only approved" ("Alleen goedgekeurd") and zip. Only approved uses the revision named by `approvedRevisionId` for each target language (the same helper as publish); a target that was never approved is left out, and the source language is the current value. The download is at most 20 MB. `GET /api/projects/:id/export` (role `read`). English and Dutch. No migration.
- Import, part 3: the import screen (P2-04). Project settings links to Import a file ("Bestand importeren"). The screen reads the upload, shows the detected format, language and namespace, then the preview (new, changed, equal, conflict). The project manager chooses overwrite ("Overschrijven"), fill empty only ("Alleen lege velden vullen") or skip ("Overslaan"), and whether the rows are stored as active ("Actief") or draft ("Concept"). One import can be undone from the same screen. English and Dutch. No migration.
- Docs: generic OIDC single sign-on (P2-09). The 2.0 release notes and the Docker self-hosting page describe the issuer variables, the verified-email domain map (never owner or admin), and how to turn password sign-in off without locking the instance out (`PASSWORD_LOGIN_DISABLED`, with instance-administrator sign-in and the first account on an empty database as the way back in). No migration.
- CI: optional workflow OIDC e2e (Keycloak) (P2-09). It starts Keycloak, configures a confidential client, and signs in through the authorization-code flow (PKCE). An unverified email is refused and does not open a session. The client secret and the user password are not printed. This workflow is not a required check. No migration.
- Password sign-in can be turned off (P2-09). `PASSWORD_LOGIN_DISABLED=true` hides the password form and refuses password sign-in. Unset, it changes nothing. An instance administrator can still sign in with a password (the sign-in page has "Instance administrator sign-in"), and an empty database can still create the first administrator. Unset the variable to turn password sign-in back on for everyone. API keys are unchanged. English and Dutch. No migration.
- Generic OIDC single sign-on, part 2: account linking and domain mapping (P2-09). A verified email is linked to the account that already has that address. An email the identity provider has not confirmed is refused and is not linked. `OIDC_DOMAIN_MAP` (for example `acme.com:acme:translator`) adds a verified address in that domain to the organization, with that role, when the person is not a member yet. An existing membership is left as it is. Owner and admin are rejected: with either role in the map, single sign-on does not start. English and Dutch. No migration.
- Generic OIDC single sign-on, part 1: discovery and callback (P2-09). `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` turn on a sign-in button (`OIDC_DISPLAY_NAME` optional, `OIDC_SCOPES` defaults to `openid email profile`). The app loads the issuer's discovery document and uses the authorization code flow with PKCE (S256), state and nonce. The id_token is checked for issuer, audience, expiry, nonce and the signature from the discovery JWKS. `none` and symmetric algorithms are rejected. The client secret comes from the environment only and is never logged; tokens are not stored. A subject that is already linked signs in; a new verified email creates an account; an email that already belongs to someone is not linked yet, and an unverified email is refused with a clear message. Two-factor authentication still applies after the callback, and the page you were heading to is kept with the existing returnTo check. English and Dutch. Migration `20261216010000_add_oidc_identity` is additive (table `OidcIdentity`). API keys are unchanged.
- Import, part 2: preview, apply and undo (P2-04). `POST /api/projects/:id/import/preview` compares an upload with the project and labels each row new, changed (the project value is empty), equal, or conflict (the project already has a different value, or the file has two values for one key). `POST /api/projects/:id/import/apply` writes one batch. The strategy is overwrite (replace conflicts), fill_empty (only new rows and empty values) or skip (only new rows). Each written row is stored as draft or active. `POST /api/projects/:id/import/:batchId/undo` puts every value back on the revision it had before that batch, and removes a key or an empty namespace or language that the batch created. The write and the audit row (`project.import`, `project.import.undo`) are one transaction. The role is `keys.write`. Migration `20261215210000_add_import_batch` is additive: tables `ImportBatch` and `ImportBatchEntry`. No existing row is rewritten.
- Import, part 1: upload and detect the format (P2-04). A project manager can send a file to `POST /api/projects/:id/import/parse` (the `keys.write` role: owner, admin, manager, developer). The file is read with the existing format parsers. Format, language and namespace are detected from the name and the contents: JSON (nested or flat), YAML, PO, XLIFF 1.2 and 2.0, Android XML, ARB, Apple `.strings`, `.stringsdict` and `.xcstrings`, CSV, XLSX, or a zip of those files. A zip is checked before it is unpacked: a path may not leave the archive, encryption and Zip64 are refused, and the unpacked size stays within 20 MB. XML with a document type or an entity declaration is refused, including XLIFF, Android XML and stringsdict. A file over 20 MB, or more than 20 000 rows, is refused. Nothing is written yet. No migration.
- Docs: GitHub Action and GitLab CI examples (P2-10). `docs/ci.md` shows a workflow that pulls `locales/{lng}.json` and can open a pull request, and the GitLab include with the same variables. The API key stays in CI secrets. No migration.
- Review per language, part 4: webhook and audit (P2-05). Approving, rejecting, reopening or editing-and-approving a translation writes an audit row (`review.approve`, `review.reject`, `review.reopen`, `review.edit_and_approve`) with the project, key, language and, for a rejection, the reason. The existing `review` webhook is the same event and now includes `reason` (null when there is none). A failed audit row does not undo the review. No migration.
- Review per language, part 3: publish only approved (P2-05). The editor has "Only approved" ("Alleen goedgekeurd") next to Publish. That publish writes the revision named by `approvedRevisionId` for each target language, and leaves out a translation that was never approved. The source language is published as it is today. The usual publish is unchanged and still writes the current value. An unapproved current value does not block this publish. No migration.
- Review per language, part 2: the queue (P2-05). The editor filter "Needs review" ("Te reviewen") shows how many keys are waiting in each language, in the language list and on the progress chip. R still approves with one key. X rejects the focused translation and asks for a reason; the reason is stored on the translation (empty is refused in the editor; the API still accepts a reject without one). Migration `20261215200000_add_review_reason` is additive: one new nullable column `Translation.reviewReason`. No existing row is rewritten.
- Tasks, part 4: My tasks and the editor filter (P2-12). My tasks lists the tasks you may see (every task for an owner, admin or manager; only your own otherwise), with the deadline and progress. Opening a task filters the editor to those keys and shows the same progress. English and Dutch copy. No migration.
- GitLab CI template (P2-10). `ci/gitlab/lexisync.gitlab-ci.yml` runs the `lexisync` CLI for `sync`, `pull` or `publish` with `LEXISYNC_API_URL`, `LEXISYNC_API_KEY` (masked, not printed), `LEXISYNC_PROJECT`, `LEXISYNC_COMMAND`, `LEXISYNC_FORMAT`, `LEXISYNC_PATH` (including `{lng}`), and optional language, namespace, catalog version and CLI version. `LEXISYNC_CLI_VERSION` defaults to `workspace` (the CLI in this repository). No migration.
- Review per language, part 1: the setting (P2-05). Project settings has a "Review required" checkbox per target language (English and Dutch). It is off until you turn it on, so existing projects keep the review status they already have. When it is on, a new or changed value in that language is stored as unreviewed, which the editor shows as needs review ("Te reviewen"). The source language cannot require review. An unchanged value and a human edit in a language without the setting keep their status, including an approval. Migration `20261215190000_add_language_review_required` is additive: one new nullable column `ProjectLanguage.reviewRequired` (null means not required). No existing row is rewritten.
- CI: optional workflow Action e2e (image + Postgres) (P2-10). It builds the app image, seeds a project and an API key, and runs the GitHub Action for a `{lng}` sync and pull round-trip. The API key is masked and is not printed. This workflow is not a required check. No migration.
- GitHub Action (P2-10). `action.yml` runs the `lexisync` CLI for `sync`, `pull` or `publish`, with `format`, `path` (including `{lng}`), project, language and namespace. The API key is masked and is not printed. `cli-version` defaults to `workspace` (the CLI shipped with the action, the same commit); a version such as `1.1.0` installs that release from npm. `create-pr: true` commits the files `pull` wrote and opens a pull request with the workflow token. Nothing is force-pushed. No migration.
- Tasks, part 3: a notification when a task is assigned (P2-12). Event type `task_assigned` in the same preference matrix as the other events (in the app and email, on unless the user switches it off), with English and Dutch copy. The assignee is told, with a link to the task in the editor; assigning a task to yourself sends nothing. It is personal, so it is not posted to Slack or Teams. No migration.
- Two-factor authentication, part 5: an owner or admin can reset someone else's (P2-08). In Settings > Members, reset clears the authenticator secret and the recovery codes. You cannot reset your own. The clear and the audit row (`auth.totp.reset`) are written in one transaction, so a failed audit leaves two-factor authentication on. English and Dutch. No migration.
- Tasks, part 2: the API and roles (P2-12). Owners, admins and managers (`tasks.manage`) create a task and see every task; everyone else sees only tasks assigned to them, and the assignee can close their own. An assignee must be allowed to do that work in that language. Progress is the share of keys translated (a non-empty value) or reviewed (the editor's reviewed status). Dashboard: GET/POST `/api/projects/:id/tasks`, GET `/api/projects/:id/tasks/:taskId`, POST `.../close`, GET `/api/tasks`. The same routes under `/api/v1` follow the key scopes: creating and closing any task needs `source:write` and `tasks.manage`; the assignee's key closes their own task only when that key may do the work; a key with no user sees no tasks. No migration.
- Two-factor authentication, part 4: an organization can require it (P2-08). Owners and admins turn on “Require two-factor authentication” in Settings. A member who has not set it up is sent to that page and told to set it up; the setup page itself stays open, and so do API keys. The change and its audit row are written in one transaction. English and Dutch. No migration.
- File formats, part 5 (P2-03). `lexisync sync -f ./locales/{lng}.json` and `lexisync pull --format … -o ./locales/{lng}.json` read and write every language. The language code replaces `{lng}` (once) in the path. `-l` still limits the command to that language; without `-l` the pattern is not limited to `en`. `csv`, `xlsx` and `xcstrings` stay one file, so `{lng}` is not used for those. No migration.
- File formats, part 4 (P2-03). `lexisync sync` and `lexisync pull` take `--format` (json-nested, yaml, po, xliff-1.2, xliff-2.0, android-xml, arb, strings, stringsdict, xcstrings, csv, xlsx). Sync uploads the file; the server parses it and returns warnings. Pull downloads `GET /api/v1/projects/{id}/download?format=` and writes the file. `format=nested` and `format=flat` stay the JSON catalog. Any other format returns `files[]` (XLSX is base64) and warnings, so nothing supported is dropped quietly. Download checks the API key's read scope and the role of the member who created it (`lib/authz`). `--strict-plurals` still prints the existing plural summary. No migration.
- Two-factor authentication, part 3: the sign-in step (P2-08). After a correct password or a successful OAuth login, a user who turned on two-factor authentication enters a code from the authenticator app or a recovery code before a session is created. A recovery code works once. The code is never logged. Attempts are limited to 5 per 15 minutes per IP and user. The page you were heading to is kept with the existing returnTo check (only a same-origin path). An API key does not ask for a code. English and Dutch. No migration.
- Two-factor authentication, part 2: turn it on (P2-08). Settings shows a QR code and the secret for an authenticator app. A verification code turns it on and shows 10 recovery codes once; only the hashes are stored. Turning it off needs a current code or a recovery code. Code attempts are limited to 5 per 15 minutes per IP and user. English and Dutch. The QR is drawn with `qrcode` 1.5.4 (MIT, pure JavaScript, no native addons; `npm audit` reports no vulnerabilities). No migration.
- Tasks, part 1: the model (P2-12). A task is a set of keys in one language, to translate or to review, assigned to one member, with a deadline. New tables `Task` and `TaskKey`. The rules for a valid task, who may be the assignee, and when a key counts as done (a translation with a value; a review when the editor would call the row reviewed) live in `lib/tasks.ts`. Migration `20261215180000_add_tasks` is additive (two new tables). Creating tasks, the screens and the notification follow.
- Dutch copy for the "check glossary term" quality issue (DEV-30 follow-up). The quality panel showed the English text because its own strings come from the published catalog, which is data and not in the repo. The message now lives in the bundled `editor` copy (English and Dutch, key `qualityIssue.glossary_inflection`): "Controleer glossaryterm: ..." in Dutch, matching the existing "Glossary" / "Glossaryterm" wording in the editor. No migration.
- Machine translation with an inflected glossary term gets a review flag instead of being rejected (DEV-30, P2-06 follow-up). When a DeepL or Google result fails the glossary check only because a required term appears in another form or case (for example "Afrekening" or "afrekenen" for "Afrekenen"), it is no longer passed to the next provider or quarantined. It is saved, and an open quality issue "Check glossary term" ("Controleer glossaryterm" in Dutch) shows in the quality panel and the editor "issues" filter. A later clean translation resolves it. "Inflection" is deliberately narrow: same word in another case, or the term's stem (all but its last 2 letters, 3 for terms of 10+ letters) with at most 3 more letters; terms under 5 letters match only in another case; every word of a multi-word term must match, side by side. A missing term, a forbidden term, a dropped placeholder or broken ICU stay hard failures that are never saved. No migration.
- Two-factor authentication, part 1: model and codes (P2-08). A TOTP secret is encrypted with the existing secrets helper before it is stored. Ten recovery codes are stored only as SHA-256 hashes. An organization can require two-factor authentication; the setting is off until a later part turns the screen on. Nothing can be enrolled or checked at login yet. Migration `20261215170000_add_totp` is additive: nullable columns on User, `Organization.requireTwoFactor` (default false), and table `TotpRecoveryCode`. No existing row is rewritten.
- Platform admin can store a DeepL key and a Google Translate key (P2-06, part 4). The key is encrypted, write-only, and the screen shows the last 4 characters. Only an owner or admin can set or change a key. The project auto-translate policy has an order control (up, down, add, remove) in English and Dutch. No migration.
- Notifications, part 5: Slack and Microsoft Teams webhooks (P2-07). Settings > Slack and Teams (owners and admins only): connect an incoming webhook per channel, choose which organization events it receives (review queue over the limit and failed publishes by default; finished translate jobs on request; invitations and @mentions are personal and are never posted), enable or disable it, send a test message, remove it. Messages are formatted as a Slack Block Kit section with a button and as a Teams Adaptive Card, in the language of the admin who connected it, with a link to the project. The webhook URL is a secret: stored encrypted (AES-GCM, ENCRYPTION_KEY or SESSION_SECRET), write-only (the API and UI only show the host), never logged, never part of an error or an audit line. SSRF guard (lib/safe-webhook.ts): https only on the default port, no credentials or IP literals, host must be hooks.slack.com (/services/) for Slack, or *.webhook.office.com, outlook.office.com/webhook, *.logic.azure.com or *.environment.api.powerplatform.com for Teams; at send time the name is resolved and every address must be public (private, loopback, link-local, CGNAT, metadata 169.254.169.254, multicast, reserved and IPv6 equivalents, including IPv4-mapped, NAT64 and 6to4, are refused) and the connection is made to exactly the checked address (no DNS rebinding); redirects are never followed; 8 second timeout; 30 KB request limit; the response body is not read; at most 10 targets per organization. New API: GET/POST /api/org/notification-targets, PATCH/DELETE /api/org/notification-targets/:id, POST /api/org/notification-targets/:id/test (audited as org.notification_target.*). An event is sent once per target (per project for the review queue, per job, per publication). Migration 20261215160000_add_notification_targets is additive: two new tables (NotificationTarget, NotificationTargetDelivery), no existing table changes. Project webhooks (lib/webhooks.ts) are unchanged. This completes P2-07.
- Translation Assist shows one suggestion per provider in the project order, labelled with the provider name (DeepL, Google Translate, OpenAI) in English and Dutch (P2-06, part 3). A provider that fails is skipped. The response never includes an API key. Nothing is saved. No migration.
- Batch and auto-translate follow the project's provider order (P2-06, part 2). The order is `providerOrder` on the existing auto-translate policy, or the primary provider then its fallbacks. A result that drops a placeholder, breaks ICU, or violates the glossary is not saved; the next provider is tried. DeepL receives a DeepL glossary. A transient failure of every provider is retried; a broken result is not. No migration.
- DeepL and Google Translate clients (P2-06, part 1). Both sit behind the existing translation-provider interface, next to the OpenAI-compatible provider. DeepL uploads a glossary built from the project terms for that call. Google has no glossary API for an API key, so required and preferred terms are protected and restored. A shared check reports an empty result, a placeholder mismatch, broken ICU, or a glossary violation. Provider errors are redacted. Key storage encrypts the secret on the existing platform-settings row (no migration); a status read shows only the last 4 characters. Tests mock HTTP. No real API keys.
- Notifications, part 4b: review queue (P2-07). When the number of unreviewed translations in a project's target languages (empty values and the reference language do not count) reaches the project's limit, everyone who may review (owners, admins, managers, reviewers) gets a notification, at most once per project per 24 hours. The limit is set per project in Project settings (whole number 1 to 100000; empty = the default, 25) and through PATCH /api/v1/projects/:id `reviewQueueThreshold` (also returned by GET); EN/NL copy. It is checked after a changed target-language write and when a translate job ends, at most once per 10 minutes per project and process (it counts rows). Writes made inside a caller's own transaction (sync, import) are not checked themselves; the next write or job end is. Migration 20261215150000_add_review_queue_threshold is additive: one new nullable column Project.reviewQueueThreshold, no backfill.
- File formats, part 3 (P2-03). `lib/formats` also parses and serializes Apple `.strings`, `.stringsdict` and `.xcstrings`, plus CSV and XLSX. Plurals in stringsdict, xcstrings and the suffix keys in `.strings` use the same i18next suffixes. A line comment, a plist value that is not a string or plural, an xcstrings substitution, an extra spreadsheet sheet or column produces a warning that includes the text. XLSX uses `xlvane` 1.3.4 (MIT, pure JavaScript, one dependency `fflate`, no native addons; `npm audit` reports no vulnerabilities). No migration.
- Notifications, part 4a: events (P2-07). Four of the five events now create notifications. Invitation: someone who already has an account gets an in-app notice (no email: the invitation mail has the link; the notice has none, because the token is stored only as a hash) that stays visible in every organization. @mention: a comment that contains @name or @address notifies that member (a bare name must match exactly one member's address; the author is never notified; once per comment). Finished translate job: the person who started it from the dashboard or a bulk action is told when it is completed, partial or failed (jobs from the API or MCP have no known starter and notify nobody). Failed publish: the person who started it and the organization's owners and admins are told, once per publication. Everything goes through notify(), so the preferences apply; notify() gained `channels` and `dedupe` options. Migration 20261215140000_add_job_creator is additive: one new nullable column TranslateJob.createdById, no backfill. The review-queue event follows in part 4b.
- File formats, part 2 (P2-03). `lib/formats` also parses and serializes XLIFF 1.2, XLIFF 2.0, Android XML and Flutter ARB. Plural groups become the same i18next suffixes as in part 1 (`items_one`, `items_other`, and the other CLDR categories). Alternate translations, string arrays, markup and ARB metadata the catalog cannot store produce a warning that includes the text. New dependency: `fast-xml-parser` 5.12.1 (MIT, pure JavaScript, no native addons; `npm audit` reports no vulnerabilities). No migration.
- File formats, part 1 (P2-03). `lib/formats` parses and serializes JSON (nested and flat), YAML and Gettext PO. Parsing returns translation entries and warnings. Plural forms become i18next suffixes (`_one`, `_few`, `_many`, `_other`, and the other CLDR categories). A construct the format cannot store (a fuzzy or obsolete PO entry, a JSON array, a comment JSON cannot keep, a plural form with no category) produces a warning that includes the text. Round-trip fixtures live in `lib/formats/fixtures`. New dependency: `yaml` 2.9.1 (ISC, pure JavaScript, no native addons). No migration.
- Missing CLDR plural forms. i18next 27 falls back to the same language's `_other` key when a form such as Polish `many` is absent. The shared helper `lexisync/plurals` lists the missing categories from `Intl.PluralRules`. The editor shows a non-blocking badge on that language cell (English "Missing: many", Dutch "Ontbreekt: many") and a count of those cells in the grid header. `lexisync sync` and `lexisync pull` print a per-language summary and exit 1 for those gaps only with `--strict-plurals`. No migration.
- Notifications, part 3: preferences (P2-07). Settings > Notifications: a table with one checkbox per event type (invitations, @mentions, review queue, finished jobs, failed publishes) and channel (in the app, email); a change is saved at once and rolled back when saving fails; it says when email is not set up. Per user, for every organization. New API: GET/PUT /api/account/notification-preferences. The event types and the preference matrix moved to the browser-safe lib/notification-types.ts (re-exported by lib/notifications.ts). EN/NL copy; axe in the unit test and in the existing settings browser test. No migration.
- Notifications, part 2: the bell (P2-07). A bell in the top bar shows the number of unread notifications and opens a list of the latest ones in the user's language, with a link to where it happened; items can be marked read one by one or all at once. It polls once a minute while the tab is visible. New API: GET /api/notifications (own notifications in the current organization) and POST /api/notifications ({action: 'read', ids} or {action: 'read_all'}). EN/NL copy in the auth namespace; axe checks in unit tests (jsdom) and in the browser test (open panel, under the enforcing CSP). No migration; nothing creates notifications yet (event wiring follows).
- Notifications, part 1: model and service (P2-07). New tables Notification (the in-app bell) and NotificationPreference (a per-user override per event type and channel; the default is on). lib/notifications.ts: notify() writes the in-app row and sends the email through the existing mailer per recipient, in the recipient's language, unless that type and channel is switched off, and never throws. Event types: invite, mention, review_queue, job_done, publish_failed; channels: in_app, email. EN/NL copy in the auth namespace. Migration 20261215130000_add_notifications is additive (two new tables). The bell, the settings page and the events follow in later PRs.
- Browser axe checks for the editor dialogs the page pass could not open (screenshot view, glossary quick add, propagate offer, save conflict, bulk bar). Each check creates its own project (English and German, namespace `axe-dialogs`) and deletes it afterwards, so the UX Review Demo seed is not written. `e2e/tests/a11y-dialogs.spec.ts` fails on any serious or critical violation. Chromium only. The bulk bar tag field placeholder moved from the default gray-400 to slate-600 so that check can pass (about 2.5:1 before). No migration.
- Read-only languages in the editor grid (P2-02, part 4). A translator or reviewer only gets the editor in the languages they are assigned; other rows show a read-only badge, are announced as read-only and do not open the editor or the review shortcut. The server checks stay in force. No migration.
- Organization API keys in Settings (`/settings/api-keys`). Every member can read the list (name, scopes, created, last used, creator), including project keys. A key with no creator — the organization secret, the public key, and credentials from before creators were stored — is marked “rotate recommended”. Managers and developers can create a key (capped by their role) and rotate or revoke only keys they created. Owners and admins can also rotate or revoke keys created by someone else, keys with no creator, and the organization secret and public key. Viewers, reviewers and translators see no management actions. The secret is shown once. The audit row for a rotate or revoke is written in the same database transaction as the key change. `lexisync init` points at this page when an existing organization does not return a key. English and Dutch copy. No migration.
- Roles enforced in the API and MCP (P2-02, part 3). /api/v1, /api/translations, /api/sync and the MCP tools (set translation, publish) now check what the member behind the API key may do, on top of its scopes: translating per language, making keys and source text only with keys.write, publishing, project settings (languages, webhooks, delete) with source:write and project.manage, review with review rights, jobs and language-less bulk calls only for the unrestricted roles. Before, any write scope allowed any write, such as deleting a project with a translation-only key. Test: every route with a key made by every role (app/api/v1/api-roles.test.ts). The organization legacy key and credentials without a creator behave as before. No migration.
- Roles enforced in the dashboard routes (P2-02, part 2). Every dashboard route now checks the member's role (403 otherwise): translations and reviews also per assigned language, jobs for every language only for the unrestricted roles, project settings/languages/glossary/quality/webhooks need project.manage, organization name and key rotation org.manage, deleting the organization org.delete (it was open to every member), API credentials apikeys.manage. Routes that take a session or an API key (catalog, history, publish, insights) now check the scope of a key too, which they did not before: a read-only key could save translations through /api/catalog. An API credential never does more than the member who created it (scopes are cut to the creator's role at every call; creating a key with more is refused). Test: every guarded route as every role (app/api/roles-matrix.test.ts). /api/v1, /api/translations, /api/sync and MCP follow in the next PR; the grid shows read-only languages after that. No migration.
- Roles and languages (P2-02, part 1: model and screens; enforcement follows in later PRs). Seven roles: owner, admin, manager, developer, translator, reviewer, viewer. Translators and reviewers get a list of languages (invite form and per-member editor in Settings > Members, EN/NL). New role matrix in lib/permissions.ts (tested role x action, language scoping, API-key scope cap) and docs/roles-and-permissions.md (a test keeps the doc and the code identical). The old role `member` is read as manager until its data migration. Migration `20261215110000_add_member_languages` is additive (column `languages` on Membership and Invitation). The default role of a new invitation is now viewer.
- Settings > Members and the invitation page (P2-01, part 2). Owners and admins see the members (name, email, role, last active), invite by email with a role (the single-use link is shown for copying, also when it was mailed), change roles, remove members (with a confirmation) and revoke pending invitations. The page /invite?token=... lets an invitee create an account, or sign in and come back to the invitation through returnTo, and accept; signed in with another account, it says so. English and Dutch copy in the bundled auth namespace (the copy test covers both new files). Browser tests: e2e/tests/members.spec.ts, and axe checks on the members panel and every state of the invite page.
- Team invitations and member management, API and data model (P2-01, part 1; the Settings screen follows). Owners and admins invite by email with a role: a single-use link, valid 7 days, mailed when SMTP is configured and returned for copying otherwise; accepted with the invited address, or by creating a local account from the link. Roles can be changed and members removed; the last owner cannot be removed or demoted; removing a member revokes the API credentials they created and ends their sessions for that organization. Audit log lines for every change. New: `/api/org/members*`, `/api/v1/members` and `/api/v1/invitations/{id}` (organization secret key only), `LIMIT_MAX_MEMBERS`. Migration `20261215100000_add_invitations` is additive (table `Invitation`, nullable column `ApiCredential.createdById`). See docs/team-members.md.
- Browser CI: axe on every editor right-panel tab and dialog (add key, shortcut help, view settings), and a long-task budget (< 200 ms) while scrolling and typing on 10k x 10 (P1-01, automatable part).
- Content-Security-Policy enforcing, with nonces (P1-08). The policy was report-only; it is now
  enforced with a nonce per request (proxy.ts, lib/csp.ts) and 'strict-dynamic', with no
  'unsafe-inline' for scripts. Pages are rendered per request so every script carries the nonce.
  The browser may now connect to the app and, when configured, the NEXT_PUBLIC_APP_URL and
  NEXT_PUBLIC_CDN_URL origins only: the entries for ai-gateway.vercel.sh, api.openai.com,
  *.openai.azure.com, *.s3.amazonaws.com and *.blob.vercel-storage.com are gone, because the app
  calls those servers from the server side (left in place in P1-02, decided here). HSTS is only sent
  on https requests; X-Frame-Options DENY and frame-ancestors 'none' stay (nothing is embedded).
  The e2e suite fails on any CSP violation in the browser console, and e2e/tests/csp.spec.ts checks
  the headers. See docs/security-headers.md.
- First-admin e2e scenario (P1-04 follow-up). A second app instance on an empty database runs the
  bootstrap form on /login ('Create platform admin'): the new account is signed in and is a platform
  admin, registration is closed afterwards, and the account can sign in again. The e2e config
  starts that instance when E2E_EMPTY_DATABASE_URL is set (CI creates the database). The core-flow
  language picker now types the code on every retry, which fixes a WebKit flake where the dropdown
  never opened.
- Accessibility and performance gates in the browser CI (P1-05). New e2e specs `e2e/tests/a11y.spec.ts`
  (axe-core, WCAG 2.x A/AA including colour contrast, on the dashboard, the editor, project
  settings, account settings and the platform admin; fails on any serious or critical violation) and
  `e2e/tests/perf.spec.ts` (the editor on a 10,000 keys x 10 languages project must be usable within
  3 s, and ArrowDown, keydown to next paint, must have p95 below 100 ms locally and 250 ms on CI).
  `e2e/seed-perf.mjs` seeds that project in the CI job. The Mailpit service image in the e2e job
  is now pinned to v1.35.1 by digest instead of `latest`.
- E2E scenarios for the core flow and project navigation (P1-04), on Chromium and WebKit.
  `e2e/tests/core-flow.spec.ts` checks that bootstrap is closed, then creates a project and a
  language, adds a key with Alt+N, translates, saves and publishes, and checks that the CDN URL
  returns the new values. `e2e/tests/navigation.spec.ts` checks the breadcrumb tabs (each renders
  its own view, no "Meer" button), the key search in the namespace column, the active Projects
  menu and the per-project sidebar links, the redirects of old `?tab=`/`?view=` URLs, that no
  "Vercel" appears in the DOM, and the 308 from `/docs` to lexisync.app. The e2e server now uses
  the self-host CDN defaults (files on the local filesystem), so published catalogs are served.
  The shared sign-in helper gives each sign-in its own client IP, so the suite stays under the
  login rate limit (10 per 15 minutes per IP and email).

- Password-reset e2e scenario (P1-06). `e2e/tests/password-reset.spec.ts` runs on Chromium and
  WebKit. It creates its own user, requests a reset link on `/forgot-password`, and reads the link
  from a Mailpit test mailbox (no real SMTP). It checks that the new password works, the old
  password and sessions from before the reset do not, and the link works only once. The e2e CI job
  starts Mailpit as a service.

### Security
- Login returnTo open redirect fixed. After login (password and OAuth) only a same-origin relative path is followed; absolute URLs, schemes, "//host", backslashes and control characters fall back to /dashboard (lib/safe-return-to.ts, unit tests, browser test e2e/tests/login-returnto.spec.ts). The CLI authorize flow now passes a relative path.

### Changed
- Plural fallback with i18next 27. When the CLDR form is missing, `t()` uses that language's `_other` key before the fallback language. A Polish `many` that is still a draft now shows the Polish `other` string (`5 produktu`) instead of the English fallback (`5 items`). `createLexiSyncI18n` still sets `fallbackLng` to the source language; i18next 27 no longer defaults it to `dev`.
- Upgrade test (1.1.0 to this build): a legacy `member` seeded on 1.1.0 must be a `manager` after the upgrade and after a restore, and the owner must be unchanged; the 2.0 notes list the member to manager mapping as a behaviour change (snapshot first, record role counts before and after) and that keys with no creator stay scope-only.
- The legacy role "member" is migrated to "manager" (P2-02, last part): existing memberships and invitations with role member become manager (same rights), and new invitations default to manager. Data-changing migration 20261215120000_member_role_to_manager; the code keeps reading a stray "member" as manager.
- Colour contrast in the editor (P1-01): hints and empty-state text in the Context tab, Assist tab, screenshots section and shortcut help moved from slate-400 to slate-600 (axe found 2.56:1, needs 4.5:1).
- Colour contrast on the sign-in pages (P1-05). On `/login`, `/forgot-password` and `/reset-password` the
  primary buttons and the logo badge use sky-700 instead of sky-500 (white text 2.8:1 to 5.9:1), and
  the small muted notes use slate-400 instead of slate-500 on the dark background. The axe check in the
  browser CI now also covers these three pages.
- Colour contrast and accessible names (P1-05, groundwork for the axe check in CI). The accent colour is
  a little darker (`--lx-accent` #0284c7 to #0369a1), sky-600 text and buttons moved to sky-700, and
  muted text on the sand background and in the empty-value placeholder moved from slate-400/500 to
  slate-600 on the dashboard, project settings, platform admin and editor. This brings these pages to
  WCAG AA contrast. The per-language progress buttons in the editor header now start their
  accessible name with the visible percentage ("45%: show untranslated keys in de").
- Upgrade test always reports (for making it a required check). The `upgrade-test` workflow no longer
  filters PRs and pushes by path, so the check "Upgrade from 1.1.0 + backup restore" always runs and
  reports. The path check now happens inside the job: the image build and `scripts/upgrade-test.sh`
  run only when `prisma/`, `Dockerfile`, `docker/` or the upgrade test changed. Otherwise the job
  reports success without them. Nightly and on-demand runs always run the test.

### Added
- Stored user language (follow-up to the auth i18n change). New nullable `User.locale`, set by
  the language switcher when the user is signed in (`PUT /api/account/locale`). The password
  reset email uses `User.locale`, then the `lexisync.lng` cookie, then `Accept-Language`, then
  English. The forgot-password response keeps using the cookie, then `Accept-Language`, then
  English, so it cannot reveal whether an account exists. Migration
  `20261215000000_add_user_locale` is additive and nullable; existing users stay unset.
- Upgrade + backup test in CI (P1-10). `scripts/upgrade-test.sh` starts `ghcr.io/sanderpost/lexisync:1.1.0`
  on an empty Postgres and seeds it through the API (admin, project, translations, published version,
  API keys). It takes a `pg_dump` and a copy of the CDN volume, then starts the new image on the same
  database and volume. It checks that the migrations succeed, `/api/health` and login return 200, the
  published CDN file is byte-identical, and the API keys created on 1.1.0 still authenticate (200).
  It also restores the backup into an empty database and repeats the checks. The workflow
  `upgrade-test.yml` runs it on changes to `prisma/`, `Dockerfile` or `docker/`, and nightly.

- Playwright e2e base in CI (P1-03). `@playwright/test` and `e2e/`: a production build
  (Next standalone) served over local HTTPS, against a Postgres database seeded with
  `scripts/seed-ux-review.mjs`. Runs on Chromium and WebKit; traces, screenshots and the HTML
  report are uploaded when a test fails. New workflow `.github/workflows/e2e.yml` and
  `npm run test:e2e`. The first suite is a smoke test (health, login page, sign in, wrong
  password, anonymous redirect).

### Security
- **Auth hardening (P1-09).**
  - Login and registration are limited to 10 attempts per 15 minutes per client IP + email
    address; further attempts get `429 rate_limited` with a `Retry-After` header.
  - Registration after the first admin was already closed by default and can be opened with
    `ALLOW_PUBLIC_SIGNUP=true` (unchanged; now covered by tests).
  - The session cookie was already `HttpOnly`, `SameSite=Lax`, and `Secure` in production
    (not on local `http` development). Every login, OAuth callback and registration now
    starts a fresh session with a new `sessionId` instead of continuing the previous cookie.
  - **API keys are stored hashed only** (SHA-256, `sha256$…`): legacy org secret, public key
    and scoped credentials. Lookups hash the presented key, so existing keys keep working.
    A short preview (`sk_abc…wxyz`) is stored for the key lists. Migration
    `20261214000000_hash_api_keys` adds the preview columns and hashes existing keys; it
    cannot be reversed, so take a database snapshot before upgrading. Keys are shown in full
    only once, when they are created or rotated: `GET /api/org/keys` and `GET /api/org` now
    return previews, and `POST /api/organizations` returns `null` keys when it reuses an
    existing organization.

### Added
- Multi-replica safety (P1-07). `RATE_LIMIT_STORE=memory|postgres` (default `memory`) and
  `PRESENCE_STORE=memory|postgres` (default `memory`). With `postgres`, rate limits and editor
  presence are shared by all app replicas through the new `RateLimitBucket` and `PresenceEntry`
  tables. `rateLimit()` is now async and is the shared limiter for every limit. If the database
  call fails, the replica counts in its own memory and logs the error. Migration
  `20261214200000_add_replica_stores` is additive. `docker-compose.replica-test.yml` and
  `scripts/replica-test.sh` check two replicas; a CI job runs them. The self-hosting docs have a
  new **Scaling** page.
  The login/registration limits from P1-09 use the same limiter, so with `postgres` the
  10-per-15-minutes limit per IP + email also applies across all replicas. The 2-replica test
  checks this for login and registration.
- Password reset (P1-06). Optional `SMTP_URL` + `SMTP_FROM`: when both are set, `/login`
  shows **Wachtwoord vergeten?**, and `/forgot-password` emails a single-use reset link that
  is valid for 60 minutes. The response is always the same, so it does not reveal whether an
  account exists. Without SMTP, a platform admin creates a copyable reset link in
  **Platform admin → Accounts → Resetlink**. Only the SHA-256 of a token is stored. At most
  5 requests per hour are accepted per email address and per IP (counted in the database).
  A reset logs out all sessions of that user. Requests, admin links and completed resets are
  written to the audit log. New dependency: `nodemailer`. Migration
  `20261214100000_add_password_reset` is additive (`User.sessionsValidAfter`,
  `PasswordResetToken`, `PasswordResetAttempt`).

### Fixed
- `next build --webpack` type-check: the password-reset request route exported a helper (`storedLangCookie`), which Next.js rejects in route files. It now lives in `lib/auth-i18n`, and a unit test fails when any route file exports something other than HTTP methods or route segment config.
- CLI `lexisync init`: when the server reuses an existing organization it returns `null` keys
  (keys are stored hashed and cannot be shown again). `init` no longer stores `null` over a
  previously saved key. It prints "Organization exists, key not retrievable; create/rotate one
  at <server>/settings/api-keys or pass --api-key <key>." and exits with code 1, unless the new
  `--api-key <key>` option is given; then it stores that key and exits with code 0.

### Changed
- **AI gateway and vendor remnants removed (P1-02).** The admin AI settings no longer mention
  `AI_GATEWAY_API_KEY`, and UI copy no longer says "gateway"; `no-vendor-copy.test.ts` now fails on
  "Vercel" or "gateway" in UI copy and locale bundles. The provider adapter moved from
  `lib/i18n-intelligence/providers/ai-gateway.ts` to `providers/openai-compatible.ts` (the stored
  provider id stays `ai-gateway` for existing job rows and provenance). Docs outside the self-hosting
  section no longer name Vercel Blob; it stays documented there as an optional CDN storage driver.
- `lexisync-mcp` 1.0.1: publish via trusted publishing (OIDC, `release.yml`). No code changes.
- Release workflow: `lexisync-mcp` is published again by `release.yml`. A `v*` tag publishes it
  only when its npm version equals the tag (it is versioned separately); otherwise it is skipped.
  `workflow_dispatch` gets a `packages` input (`all`, `lexisync`, `lexisync-react`, `lexisync-mcp`)
  to publish a single package from `main`, and a `confirm` input that must be `publish`. Every npm
  publish skips a package whose exact version is already on npm.
- **Prisma 7** (`prisma` / `@prisma/client` 6.19 → 7.10). The app now connects through the
  `pg` driver adapter (`@prisma/adapter-pg`); the client is generated to `generated/prisma`
  (git-ignored). Connection settings move from `schema.prisma` to `prisma.config.ts` (CLI and
  migrations: `POSTGRES_URL_NON_POOLING`, else `POSTGRES_PRISMA_URL`, else `DATABASE_URL`) and
  `lib/prisma.ts` (runtime: `POSTGRES_PRISMA_URL`, else `DATABASE_URL`). Same environment
  variables as before; no schema or migration changes. The image still runs
  `prisma migrate deploy` on start. Development needs Node ≥ 22.18 (the seed scripts import the
  generated TypeScript client directly). Note: node-pg validates TLS certificates strictly; a
  `sslmode=require` URL against a server with a self-signed certificate now fails instead of
  connecting unverified.
- Dependency updates: Next.js 16.5, `openai` 7.71, `@vercel/functions` 3.12, `lucide-react` 1.88,
  GitHub Actions majors (`setup-node` v7, `build-push-action` v7, `login-action` v4,
  `metadata-action` v6). `@vercel/blob` stays at 2.4.0 (2.9.0 pulls a `zod` affected by
  GHSA-mrhx-c7xc-m3w5).
- Docs (P1-11, P1-12): the README shows a screenshot of the translation editor;
  `docs/mcp.md` lists all 11 MCP tools and the required `mcp` scope;
  `docs/editor-v2-release-readiness.md` marks the flag flip (#89) and legacy removal (#94)
  as done; new draft `docs/release-2.0-notes.md` with the breaking changes and upgrade steps
  for 2.0.

- Auth pages and reset emails use the app's i18n (PO condition on P1-06/P1-09). `/login`,
  `/forgot-password` and `/reset-password` read the bundled `auth` namespace (English source,
  Dutch translation) and follow the user's language, like the editor. The reset pages were
  hardcoded Dutch and the "Forgot password?" link on `/login` had a Dutch default; both now
  follow the language. `/forgot-password` and `/reset-password` get the language switcher.
  Login errors are shown as translated messages for the server's error codes instead of raw
  codes or server text. The reset email and the forgot-password response use the stored
  language choice (the `lexisync.lng` cookie set by the language switcher), then
  `Accept-Language`, then English. A test fails when an auth key is missing in EN or NL.

### Deprecated
- `AI_GATEWAY_API_KEY` and `AI_GATEWAY_BASE_URL` still work as aliases of `OPENAI_API_KEY` and
  `OPENAI_BASE_URL`, but each logs a deprecation warning the first time it is used. Switch to the
  `OPENAI_*` names.

## [1.1.0] - 2026-12-06

Minor release: the new **translation editor (Editor v2)** replaces the old catalog editor, drafts
stay out of the CDN, and the leftover AI pricing/budget code is removed. The npm packages
`lexisync` and `lexisync-react` are released as 1.1.0 together with the image (`lexisync-mcp` stays
at 1.0.0: it has no code changes since 1.0.0).

### Upgrading

- **Back up the database first.** Migration `20261203000000_remove_ai_pricing` permanently drops
  AI cost history: the `AiUsageLedger` table and the cost/budget columns on `Organization`
  (`aiBudgetMonthlyCents`, `aiBudgetPerRunCents`), `TranslateJob` (`costCentsEstimated`,
  `costCentsActual`, `budgetRunCents`) and `TranslateJobItem` (`costCents`). The platform setting
  `ai.pricing` becomes `ai.settings` (token rates are dropped, model/base URL/toggle/limits and
  the BYOK key are kept). All other new migrations are additive.
- New migrations, applied automatically by `prisma migrate deploy` when the container starts:
  `20261203000000_remove_ai_pricing`, `20261204000000_add_key_metadata`,
  `20261205000000_tm_trigram_index` (enables `pg_trgm` when the database user is allowed to;
  otherwise fuzzy translation-memory matches are simply hidden),
  `20261206000000_add_key_comments`, `20261206100000_add_screenshots`,
  `20261206200000_translation_updated_at_index`.
- **Drafts are no longer published to the CDN.** Values with `contentStatus = draft` are omitted
  from published versions and from the working-copy output, so the i18next fallback applies.
  Catalogs without drafts are byte-identical to 1.0.0.
- **AI cost fields are removed**: `costCentsActual`, `costCentsEstimated`, `budgetRunCents` in the
  jobs API, `POST /api/internal/ai-cost-probe`, and the `AI_BUDGET_*` / `AI_*_USD_PER_MTOK`
  environment variables (they are ignored). `/api/admin/ai-pricing` is now
  `/api/admin/ai-settings`.
- **`/docs` is no longer served by the app**; it redirects (308) to
  [lexisync.app](https://lexisync.app).
- `NEXT_PUBLIC_EDITOR_V2` is no longer read; Editor v2 is always on.
- Pin the image without a `v` prefix: `ghcr.io/sanderpost/lexisync:1.1.0` (also `1.1` and `latest`).

### Added
- **Editor v2**, a new translation editor (ED-1 to ED-28), now the only editor:
  - Three-pane layout with resizable, persisted panes; a dense, virtualised grid with one row per
    language that stays fast on 10,000 keys × 10 languages; CodeMirror cell editor with
    placeholder chips, character counter and live checks (ED-1, ED-2, ED-4).
  - Keyboard model with a shortcut registry, help overlay and command palette (ED-3); view
    settings and presets (ED-5); status filters, sidebar counts and progress chips (ED-6).
  - Key metadata: description, max length and tags per key (ED-7; migration
    `20261204000000_add_key_metadata`, not part of the CDN payload).
  - Conflict-safe autosave and undo (ED-8).
  - Assist panel: translation memory with fuzzy matching (`pg_trgm`), glossary matches, and a
    single-key AI suggestion (ED-9, ED-10); selection, bulk bar and AI batch on a selection
    (ED-11); duplicate-source detection and propagate (ED-12); glossary underline, cell
    warnings and quick add (ED-13).
  - Plural forms per CLDR category (suffix keys) and gender variants with ICU highlighting and
    validation (ED-14, ED-15).
  - Context panel with the other languages, history with diff and restore, and stale-source diff
    (ED-16); add key from the toolbar or with Alt+N (ED-21); project route tabs, search in the
    sidebar and app sidebar project navigation (ED-22 to ED-24); storage-neutral UI copy (ED-25).
  - Editor UI available in English and Dutch through the app's language switcher (ED-28).
  - Editor guide in the docs at lexisync.app.
- Database index `Translation_updatedAt_id_idx` on `Translation(updatedAt, id)` for the
  Editor v2 live-updates poll (`GET /api/catalog/changes`). Additive migration
  `20261206200000_translation_updated_at_index` (one index, no data change); take a database
  snapshot before `prisma migrate deploy`. On 400k translations the steady-state poll drops
  from ~22 ms (parallel sequential scan) to ~0.2 ms (index scan).
- Comments (Editor v2, ED-26): authors can edit and delete their own comments; organisation
  owners and admins can delete any comment (membership role `owner` | `admin` | `member`).
  Deletion is a hard delete (`DELETE /api/projects/:id/comments?commentId=`) and fires the
  `comment` webhook with `action: "deleted"`, the comment `body`, and `actorEmail`. No
  migration (the `KeyComment` row is removed). The Comments tab exposes Verwijderen when
  `canDelete` is true.
- Screenshot unlink is available on each thumbnail in the Context tab (as well as in the
  enlarged view). The existing `DELETE ?keyId&screenshotId` unlink API is unchanged; orphan
  image cleanup is not in this change.
- Restoring a source-language revision in History marks the key's target rows stale in the
  grid immediately, without a reload (the server already did this).
- Webhook event `comment` (Editor v2 comments per key, ED-17): sent when a comment is created,
  edited, resolved, reopened or deleted, with `action`, `commentId`, `keyId`, `key`, `namespace`,
  `languageCode`, `body` and `actorEmail`. Migration `20261206000000_add_key_comments` adds the
  `KeyComment` table (additive; comments are never published to the CDN and are deleted with
  their key).
- Screenshots per key (Editor v2, ED-18): paste, drop or pick a PNG, JPEG or WebP (max 5 MB,
  checked on content) in the Context tab, link an existing screenshot to other keys and mark
  the text with a highlight rectangle. Migration `20261206100000_add_screenshots` adds the
  `Screenshot` and `KeyScreenshot` tables (additive). Images are stored privately — fs driver:
  `<CDN_DATA_DIR>/_private/screenshots/…`, which `/api/cdn-files` refuses; blob driver:
  `SCREENSHOT_BLOB_ACCESS=private|public` (default `public`, random pathname, URL never handed
  out) and optional `SCREENSHOT_BLOB_READ_WRITE_TOKEN` for a separate private store — and only
  served to signed-in project members via `/api/projects/:id/screenshots/:screenshotId`.
  Screenshots are never part of the CDN output.
- Live updates and presence (Editor v2, ED-19): the editor polls `GET /api/catalog/changes`
  (session only) every 15 s and merges other users' changes into rows that are not being edited
  or saved; the edited row keeps your input and gets the change when you leave it (a save still
  goes through the conflict check). An avatar shows who is editing a language row. Presence is
  kept in server memory (no database change); on multi-instance hosting it only covers users
  on the same instance.
- Editor v2 accessibility and performance audit (ED-20): axe (WCAG A/AA) on the grid, panels
  and dialogs with zero violations; language rows are ARIA rows named "key · taal · status ·
  waarde" inside a row group per key, the key column is their description; save results are
  announced in a polite live region; a perf budget test for 10,000 keys × 10 languages. See
  `docs/editor-v2-release-readiness.md`. The flag default is unchanged.

### Removed
- In-app documentation at `/docs`. Product docs live at [https://lexisync.app](https://lexisync.app).
  `/docs` and `/docs/*` permanently redirect (308) to the matching page on the docs site, or to the
  docs home when there is no match.
- AI pricing and budget remnants: token $/1M rates, cost estimates, the `AiUsageLedger`
  table, org monthly/per-run AI budgets and job cost fields (`costCentsActual`,
  `costCentsEstimated`, `budgetRunCents`) in the jobs API, the `AI_BUDGET_*` and
  `AI_*_USD_PER_MTOK` env vars, and `POST /api/internal/ai-cost-probe`. Migration
  `20261203000000_remove_ai_pricing` drops the columns/table. AI translate (BYOK or env key)
  is now gated only by the platform toggle and per-request limits.

### Changed
- **Removed the legacy (v1) catalog editor.** Editor v2 is unconditional: `NEXT_PUBLIC_EDITOR_V2`
  is no longer read (setting it has no effect), `CatalogEditor`, its v1 grid and the unused
  Get-to-CDN banner component are deleted, and every project route (`/projects/:id`, `quality`,
  `intelligence`, `releases`, `cdn`) renders Editor v2. Old `?view=` / `?tab=` / `cols` URLs still
  redirect to the section routes. No API, database or CDN output changes.
- Editor v2 keyboard navigation (ED-27): arrow keys on a 10k-key × 10-language catalog no
  longer re-render the whole visible window or walk every focus stop. Per step (jsdom,
  local): 13 → 1.1 ms; in the browser (headless Chrome, production build) the keydown work
  drops from ~8 ms to ~1.6 ms. New per-step perf test (`nav-perf.test.tsx`) with render
  counts.
- Editor v2 project routes Releases (`/projects/:id/releases`) and CDN & audit
  (`/projects/:id/cdn`) render standalone sections (`ProjectReleasesPanel`, `ProjectCdnPanel`)
  instead of the embedded v1 catalog editor, so they no longer load the catalog first. The
  v1 editor (flag off) uses the same sections for its tabs; content and actions are unchanged.
  Prepares removing the v1 editor.
- Platform admin tab "AI pricing" is now "AI settings" (`/api/admin/ai-settings`).
- **Behaviour change — drafts are no longer published.** Values with `contentStatus = draft`
  (Editor v2 "Opslaan als concept" and AI batch results on a selection) are left out of every
  CDN output: published versions (`publishWithManifest` and the MCP publish), and the
  working-copy CDN / `GET /api/v1/projects/:id/translations?version=latest`. The key is
  omitted for that language, so the i18next fallback language applies. Catalogs without
  drafts are byte-identical to 1.x. Editor v2 shows the published vs draft count next to
  Publiceer.

### Security
- Resolved the open CodeQL alerts: SSRF in the CDN routes, reflected output in the CLI
  (`lexisync auth`) callback, password logging, and a URL-scheme check.
- Dependency bumps consolidated (npm and GitHub Actions).

### Internal
- Release workflow publishes `lexisync` and `lexisync-react` to npm with OIDC trusted publishing;
  the tag/version check no longer requires `lexisync-mcp` to match the tag.
- Route files no longer export non-handler symbols (webpack build type-check).

## [1.0.0] - 2026-12-01

First open-source release. LexiSync is now **free, MIT licensed and self-host only**:
Docker image `ghcr.io/sanderpost/lexisync` + npm packages. The hosted service at
lexisync.app is being retired.

### Added
- **Self-hosting**: single app container + Postgres. `docker-compose.ghcr.yml` with an optional
  bundled Postgres (`--profile postgres`) and Caddy TLS (`--profile tls`); complete env reference
  in `.env.docker.example`; local email/password auth with first-user platform admin.
- **Database migrations** with Prisma Migrate. The container runs `prisma migrate deploy` on
  start; databases created by pre-1.0 images (`prisma db push`) are baselined automatically.
- **Optional operator limits** (`LIMIT_*`, `AI_BUDGET_*`), unlimited by default.
- **Language intelligence**: provider abstraction (any OpenAI-compatible endpoint, BYOK),
  translation memory, glossary, style guide, auto-translate policies, translate jobs with
  budgets/retry/quarantine, provenance on revisions. Off by default.
- Platform admin: AI pricing (token $/MTok, model, batch limits), local account management.
- Versioned publishing: `PublicationManifest`, rollback, per-key revision history, immutable
  hash URLs.
- Scoped credentials (`read` / `source:write` / `translation:write` / `publish` / `mcp`) and
  key rotation with audit log.
- MCP endpoint at `/api/mcp` and the `lexisync-mcp` package.
- Docker image hardening: non-root user under `tini`, read-only app files, Node-based
  `HEALTHCHECK` (no curl), OCI labels incl. version/revision, multi-arch (amd64/arm64).
- CI: secret scanning (gitleaks), image smoke test (migrations + health) on every PR.

### Changed
- **npm packages 1.0 have no hosted default** — `apiUrl` is required (`lexisync`,
  `lexisync-react`), CDN defaults to `{apiUrl}/cdn`. Pre-1.0 versions defaulted to lexisync.app.
- The app serves catalogs itself at `/cdn/...` by default (filesystem storage); a dedicated CDN
  host is optional (`NEXT_PUBLIC_CDN_URL`).
- `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_CDN_URL` are read at runtime by the Docker image (not
  baked in at build time).
- Docker images are published only for release tags (`X.Y.Z`, `X.Y`, `latest`).
- Node 24 / npm 11 for development, CI and the image.
