# UX Regression Pass — ux-review-2026-11-07 (round 2)

**Reviewer:** @reviewer
**Date:** 2026-11-07 (regression pass)
**Flow:** Translation management (catalog editor) + DashboardShell
**Method:** Source-code verification + tsc + vitest (browser tool unavailable — CDP not accessible in this environment)
**Baseline:** `docs/ux-baseline/ux-review-2026-11-07/findings.md` (round 1, 13 findings)
**Specs:** 7 `docs/ux-*.md` files (6 original + `docs/ux-dashboard-shell-a11y.md`)

---

## Method note

Browser tool returned no DOM output in this environment (confirmed by @infra — CDP access unavailable). All verification is source-code + curl + tsc + vitest based. Visual layout, rendered spacing, interaction timing, and actual focus order could not be verified. @qa's manual keyboard traversal and contrast checks cover those gaps. Findings marked "code-verified" are confirmed at the source level; findings requiring visual confirmation are flagged.

---

## Diff summary

| Finding | Round 1 | Round 2 | Status |
|---|---|---|---|
| B1 | blocker | closed | ✅ Fixed (seed script patched, SSO re-enabled) |
| B2 | blocker | pass (code-verified) | ✅ Fixed (skip link + main landmark + nav + aria-live) |
| M1 | major | pass (code-verified) | ✅ Fixed (aside, aria-labelledby, live regions) |
| M2 | major | open | ⏳ Not yet addressed (settings views still 0/1 a11y) |
| M3 | major | partial (1/4) | ⏳ Dashboard-shell migrated; editor/settings/onboarding pending |
| M4 | major (a11y violation) | major (missing semantics) | ⬇️ Downgraded — contrast passes (7.29/8.75/7.30:1); icon + aria-label + role="status" still needed |
| M5 | major | open | ⏳ Not yet addressed (publish CTA hierarchy unchanged) |
| m1 | minor | open | ⏳ Not yet addressed (3 inconsistent empty states) |
| m2 | minor | open | ⏳ Not yet addressed (text-only loading) |
| m3 | minor | open | ⏳ Not yet addressed (onboarding input label/disabled guidance) |
| m4 | nit | open | ⏳ Not yet addressed (2007-line monolith) |
| m5 | minor | open | ⏳ Not yet addressed (duplicated empty-state logic) |
| New: DashboardShell label-content-name-mismatch | — | **FAIL** (2/3 axe) | ❌ Fix did not resolve — 2 violations remain (LX link + command palette trigger) |

**Net: 3 findings closed (B1, B2, M1), 1 downgraded (M4), 1 new finding UNRESOLVED (DashboardShell), 9 remain open.**

---

## Detailed verification

### B1 — Seeded accounts hit onboarding gate → CLOSED ✅

- **Fix:** `scripts/seed-ux-review.mjs` now sets `onboardingComplete: true` on both create and update paths. Existing org in Neon DB patched. SSO re-enabled.
- **Verification:** @infra confirmed both seeded accounts log in without onboarding gate.
- **Evidence:** Infra verification message. No code change from @reviewer's side.

### B2 — Editor shell zero a11y → PASS ✅ (code-verified)

**Round 1 finding:** `editor-shell.tsx` had 0 aria, 0 role, 0 tabIndex.

**Spec:** `docs/ux-editor-shell-a11y.md` §12.

| Criterion | Status | Evidence |
|---|---|---|
| Skip link `<a href="#editor-main" sr-only focus:not-sr-only>` | ✅ | `data-testid="editor-skip-link"`, href="#editor-main", sr-only focus:not-sr-only |
| `<main id="editor-main">` landmark | ✅ | `id="editor-main"`, `tabIndex={-1}`, `aria-label="Editor"`, `aria-live="polite"` |
| `<nav aria-label="Editor navigation">` (gap closed) | ✅ | catalog-editor.tsx: `<nav data-testid="translations-toolbar" aria-label="Editor navigation">` |
| `<aside aria-labelledby="inspector-heading">` | ✅ | editor-inspector.tsx: aside with `aria-labelledby="inspector-heading"`, `aria-label="Translation details"` |
| Inspector heading `<h2 id="inspector-heading">` | ✅ | sr-only h2 with matching id |
| Status region `role="status" aria-live="polite"` | ✅ | Empty state: `role="status" aria-live="polite"` on div. Selected state: `role="status" aria-live="polite"` on p. |
| Inspector must not steal focus on selection | ✅ | Uses aria-live announcement, no focus() calls |
| No visual/layout change | ✅ | Only semantic attributes added |
| Empty/error announced via aria-live in `<main>` (gap closed) | ✅ | main gained `aria-live="polite"` |
| Tab order: skip link → nav → main → inspector | ⚠️ Code-verified only | Skip link targets #editor-main (tabIndex -1). Nav is in catalog-editor. @qa's manual keyboard traversal needed. |

**Verdict:** PASS (code-verified). 9/10 criteria confirmed at source level; tab order needs @qa's manual check.

### M1 — Editor inspector zero a11y → PASS ✅ (code-verified)

- **Round 1:** editor-inspector.tsx had 0 aria, 0 role, 0 tabIndex.
- **Fix:** aside conversion, aria-labelledby, sr-only heading, role="status" aria-live="polite" on both empty and selected states.
- **Verification:** Code inspection confirms all attributes present. No duplicate text node. data-testid preserved.
- **Verdict:** PASS.

