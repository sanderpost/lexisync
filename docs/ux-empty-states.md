# LexiSync — UX Spec: Unified Empty States

> Scope: m1 + m5 (minor). Owner: @ux spec, @developer implement. Consolidates three inconsistent empty-state blocks into one component.

## 1. Route & placement
- Route: translation management view (catalog editor). Also reusable in dashboard, project list.
- Component: new shared `EmptyState` (gap identified in inventory).

## 2. Layout + wireframe
```
┌──────────────────────────────────────┐
│           [Icon 48px]                │
│         Heading (text-lg semibold)    │
│     Body (text-sm, slate-600, max 40ch)│
│        [Primary CTA button]          │
│        [Secondary text link]         │
└──────────────────────────────────────┘
```
Centered, consistent spacing (`py-12 px-4`), max-width `max-w-sm`.

## 3. Component decomposition
- `EmptyState` props: `variant: 'no-data' | 'no-results' | 'filtered-empty'`, `title`, `body`, `primaryCta?`, `secondaryCta?`, `icon?`.
- Internally selects icon + default copy per variant; caller can override.

## 4. Tokens & breakpoints
- Icon: `slate-400`, 48px. Heading: `slate-900`. Body: `slate-600`. CTA: primary for no-data, ghost/text for no-results and filtered-empty.

## 5. States (this spec IS the states spec)
- **no-data** (no keys at all): icon `FileText`, heading "No keys yet", body "Sync keys from your app or enable saveMissing to auto-create them.", primary CTA "Copy sync command", secondary "Enable saveMissing".
- **no-results** (search matched nothing): icon `Search`, heading "No keys match '{{q}}'", body "Try a different search term or clear the filter.", primary CTA "Clear search".
- **filtered-empty** (filters yield 0): icon `Filter`, heading "No keys match these filters", body "Adjust or clear your filters to see more keys.", primary CTA "Clear filters".

## 6. Interaction & keyboard
- CTA button is focusable with visible focus ring. Enter activates.

## 7. State persistence
- N/A.

## 8. Accessibility
- Container: `role="status"` (so screen readers announce when content changes).
- `aria-live="polite"` on the container.
- Icon: `aria-hidden="true"`.
- CTA has accessible name (button text).

## 9. Copy keys
- `empty.noKeys` = "No keys yet"
- `empty.noKeysBody` = "Sync keys from your app or enable saveMissing to auto-create them."
- `empty.copySync` = "Copy sync command"
- `empty.enableSaveMissing` = "Enable saveMissing"
- `empty.noResults` = "No keys match '{{q}}'."
- `empty.clearSearch` = "Clear search"
- `empty.filteredEmpty` = "No keys match these filters"
- `empty.clearFilters` = "Clear filters"

## 10. data-testid
- `empty-state`, `empty-state-icon`, `empty-state-title`, `empty-state-body`, `empty-state-primary-cta`, `empty-state-secondary-cta`.

## 11. Security/permissions
- N/A.

## 12. Implementation notes
- Replace the three separate blocks in `catalog-editor.tsx` (lines ~empty-state, ~no-results, ~filter-empty-banner) with `<EmptyState variant=... />`.
- Also extract from dashboard/project list if they improvise empty states.
- @qa verifies: distinction between no-data and no-results is perceptible (different icon + copy + CTA).