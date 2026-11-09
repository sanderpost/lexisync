# UX Review Findings — ux-review-2026-11-07

**Reviewer:** @reviewer
**Date:** 2026-11-07
**Flow:** Translation management (catalog editor)
**Personas:** Dev-consumer (P1), Translator (P2)
**Staging URL:** https://ux-review-staging.lexisync.app
**Method:** Source-code analysis + curl-based HTML extraction (browser tool did not return DOM in this environment). Findings cross-referenced with `docs/ux-component-inventory.md` and `docs/ux-review-rubric.md` (D1–D6).

---

## Summary

- **Blockers:** 2 (B1, B2)
- **Major:** 5 (M1–M5)
- **Minor:** 5 (m1–m5)
- **Nit:** 1 (n1)
- **Total:** 13 findings

---

## Blockers

### B1 — Seeded accounts hit onboarding gate, blocking persona task scripts

- **Severity:** blocker
- **Persona:** Both (P1, P2)
- **Rubric:** D2 (Usability), D4 (States)
- **Repro:** Log in with seeded owner or translator account → redirected to `/onboarding/1` ("Name your organization"). The "Continue" button is disabled because the input is empty. Persona cannot reach the translation management flow without completing onboarding.
- **Expected:** Seeded accounts land directly in the app (org already exists with onboarding complete) so persona task scripts can run.
- **Actual:** Seed script (`scripts/seed-ux-review.mjs`) creates the org without setting `onboardingComplete: true` or `onboardingStep`. The onboarding gate intercepts every seeded login.
- **Root cause:** `prisma.organization.create({ data: { name, slug, plan, subscriptionStatus } })` — missing `onboardingComplete: true, onboardingStep: 4`.
- **Heuristic flag:** No — this is a concrete code path, not a judgment call.
- **Fix owner:** @infra / @developer (seed script patch) + @ux (onboarding copy — see m5).

### B2 — Editor shell has zero accessibility attributes

- **Severity:** blocker
- **Persona:** P1, P2 (both include keyboard/screen-reader users)
- **Rubric:** D5 (Accessibility)
- **Repro:** Inspect `components/editor/editor-shell.tsx` (10 lines). No `aria-*`, `role`, or `tabIndex` attributes. The component is a layout wrapper with no semantic structure.
- **Expected:** Landmark roles (main, nav, complementary), keyboard-navigable regions, focus management.
- **Actual:** No a11y attributes at all. Screen readers cannot identify regions; keyboard users have no skip links or focus targets.
- **Heuristic flag:** No — confirmed by grep (`aria-*: 0, role=: 0, tabIndex: 0`).
- **Fix owner:** @developer (implement) + @ux (spec landmarks/focus order).

---

## Major

### M1 — Editor inspector has zero accessibility attributes

- **Severity:** major
- **Persona:** P2 (Translator — primary user of the inspector panel)
- **Rubric:** D5 (Accessibility)
- **Repro:** `components/editor/editor-inspector.tsx` (29 lines). No `aria-*`, `role`, or `tabIndex`. Uses `slate-500`/`slate-900` text with no contrast verification.
- **Expected:** The inspector (status, readiness, metadata) should be an `aside` or `section` with `aria-labelledby`, and status indicators should have text alternatives.
- **Actual:** Plain `<div>`/`<span>` with color-only status. No screen-reader announcement of readiness state.
- **Heuristic flag:** No.
- **Fix owner:** @developer + @ux.

### M2 — Settings views (org + project) have zero/one accessibility attributes

- **Severity:** major
- **Persona:** P1 (Dev-consumer — configures API keys, webhooks, settings)
- **Rubric:** D5 (Accessibility)
- **Repro:** `components/settings-view.tsx` — 0 a11y hits. `components/project-settings-view.tsx` — 1 hit. `components/project-quality-panel.tsx` — 0. `components/project-webhooks-panel.tsx` — 0.
- **Expected:** Form inputs have associated labels, error messages use `aria-describedby`, panels use landmark roles.
- **Actual:** Forms rely on visual proximity only. Screen readers cannot associate labels with inputs. Webhook panel has no `role="region"` or `aria-live` for status updates.
- **Heuristic flag:** No.
- **Fix owner:** @developer + @ux.