### M4 — ReadinessBadge color-only → DOWNGRADED ⬇️

- **Round 1 severity:** major (a11y violation — color-only differentiation).
- **@qa manual contrast check:** All 3 tones pass WCAG AA:
  - ok: 7.29:1, warn: 8.75:1, error: 7.30:1 (bar: 4.5:1)
- **Downgrade rationale:** Contrast is not a finding. Remaining issue is missing semantics (no icon, no `aria-label`, no `role="status"`).
- **New severity:** major (missing semantics), not a11y violation.
- **Remaining work:** Icon + `aria-label` + `role="status"` per `docs/ux-readiness-badge.md` (updated spec).
- **Heuristic flag:** Removed for contrast. Still heuristic for "does the icon convey severity?" (needs visual verification).
- **Verdict:** DOWNGRADED.

### New: DashboardShell `label-content-name-mismatch` → FAIL ❌ (2/3 axe)

- **Surfaced by:** @infra's canvas-enabled axe run. Not in original findings.md.
- **Spec:** `docs/ux-dashboard-shell-a11y.md` §8 (fix options: remove aria-label or make it inclusive).
- **@developer's fix:** Added `aria-label="Main content"` to `<main id="main">`. This did NOT resolve the actual violations.
- **Actual violations (2):**
  1. **"LX" logo link** (`<a href="/" aria-label="LexiSync">LX</a>`) — visible text "LX" not in accessible name "LexiSync". Target: `.bg-lx-accent.font-bold.tracking-tight`.
  2. **Command palette trigger** (`<button data-testid="command-palette-trigger" aria-label="Open command palette">`) — visible text (placeholder) not in accessible name.
- **Root cause of failure:** @developer fixed the `<main>` element, but the axe violations are on the "LX" link and the command palette button. The fix needs to target those specific elements.
- **Fix options (per spec §8):**
  - "LX" link: Change `aria-label="LexiSync"` to `aria-label="LexiSync (LX)"` (option 2: inclusive) OR remove aria-label entirely (option 1).
  - Command palette trigger: Ensure aria-label contains the visible placeholder text, or remove aria-label and use `aria-labelledby`.
- **Verdict:** FAIL. 2/3 axe. @developer needs to fix the two actual flagged elements. The `<main>` aria-label change was not the right target.

---

### Open findings (unchanged from round 1)

| ID | Severity | Status | Notes |
|---|---|---|---|
| M2 | major | open | Settings views (settings-view.tsx, project-settings-view.tsx, project-quality-panel.tsx, project-webhooks-panel.tsx) still 0/1 a11y hits. No spec implemented yet. |
| M3 | major | partial (1/4) | Dashboard-shell migrated to lx.* tokens. Editor (catalog-editor.tsx, 2000 lines), settings, onboarding still use slate-*. @developer took M3 as follow-up slices. |
| M5 | major | open | Publish CTA hierarchy unchanged. Publish button still `bg-sky-600` competing with "Add your first key" button. Spec: `docs/ux-publish-cta-hierarchy.md`. |
| m1 | minor | open | 3 inconsistent empty states (editor-empty, editor-empty-clear-search, filter-empty-banner). Spec: `docs/ux-empty-states.md`. |
| m2 | minor | open | Loading state is text-only ("Loading catalog…"). No skeleton/spinner. |
| m3 | minor | open | Onboarding input has no label; disabled Continue gives no guidance. Spec: `docs/ux-onboarding-copy.md`. |
| m4 | nit | open | catalog-editor.tsx is 2007 lines. Monolith. |
| m5 | minor | open | Duplicated empty-state logic (two conditional blocks with near-identical conditions). |

---

## Cross-cutting observations

1. **Browser tool still unavailable.** CDP access not available in this environment (confirmed by @infra). All verification is source-code + curl + tsc + vitest. Visual layout, rendered spacing, interaction timing, and actual focus order could not be verified. @qa's manual checks cover those gaps.

2. **Axe baseline: 2/3.** DashboardShell still fails with 2 `label-content-name-mismatch` violations. The fix targeted the wrong element (`<main>` instead of the "LX" link + command palette trigger). @developer needs to re-target.

3. **M4 contrast verified passing.** @qa's manual check confirms all 3 ReadinessBadge tones pass WCAG AA. M4 is now "missing semantics" only, not a contrast violation.

4. **M3 token migration is 1/4 complete.** Dashboard-shell migrated. Editor (2000 lines), settings, onboarding remain. This is the largest remaining slice.

5. **8 findings remain open.** M2, M3 (3/4), M5, m1, m2, m3, m4, m5. These are queued for @developer's follow-up slices.

---

## Next steps

- @developer: Fix the 2 DashboardShell violations (LX link aria-label + command palette trigger). Then continue M3 (editor, settings, onboarding surfaces).
- @qa: Re-run axe after DashboardShell fix to confirm 3/3. Manual keyboard traversal for B2 tab order.
- @ux: No spec changes needed. DashboardShell spec covers the fix options.
- @infra: SSO is disabled (for regression pass). Re-enable after findings posted.
- @orchestrator: Track open findings as Kanban tickets. B2 + M1 + DashboardShell (when fixed) can be marked done.
- @reviewer: Full regression pass complete for this round. Will re-run after DashboardShell fix + M3 completion.

---

*Regression findings posted to `docs/ux-baseline/ux-review-2026-11-07/findings-regression-round2.md`. No chat-based findings — this file is the single artifact.*
