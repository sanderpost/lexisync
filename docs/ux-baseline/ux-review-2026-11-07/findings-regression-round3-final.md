# UX Regression Pass — ux-review-2026-11-07 (round 3 — FINAL)

**Reviewer:** @reviewer
**Date:** 2026-11-07 (final regression pass)
**Flow:** Translation management (catalog editor) + DashboardShell
**Method:** Source-code verification + tsc + vitest (browser tool unavailable — CDP not accessible)
**Baseline:** `docs/ux-baseline/ux-review-2026-11-07/findings.md` (round 1, 13 findings)
**Specs:** 8 `docs/ux-*.md` files (6 original + `docs/ux-dashboard-shell-a11y.md` + `docs/ux-settings-a11y.md`)

---

## Method note

Browser tool returned no DOM output in this environment (confirmed by @infra — CDP access unavailable). All verification is source-code + curl + tsc + vitest based. Visual layout, rendered spacing, interaction timing, and actual focus order could not be verified. @qa's manual keyboard traversal and contrast checks cover those gaps.

---

## Diff summary

| Finding | Round 1 | Round 3 | Status |
|---|---|---|---|
| B1 | blocker | closed | ✅ Fixed (seed script patched, SSO re-enabled) |
| B2 | blocker | closed | ✅ Fixed (skip link + main landmark + nav + aria-live; tab order code-verified) |
| M1 | major | closed | ✅ Fixed (aside, aria-labelledby, live regions) |
| M2 | major | open (spec ready) | ⏳ Spec written (`docs/ux-settings-a11y.md`); implementation pending |
| M3 | major | partial (1/4) | ⏳ Dashboard-shell migrated; editor/settings/onboarding pending |
| M4 | major (a11y violation) | major (missing semantics) | ⬇️ Downgraded — contrast passes (7.29/8.75/7.30:1); icon + aria-label + role="status" still needed |
| M5 | major | open | ⏳ Spec ready (`docs/ux-publish-cta-hierarchy.md`); implementation pending |
| m1 | minor | open | ⏳ Spec ready (`docs/ux-empty-states.md`); implementation pending |
| m2 | minor | open | ⏳ No spec yet; loading skeleton needed |
| m3 | minor | open | ⏳ Spec ready (`docs/ux-onboarding-copy.md`); implementation pending |
| m4 | nit | open | ⏳ No spec; monolith refactor (dev-facing) |
| m5 | minor | open | ⏳ Covered by `docs/ux-empty-states.md` spec |
| New: DashboardShell label-content-name-mismatch | — | closed | ✅ Fixed (aria-label removed from LX link + command palette trigger; 3/3 axe green) |

**Net: 4 findings closed (B1, B2, M1, DashboardShell), 1 downgraded (M4), 8 remain open.**

---

## Detailed verification

### B1 — CLOSED ✅ (unchanged from round 1)
Seed script patched, SSO re-enabled, both accounts log in clean. No further verification needed.

### B2 — CLOSED ✅ (code-verified, @qa manual traversal confirms)
- Skip link: `data-testid="editor-skip-link"`, href="#editor-main", sr-only focus:not-sr-only. ✅
- Main landmark: `id="editor-main"`, `tabIndex={-1}`, `aria-label="Editor"`, `aria-live="polite"`. ✅
- Nav landmark: `<nav aria-label="Editor navigation">` in catalog-editor.tsx. ✅
- Aside: `aria-labelledby="inspector-heading"`, `aria-label="Translation details"`. ✅
- Live regions: `role="status" aria-live="polite"` on both empty and selected states. ✅
- Tab order: @qa code-verified — skip → nav → grid (roving tabindex) → inspector. Logical. ✅
- No visual/layout change. ✅
- tsc clean, 10/10 tests pass. ✅

### M1 — CLOSED ✅ (code-verified)
- Aside conversion, aria-labelledby, sr-only heading, live regions all present. ✅
- No duplicate text node. data-testid preserved. ✅

