# Content Variants

Content Variants let you maintain terminology- or customer-specific translation overlays (for example **Tickets** vs **Issues**, or an enterprise tenant like **Acme**) on top of your **Base** translations without duplicating keys or projects.

> **Naming note:** In the Dashboard UI this feature is called **Content variants** (NL: **Contentvarianten**) to distinguish it from i18next gender/context keys (*Context variants*). In the HTTP API, CDN paths, MCP tools, and SDKs the parameter is `variant`.

---

## 2-level inheritance (`child -> parent -> Base`)

Every project has a default **Base** catalog (`variantSlug: ""`). You can define:

1. **Root Content variants** (e.g. `tickets`, `parentId: null`) that inherit from **Base**.
2. **Child Content variants** (e.g. `acme`, `parentSlug: "tickets"`) that inherit from a root Content variant, which in turn inherits from **Base**.

Only sparse overrides are stored per variant. At resolution and publish time, LexiSync resolves each `(key, language)` with precedence:

```
child active override -> parent active override -> Base active translation
```

Draft overrides (`contentStatus: "draft"`) are never published to the CDN; when a variant only has a draft override, publishing falls back cleanly to the active parent or Base value.

---

## AI grammatical draft rewrites (`variant_generate`)

Instead of naive find-and-replace (which breaks articles, gender, cases, and plurals in NL, DE, FR, PL, HU, etc.), Content Variants integrate with LexiSync's AI translation job engine:

- Define a `terminologyInstruction` and `VariantGlossaryTerm` rules (`required`, `preferred`, `forbidden`) on a variant.
- Trigger `POST /api/v1/projects/:projectId/variants/:slug/generate` (or click **Generate AI drafts** in **Variants** project tab -> **Terminology & AI**):
  - Pass `{ "dryRun": true }` first to preview matching candidate keys and language pairs.
  - Run with `{ "dryRun": false }` to start a `TranslateJob` that rewrites whole sentences grammatically while preserving placeholders, tags, and ICU syntax.
  - Generated overrides are written as **`draft`** `VariantOverride` rows (`origin: "ai"`) and **never** modify Base translations. Review and click **Activate draft** in the Translations editor when ready.

---

## Stale & missing override quality signals

LexiSync keeps Content Variants from drifting out of sync with Base:

- **Stale detection:** Editing a Base source-language value automatically marks all language overrides for that key `stale = true` across active variants. Editing a Base target-language value marks only that `(key, language)` override `stale = true`. Re-saving or regenerating clears `stale = false`.
- **Missing overrides:** `GET /api/v1/projects/:projectId/variants/:slug/quality` reports Base keys whose source text matches a variant glossary `sourceTerm` but have no override (and no active inherited parent override).
- Both signals are advisory for variant maintenance and never block existing Base publish quality gates.

---

## Publishing & CDN serving

Publishing a version (including any [Source Release](./source-releases.md)) publishes **Base** plus all active Content variants (or a requested `variants: string[]` subset). When a project has no variants, zero extra manifests are created.

- **Base:** `GET /cdn/:projectId/:version/:lng/:ns`
- **Variant (published):** `GET /cdn/:projectId/:version/variants/:slug/:lng/:ns`
- **Variant languages:** `GET /cdn/:projectId/:version/variants/:slug/languages`
- **Variant preview (Dev/Test):** `GET /cdn/:projectId/:version/preview/variants/:slug/:lng/:ns`
- Unknown or archived `slug` returns **HTTP 404**.

---

## SDK configuration (`lexisync` & `lexisync-react`)

Pass `variant` (and optional `variantFallback`, default `true`) to load variant bundles with automatic fallback to Base on HTTP 404:

```ts
import { createLexiSyncI18n } from 'lexisync-react';

export const i18n = createLexiSyncI18n({
  projectId: process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID!,
  apiUrl: process.env.NEXT_PUBLIC_LEXISYNC_API_URL!,
  version: '2.15.0',
  variant: 'acme',
  variantFallback: true, // default: falls back to Base on 404
  lng: 'nl',
  fallbackLng: 'en',
  ns: ['common'],
});
```

Set `variantFallback: false` if you want a missing/archived variant to surface the 404 error instead of falling back to Base.

---

## MCP tools

When using the [LexiSync MCP server](./mcp.md), agents can inspect and generate draft overrides via:

- `list_variants(projectId, includeArchived?)`
- `generate_variant_overrides(projectId, slug, { languages?, keyIds?, skipExisting?, dryRun? })`