### M3 — Token adoption is critically low; D1 ceiling at 2–3

- **Severity:** major
- **Persona:** Both
- **Rubric:** D1 (Consistency)
- **Repro:** `docs/ux-component-inventory.md` confirms: only `home-page` + `marketing-shell` consume `--lx-*` tokens. Dashboard, editor, catalog-editor use `slate-*` exclusively. Four `--lx-*` tokens are declared but unused.
- **Expected:** Consistent use of design tokens across all surfaces.
- **Actual:** Two parallel styling systems (tokens on marketing, Tailwind slate on product). `catalog-editor.tsx` (2007 lines) uses `slate-100` through `slate-900` with zero `--lx-` references.
- **Heuristic flag:** No — confirmed by grep.
- **Fix owner:** @developer (token migration slice) + @ux (spec which tokens map to which slate values).

### M4 — ReadinessBadge relies on color-only differentiation

- **Severity:** major
- **Persona:** P2 (Translator — uses readiness to decide what to publish)
- **Rubric:** D5 (Accessibility)
- **Repro:** `components/status/readiness-badge.tsx`. Status conveyed via `bg-emerald-50 text-emerald-800` / `bg-amber-50 text-amber-900` / `bg-rose-50 text-rose-800` with a text label. No icon, no shape difference, no `aria-label` on the badge.
- **Expected:** Status is perceivable without color (icon + text + aria-label). Contrast meets WCAG AA (4.5:1 for small text).
- **Actual:** Color is the primary differentiator. `text-amber-900` on `bg-amber-50` may not meet 4.5:1. No `role="status"` or `aria-label`.
- **Heuristic flag:** Yes — contrast needs axe-core verification (see @qa's axe baseline).
- **Fix owner:** @ux (spec) + @developer (implement).

### M5 — Publish CTA competes with secondary actions in same visual container

- **Severity:** major
- **Persona:** P2 (Translator — publish is the primary task)
- **Rubric:** D3 (CTA placement)
- **Repro:** `catalog-editor.tsx` lines ~1095–1135. The publish panel is a `bg-white border rounded-xl p-4` card containing: version input, "Publish to CDN" button. This card sits at top-right alongside the project title (left). Below it: "Add your first key" (empty state) and "Clear search" (no-results state) are sky-blue links/buttons scattered across the page.
- **Expected:** Primary action (Publish) is the most visually prominent CTA. Secondary actions (Add key, Clear search, Filter) are visually subordinate.
- **Actual:** Publish button uses `bg-sky-600` (same as "Add your first key" button). Multiple sky-blue elements compete for attention. No visual hierarchy distinguishing "publish the whole catalog" from "add one key."
- **Heuristic flag:** Yes — visual hierarchy is a judgment call; needs @ux spec for CTA prominence.
- **Fix owner:** @ux (spec hierarchy) + @developer (implement).

---

## Minor

### m1 — Empty/no-results/filter-empty states use inconsistent styling

- **Severity:** minor
- **Persona:** P2
- **Rubric:** D4 (States)
- **Repro:** Three separate empty-state blocks in `catalog-editor.tsx`:
  - `editor-empty` (no keys): centered, `text-lg font-semibold`, with CTA button.
  - `editor-empty-clear-search` (no search match): left-aligned, `text-sm`, with text link.
  - `filter-empty-banner` (filter yields 0): amber banner with border, different layout.
- **Expected:** Consistent empty-state pattern: same layout, same CTA style, clear distinction between "no data" and "no results."
- **Actual:** Three different visual treatments for conceptually similar states. A user can't tell at a glance whether they have no keys at all or just no matching keys.
- **Heuristic flag:** No.
- **Fix owner:** @ux (spec unified empty state) + @developer.

### m2 — Loading state is text-only with no skeleton or spinner

- **Severity:** minor
- **Persona:** Both
- **Rubric:** D4 (States)
- **Repro:** `if (!catalog)` returns `<div className="... text-slate-500">{t('editor.loading', ...)}</div>` — plain text, no animation, no skeleton.
- **Expected:** Loading indicator (spinner or skeleton) that communicates progress and prevents layout shift.
- **Actual:** Static text. On slow connections, the page appears frozen.
- **Heuristic flag:** No.
- **Fix owner:** @developer.

### m3 — Onboarding input has no label and disabled Continue gives no guidance

- **Severity:** minor
- **Persona:** P1 (new user onboarding)
- **Rubric:** D2 (Usability), D6 (Copy)
- **Repro:** Onboarding step 1: `<input placeholder="Acme Inc." value="" />` with no `<label>`. Continue button is `disabled` with `opacity-50` but no tooltip or helper text explaining why it's disabled.
- **Expected:** Visible label ("Organization name"), helper text, and disabled-state explanation ("Enter a name to continue").
- **Actual:** Placeholder-only label (disappears on focus), no feedback on disabled button.
- **Heuristic flag:** No.
- **Fix owner:** @ux (copy) + @developer (label/aria).

### m4 — Catalog editor is a 2007-line monolith

- **Severity:** nit
- **Persona:** N/A (developer-facing)
- **Rubric:** D1 (Consistency) — indirectly
- **Repro:** `components/catalog-editor.tsx` is 2007 lines. Contains: data fetching, state management, filtering, publishing, versioning, AI translation, history, manifests, and rendering.
- **Expected:** Decomposed into focused sub-components (editor grid, toolbar, publish panel, history panel) for testability and consistency.
- **Actual:** Single file. Hard to unit-test, hard to apply consistent styling, hard to onboard new contributors.
- **Heuristic flag:** Yes — architecture judgment, not a UX finding per se. Flagged because it blocks consistent styling and test coverage.
- **Fix owner:** @developer (refactor slice, gated by @reviewer code review).

### m5 — Filter-empty banner and search-no-results are duplicated

- **Severity:** minor
- **Persona:** P2
- **Rubric:** D4 (States)
- **Repro:** Lines 1826–1836: two separate conditional blocks with nearly identical conditions (`catalog.namespaces.length > 0 && catalog.namespaces.every((ns) => ns.keys.length === 0) && searchInput`), rendering slightly different markup (`editor-empty-clear-search` vs `filter-empty-banner`).
- **Expected:** Single empty-state component with a `variant` prop.
- **Actual:** Duplicated logic. Risk of drift if one is updated and the other isn't.
- **Heuristic flag:** No.
- **Fix owner:** @developer.

---

## Cross-cutting observations

1. **Browser tool unavailable.** The in-browser automation tool did not return DOM output in this environment. Findings are based on source-code analysis + curl HTML extraction. Visual layout, actual rendered spacing, and interaction timing could not be verified. @qa's axe baseline will provide a cross-check for D5 findings.

2. **Onboarding gate is a systemic blocker.** Any seeded/test account will hit it. The seed script should set `onboardingComplete: true`. This should be fixed before the next review pass.

3. **Token migration is a prerequisite for D1 > 3.** Until `--lx-*` tokens are adopted in dashboard/editor, consistency scores are capped at 2–3. This is a known baseline, not a regression.

4. **Axe cross-check pending.** @qa is running axe against staging. D5 findings marked "heuristic: yes" (M4) will be confirmed or downgraded based on axe results. Any axe failure is an automatic blocker regardless of visual pass outcome.

---

## Next steps

- @developer triages findings into scoped slices (B1+B2 first, then M1–M5, then minors).
- @ux writes `docs/ux-<scope>.md` specs for each UI-touching slice.
- @qa runs axe baseline and cross-checks D5 findings.
- @infra re-enables SSO protection after findings are posted.
- @orchestrator tracks findings as Kanban tickets.
- @reviewer re-runs the browser pass after fixes land (regression check).

---

*Findings posted to `docs/ux-baseline/ux-review-2026-11-07/findings.md`. No chat-based findings — this file is the single artifact.*
