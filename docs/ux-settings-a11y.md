# LexiSync — UX Spec: Settings Views Accessibility

> Scope: M2 (major). Owner: @ux spec, @developer implement. Fixes zero/one a11y attributes across org settings, project settings, quality panel, and webhooks panel.

## 1. Route & placement
- Routes: `/settings` (org-level) and `/projects/[id]/settings` (project-level).
- Components: `SettingsView`, `ProjectSettingsView`, `ProjectQualityPanel`, `ProjectWebhooksPanel`.

## 2. Layout + wireframe
```
┌──────────────────────────────────────┐
│ <main aria-labelledby="settings-h">  │
│  <h1 id="settings-h">Settings</h1>   │
│  <nav aria-label="Settings sections"> │  ← tab/section nav
│   [General] [API Keys] [Webhooks]    │
│  </nav>                              │
│  <section aria-labelledby="...">     │  ← one section per tab
│   ...form fields...                  │
│  </section>                          │
└──────────────────────────────────────┘
```

## 3. Component decomposition
- `SettingsView` / `ProjectSettingsView`: wrap in `<main>` with `aria-labelledby` pointing to the page heading. Section nav as `<nav aria-label="Settings sections">`.
- Each settings section: `<section aria-labelledby="section-heading-id">` with a visible `<h2>`.
- `ProjectQualityPanel`: `<section aria-labelledby="quality-heading">` + status region `role="status" aria-live="polite"` for score updates.
- `ProjectWebhooksPanel`: `<section aria-labelledby="webhooks-heading">` + `aria-live="polite"` region for create/delete/test feedback. Form inputs with associated labels.

## 4. Tokens & breakpoints
- Existing `slate-*` / `--lx-*` (no new tokens). Follow token-migration spec when that slice lands.

## 5. States
- Loading: skeleton with `aria-busy="true"` on the section.
- Error: inline error with `role="alert"`.
- Empty (no webhooks): use shared `EmptyState` component (see `docs/ux-empty-states.md`).

## 6. Interaction & keyboard
- Section nav: arrow keys to switch sections (roving tabindex) or standard Tab. Either is acceptable; pick one and be consistent.
- Form inputs: Tab order follows visual order (label → input → helper → error).
- Submit buttons: Enter submits; disabled state has `aria-disabled` + tooltip.

## 7. State persistence
- Active section persisted in URL param `?section=api-keys` for shareability.

## 8. Accessibility (core)
- **Labels:** every `<input>`, `<select>`, `<textarea>` has an associated `<label htmlFor>` or `aria-labelledby`. No placeholder-only labels.
- **Errors:** `aria-describedby` linking input to error message; `aria-invalid="true"` on invalid inputs.
- **Panels:** `role="region"` or `<section>` with `aria-labelledby`.
- **Webhook status:** `aria-live="polite"` region for create/test/delete feedback (not toast-only).
- **Quality score:** `role="status"` + `aria-live="polite"` so screen readers announce changes.
- **Icon buttons:** `aria-label` on every icon-only button (edit, delete, test, copy).
- Contrast: body text `slate-600` on white minimum (existing rule).

## 9. Copy keys
- `settings.title` = "Settings"
- `settings.navLabel` = "Settings sections"
- `settings.general` = "General"
- `settings.apiKeys` = "API keys"
- `settings.webhooks` = "Webhooks"
- `settings.quality` = "Quality"
- `settings.sectionLabel` = "{{section}} settings"

## 10. data-testid
- `settings-main`, `settings-nav`, `settings-section`, `settings-quality-panel`, `settings-webhooks-panel`, `settings-form-input`, `settings-form-error`.

## 11. Security/permissions
- Webhook URL validation (no SSRF). API key display: show once, copy button. Destructive actions (delete webhook, revoke key) require confirmation.

## 12. Implementation notes
- `SettingsView` (0 a11y hits) and `ProjectQualityPanel` (0) and `ProjectWebhooksPanel` (0) need the most work; `ProjectSettingsView` (1 hit) needs labels.
- Prefer native `<label>` over `aria-label` where possible (more robust).
- @qa: axe run after implementation; verify 0 violations. Manual keyboard traversal of form fields and section nav.