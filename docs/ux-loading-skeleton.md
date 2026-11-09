# LexiSync — UX Spec: Loading Skeleton (Catalog Editor)

> Scope: m2 (minor). Owner: @ux spec, @developer implement. Replaces text-only loading state with skeleton rows that communicate progress and prevent layout shift.

## 1. Route & placement
- Route: translation management view (catalog editor).
- Trigger: `if (!catalog)` — initial data fetch before catalog loads.
- Also applicable to: dashboard project list, settings panels, any list/table view with async data.

## 2. Layout + wireframe
```
┌──────────────────────────────────────┐
│ Toolbar (rendered immediately)       │
├──────────────────────────────────────┤
│ ┌──────┬──────────┬──────────┐      │
│ │ ░░░░ │ ░░░░░░░░ │ ░░░░░░░░ │      │  ← skeleton row (×6)
│ └──────┴──────────┴──────────┘      │
│ ┌──────┬──────────┬──────────┐      │
│ │ ░░░░ │ ░░░░░░░░ │ ░░░░░░░░ │      │
│ └──────┴──────────┴──────────┘      │
│ ... (6 rows, matching real row height)│
└──────────────────────────────────────┘
```
Skeleton rows match the real table's column widths and row height so there's no layout shift when data arrives.

## 3. Component decomposition
- `SkeletonRow` (or inline skeleton markup): renders N placeholder rows with `animate-pulse` gray bars.
- Reuse across views: dashboard, settings, editor. Could extract a generic `<SkeletonTable columns={n} rows={6} />` if used in 3+ places.
- Toolbar renders immediately (not skeletonized) so the user sees the shell.

## 4. Tokens & breakpoints
- Skeleton bar: `bg-slate-200` (or `bg-lx-line` once token migration lands on that surface) with `animate-pulse`.
- Row height: match real table row height (density-dependent: compact 32px, comfortable 40px, spacious 48px).
- Border: `border-b border-slate-100` between skeleton rows (matches real table).

## 5. States
- **Loading:** skeleton rows (6) + toolbar. `aria-busy="true"` on the table container.
- **Loaded:** real data replaces skeleton with no layout shift.
- **Error:** skeleton replaced by error state (see `docs/ux-empty-states.md` pattern — error variant with retry CTA).

## 6. Interaction & keyboard
- Skeleton is non-interactive. Focus is not moved during loading.
- If a screen-reader user lands on the page during load, the `aria-busy="true"` region announces "loading" (via `aria-live` on the container or the page's loading announcement).

## 7. State persistence
- N/A (transient loading state).

## 8. Accessibility
- Table container: `aria-busy="true"` during load, `aria-busy="false"` (or remove) when loaded.
- Skeleton bars: `aria-hidden="true"` (they're decorative).
- Screen-reader announcement: the container has `aria-live="polite"` with text "Loading translations…" (hidden visually or via `sr-only`) so screen readers announce progress.
- `prefers-reduced-motion`: disable `animate-pulse` (use static gray bars instead).

## 9. Copy keys
- `editor.loading` = "Loading translations…" (already exists; keep)
- `editor.loadingAria` = "Loading translations, please wait." (sr-only, for aria-live)

## 10. data-testid
- `editor-loading-skeleton`, `editor-skeleton-row`, `editor-skeleton-bar`.

## 11. Security/permissions
- N/A.

## 12. Implementation notes
- Replace `if (!catalog) return <div className="... text-slate-500">{t('editor.loading', ...)}</div>` with skeleton markup.
- Keep the toolbar rendered during load (don't skeletonize the whole page).
- Row count: 6 (matches a typical first page). Adjust if pagination default differs.
- If loading takes >3s, consider adding a spinner overlay or progress text ("Loading translations…") below the skeleton.
- @qa: verify no layout shift (CLS) when data replaces skeleton; verify `aria-busy` toggles; verify `prefers-reduced-motion` disables animation.