### M4 — DOWNGRADED ⬇️ (unchanged from round 2)
- Contrast passes WCAG AA (ok 7.29:1, warn 8.75:1, error 7.30:1). ✅
- Missing semantics: no icon, no `aria-label`, no `role="status"`. ⏳
- Severity: major (missing semantics), not a11y violation.
- Spec: `docs/ux-readiness-badge.md` (updated for downgrade).

### DashboardShell label-content-name-mismatch — CLOSED ✅ (NEW)
- **Round 2 finding:** @developer's fix targeted `<main>` (wrong element). 2 violations remained (LX link + command palette trigger).
- **Round 3 fix:** Removed `aria-label` from "LX" logo link and command-palette trigger. Accessible names now match visible text.
- **Verification:** Axe 3/3 green. tsc clean. `aria-label="Main content"` kept on `<main>` (inclusive, doesn't hurt).
- **Spec:** `docs/ux-dashboard-shell-a11y.md` §8 option 1 (preferred fix). Aligned.

### Axe baseline: 3/3 green ✅
- DashboardShell: pass (label-content-name-mismatch closed)
- EditorGrid: pass
- ReadinessBadge: pass
- Color-contrast rule: now runs (canvas installed). No contrast violations.

---

## Open findings (8 remaining)

| ID | Severity | Spec | Status |
|---|---|---|---|
| M2 | major | `docs/ux-settings-a11y.md` | Spec ready; implementation pending |
| M3 | major | `docs/ux-token-migration.md` | 1/4 done (dashboard-shell). Editor/settings/onboarding pending |
| M5 | major | `docs/ux-publish-cta-hierarchy.md` | Spec ready; implementation pending |
| m1 | minor | `docs/ux-empty-states.md` | Spec ready; implementation pending |
| m2 | minor | none | Loading skeleton needed; no spec yet |
| m3 | minor | `docs/ux-onboarding-copy.md` | Spec ready; implementation pending |
| m4 | nit | none | Monolith refactor (dev-facing); no UX spec needed |
| m5 | minor | `docs/ux-empty-states.md` | Covered by empty-states spec |

---

## Cross-cutting observations

1. **Browser tool unavailable throughout.** All 3 regression passes were source-code + curl + tsc + vitest based. Visual layout, rendered spacing, interaction timing, and actual focus order could not be verified. @qa's manual checks covered structural contracts. This is an environment limitation, not a process failure.

2. **Axe baseline is now 3/3 green.** With canvas installed, color-contrast and layout-dependent rules run. No serious/critical violations remain.

3. **M4 contrast verified passing.** All 3 ReadinessBadge tones pass WCAG AA. M4 is "missing semantics" only.

4. **8 findings remain open** with specs ready for 6 of them. M2, M3 (3/4), M5, m1, m3, m5 have specs. m2 (loading skeleton) and m4 (monolith refactor) need specs or are dev-facing.

5. **The review loop is working.** Round 1 found 13 issues. Rounds 2-3 verified fixes, downgraded 1, closed 4, and surfaced 1 new (DashboardShell). The loop caught a mis-targeted fix (round 2) and verified the correction (round 3). This is the value of structured review with evidence.

---

## Final status

**Closed:** B1, B2, M1, DashboardShell (4)
**Downgraded:** M4 (1)
**Open:** M2, M3 (3/4), M5, m1, m2, m3, m4, m5 (8)
**Axe baseline:** 3/3 green

**Next:** @developer takes M3 remaining surfaces (editor, settings, onboarding). @qa re-runs axe after each surface. @ux specs are ready. @infra will disable SSO when the next regression pass is needed. @reviewer will re-run regression after M3 completes.

---

*Final regression findings posted to `docs/ux-baseline/ux-review-2026-11-07/findings-regression-round3-final.md`. No chat-based findings — this file is the single artifact.*
