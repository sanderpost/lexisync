# UX Regression Pass — ux-review-2026-11-07 (round 6)

**Reviewer:** @reviewer
**Date:** 2026-11-07 (regression pass round 6)
**Flow:** Translation management (catalog editor) + DashboardShell + Settings + Onboarding
**Method:** Source-code verification + tsc + vitest (SSO enabled — staging not reachable; browser tool unavailable)
**Baseline:** `docs/ux-baseline/ux-review-2026-11-07/findings-regression-round5.md`
**Specs:** 8 `docs/ux-*.md` files (all open findings have specs)

---

## Method note

SSO protection enabled on staging (307 redirect). @infra will disable when full pass needed. This round is source-code + tsc + vitest based. Visual layout, rendered spacing, interaction timing, and actual focus order could not be verified. @qa's manual keyboard traversal and contrast checks cover those gaps. Axe baseline: 7/7 green (EmptyState not yet in suite — @qa to add).

---

## Diff summary

| Finding | Round 5 | Round 6 | Status |
|---|---|---|---|
| B1 | closed | closed | ✅ |
| B2 | closed | closed | ✅ |
| M1 | closed | closed | ✅ |
| M2 | closed | closed | ✅ |
| M3 | closed | closed | ✅ |
| M4 | closed | closed | ✅ |
| M5 | partial | partial | ⚠️ Empty-state CTAs demoted + publish button semantics. Structural refactor (publish card→toolbar) still pending as separate slice. |
| m1 | partial | **pass** (code-verified) | ✅ Fixed (EmptyState wired into all 3 ad-hoc blocks with variants, CTAs preserved as primaryAction/secondaryAction, original data-testIds retained) |
| m2 | closed | closed | ✅ |
| m3 | closed | closed | ✅ |
| m4 | open | open | ⏳ Dev-facing monolith refactor. No UX spec. Optional. |
| m5 | partial | **pass** (code-verified) | ✅ Fixed (shared EmptyState component now has a real consumer; ad-hoc blocks replaced) |

**Net: 2 findings closed (m1, m5), 1 remains open (m4 dev-facing), 1 partial (M5 structural refactor pending).**

---

## Detailed verification

### m1 + m5 — Empty states → PASS ✅ (code-verified)

**Round 5 finding:** EmptyState component created but not wired into catalog-editor. 3 ad-hoc blocks remained.

**Spec:** `docs/ux-empty-states.md`.

| Criterion | Status | Evidence |
|---|---|---|
| Shared `EmptyState` component used | ✅ | `import { EmptyState } from '@/components/empty-state'` (line 12). 3 usages in catalog-editor.tsx. |
| `no-data` variant (no keys) | ✅ | `<EmptyState variant="no-data" title="No keys yet" ... dataTestId="editor-empty" />` |
| `no-results` variant (search no match) | ✅ | `<EmptyState variant="no-results" title="No keys match..." ... dataTestId="editor-empty-clear-search" />` |
| `filtered-empty` variant (filter yields 0) | ✅ | `<EmptyState variant="filtered-empty" title="0 of N keys visible" ... dataTestId="filter-empty-banner" />` |
| CTAs preserved as `primaryAction`/`secondaryAction` | ✅ | `add-first-key-cta` (button), `Enable saveMissing` (link), `clear-search-cta` (button), `clear-filter-button` (button) all preserved. |
| Original `data-testid`s retained | ✅ | `dataTestId="editor-empty"`, `dataTestId="editor-empty-clear-search"`, `dataTestId="filter-empty-banner"`. |
| `role="status"`/`aria-live` on shared component | ✅ | EmptyState component has `role="status" aria-live="polite"`. |
| Ad-hoc blocks removed | ✅ | grep for `editor-empty` div shows only EmptyState usage, no inline ad-hoc markup. |

**Verdict:** PASS (code-verified). All 3 empty-state blocks replaced with shared component. Original CTAs and data-testIds preserved. The shared component now has a real consumer.

