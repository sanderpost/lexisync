# LexiSync — UX Spec: DashboardShell Accessible Name Fix

> Scope: New D5 finding from @infra's axe run (canvas-enabled) — `label-content-name-mismatch` in DashboardShell. Owner: @ux spec, @developer implement. Small, targeted fix.

## 1. Route & placement
- Component: `components/dashboard-shell.tsx` (16 a11y hits — most a11y-aware component, but one element fails accessible-name rule).
- Affected elements: likely an icon button or link where `aria-label` overrides visible text, or a button whose accessible name doesn't contain its visible label.

## 2. Layout + wireframe
N/A (no layout change).

## 3. Component decomposition
- Identify the element(s) flagged by axe. Common causes:
  - `<button aria-label="Close">` containing visible text "Dismiss" → mismatch.
  - `<a aria-label="Home">` containing visible text "Dashboard" → mismatch.
  - Icon button with `aria-label="Settings"` but visible tooltip text "Configure" → mismatch.
- Fix: ensure `aria-label` (if present) includes the visible text, or remove `aria-label` and rely on visible text + `aria-labelledby`.

## 4. Tokens & breakpoints
N/A.

## 5. States
N/A.

## 6. Interaction & keyboard
N/A (no interaction change).

## 7. State persistence
N/A.

## 8. Accessibility (core)
- Rule: `label-content-name-mismatch` (axe). The accessible name must contain the visible text content.
- Fix options (prefer in order):
  1. Remove `aria-label` if visible text is sufficient (rely on text content).
  2. If an icon needs a label, use `aria-label` that starts with or contains the visible text (e.g., visible "Settings" + aria-label "Settings menu").
  3. If the element is icon-only, ensure visible text is in a visually-hidden span (`sr-only`) so it's both visible-to-screen-reader and part of the name.
- Do not use `aria-label` to replace visible text with different wording.

## 9. Copy keys
N/A (no new copy — fix is structural).

## 10. data-testid
- Preserve existing `data-testid` attributes; add none.

## 11. Security/permissions
N/A.

## 12. Implementation notes
- Run axe after fix: `npx vitest run components/a11y.test.tsx` — DashboardShell must pass (3/3, not 2/3).
- @qa verifies: axe re-run shows 3/3 green; manual check that screen reader announces the visible label.
- @reviewer: include in regression pass as a new finding to verify (was not in original findings.md — surfaced by canvas-enabled axe).