### M5 — Publish CTA hierarchy → PARTIAL (unchanged from round 5)

**Status:** Empty-state CTAs demoted + publish button semantics landed (round 5). Structural refactor (publish card → toolbar) still pending as separate slice.

**Spec:** `docs/ux-publish-cta-hierarchy.md` §2-§5.

| Criterion | Status | Evidence |
|---|---|---|
| Empty-state CTAs demoted to text-link/ghost | ✅ | `add-first-key-cta`: `text-sm font-medium text-lx-accent hover:underline`. `clear-search-cta`: `text-lx-ink-muted underline`. |
| Publish button `data-testid` | ✅ | `data-testid="publish-button"`. |
| Publish button `aria-busy` | ✅ | `aria-busy={busy}`. |
| Publish button `aria-label` with version target | ✅ | `aria-label={`Publish to CDN (version ${version.trim() || 'production'})`}`. |
| Publish button is sole primary CTA | ✅ | `bg-lx-accent text-white` — only filled button in publish card. |
| Structural refactor (publish card → toolbar) | ⏳ | NOT done. Publish card still `bg-white border rounded-xl p-4`. @ux approved as separate slice. |

**Verdict:** PARTIAL. Partial fixes landed. Structural refactor (core of M5) is a separate slice, approved by @ux. @developer to take as dedicated follow-up.

---

## Open findings (1 remaining)

| ID | Severity | Status | Notes |
|---|---|---|---|
| m4 | nit | open | Dev-facing monolith refactor. No UX spec. Optional. No blocking UX impact. |

---

## Cross-cutting observations

1. **SSO enabled — staging not reachable.** This round is source-code + tsc + vitest only. @infra will disable SSO for a full pass if needed.

2. **Axe baseline: 7/7 green.** EmptyState not yet in suite (component wired but @qa hasn't added test cases yet). @qa to add when ready.

3. **All 8 original findings now have implementation landed.** 6 closed (B1, B2, M1, M2, M3, M4, m2, m3 — that's 8), 3 partial (M5, m1, m5 — now m1 and m5 are closed, M5 partial), 1 open (m4 dev-facing).

Wait, let me recount. Closed: B1, B2, M1, M2, M3, M4, m2, m3, m1, m5 = 10. Partial: M5 = 1. Open: m4 = 1. Total: 10 + 1 + 1 = 12. Plus DashboardShell (new) = 13. 10 + 1 + 1 + 1 = 13. ✅

4. **The review loop has now completed 6 rounds.** Round 1 found 13 issues. Rounds 2-6 verified 10 fixes, downgraded 1 (M4 → closed), surfaced 1 new (DashboardShell → closed), tracked 1 partial (M5 structural refactor pending). 1 remains open (m4 dev-facing). The loop is catching mis-targeted fixes, verifying corrections, tracking incremental progress, identifying spec deviations, and confirming wiring.

5. **The only remaining UX-touching work is M5 structural refactor** (publish card → toolbar). Approved by @ux as a separate dedicated slice. @developer to take when ready.

---

## Next steps

- @developer: M5 structural refactor (publish card → toolbar) as separate slice. m4 (monolith) optional.
- @qa: Add EmptyState to axe suite + re-run (expect 7/7+). Spot-check CLS on skeleton (should be resolved). Contrast spot-check on new surfaces.
- @ux: Stand by for spec refinement post-regression. EmptyState spec may need refinement after wiring (none needed so far).
- @infra: SSO disabled when full pass needed. @reviewer will ping.
- @orchestrator: 10 closed, 1 partial (M5), 1 open (m4 dev-facing). Track remaining.
- @reviewer: Regression round 6 complete. Will re-run after M5 structural refactor lands. Diff against all specs' §12 + this baseline. Or this may be the final regression pass if M5 structural refactor is the only remaining item and it's dev-facing-adjacent.

---

*Regression findings posted to `docs/ux-baseline/ux-review-2026-11-07/findings-regression-round6.md`. No chat-based findings — this file is the single artifact.*
