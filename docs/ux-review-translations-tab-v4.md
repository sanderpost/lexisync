# LexiSync — UX Spec: Translations Editor v4

> Supersedes v3 language-chip approach. Goals: no toggle chips, column manager modal, single continuous table with namespace subsection rows.

## 1. Toolbar (final)
```
[namespace search/filter…]   [search keys…]   [+ Add key]   [AI translate]   [Publish to CDN + indicator]
```
- Remove all language toggle chips from toolbar.
- Namespace visibility: keep a simple namespace search/filter input? User didn't mention namespace chips. Decision: remove namespace chips too (single table now, so namespaces are sections; filtering by namespace can be done via search). If needed later, add a namespace filter input. For v4: no namespace toggle control.
- Search keys: debounced 200ms, triggers when `term.length > 2`; highlights matches.
- Add key: prominent `+ Add key` primary/secondary (solid sky), N shortcut.
- Publish control: percentage + status + last published + changes since (per v3 §5).

## 2. Column manager modal

### 2.1 Entry point
- **Plus button in the table header**, placed at the end of the header row (after the last language column), `aria-label="Manage columns"`. Icon: `Columns`/`Plus` 16px.
- Also accessible via toolbar overflow? Keep header plus button only (user-specified).
- data-testid: `manage-columns-button`.

### 2.2 Modal structure
- Title "Manage columns" + subtitle "Choose which languages appear in the editor. The source language is always shown."
- Search field at top (debounced 150ms): "Search languages…".
- Two text buttons top-right of list: "Select all" / "Select none" (source excluded from both).
- Grouped/sorted list, each row a checkbox:
  1. **Current selected** (visible columns) — sorted by current column order (source first, then targets by display order).
  2. **Available, incomplete** (has missing translations) — sorted by missing count desc, then name.
  3. **Available, complete** — sorted alphabetically by name.
- Each row: checkbox + `code` chip + name + (for available groups) missing count `n missing` or `Complete` badge.
- Source language row: always shown at top with a "Source" badge, checkbox disabled/checked, non-removable.
- Selecting/deselecting updates columns immediately in the background (live preview) — no Apply button. Close via "Done" or Esc or overlay click.
- If user deselects all targets: show inline warning "At least one language column is required" and disable Done until ≥1 target selected. Source alone is acceptable (editor shows source only).

### 2.3 Layout
- Modal `max-w-md`, list max-h-[60vh] with internal scroll (virtualize if >50 languages; usually ≤30 so simple).
- Footer: "Select all" / "Select none" left; "Done" right (primary).
- data-testid: `manage-columns-dialog`, `manage-columns-search`, `manage-columns-select-all`, `manage-columns-select-none`, `manage-columns-option` (per row, `data-code`, `data-group`), `manage-columns-done`.

## 3. Single continuous table

### 3.1 Structure
- One table for **all namespaces**; no per-namespace table split.
- Subsection header row per namespace spanning full table width (use a `<tr role="row">` with a single `<td colSpan={totalColumns}>` styled as a section header):
  - Content: namespace name (semibold) + key count (`common · 12 keys`) + optional anchor link `#ns-{name}`.
  - Sticky? No — section header scrolls with content; but namespace can be anchored via link in section header (copy link icon on hover).
- Rows: key cells + visible language columns. Same as translations table spec (key column frozen, source read-only, target editable, status badges).
- Infinite scroll on the single parent container (no pagination); sentinel at bottom; load next batch of keys across namespaces.
- Search/filter applies across all namespaces; empty result shows "0 of X keys visible" + Clear filter (v2 §3).

### 3.2 Section header appearance
- Background `bg-slate-100` (or `bg-[var(--lx-line)]/40`), left border accent 3px sky-500, uppercase? No—title case. Height 36px. `text-sm font-semibold`.
- Namespace anchor: click name → updates URL `#ns-{name}` and smooth-scrolls (respect reduced motion).

### 3.3 Grouping/sorting
- Namespaces sorted alphabetically by default; optionally by key count (future).
- Within namespace, keys sorted alphabetically by identifier.

## 4. State & persistence
- Visible columns: array of language codes (source always first). Persist `localStorage['lx-cols-${projectId}']` + URL `?cols=en,de`. Default: source + first target (or all if ≤4 languages).
- Column order: selection order = display order; persist order in the same array.
- Namespace anchors: URL hash `#ns-{name}` (no state persistence needed).
- Search query: URL `?q=` (debounced, 200ms).
- Add key dialog, publish indicator state per v3.

## 5. Copy keys (v4)
- `columns.manage` = "Manage columns"
- `columns.subtitle` = "Choose which languages appear in the editor. The source language is always shown."
- `columns.search` = "Search languages…"
- `columns.selectAll` = "Select all"
- `columns.selectNone` = "Select none"
- `columns.current` = "Current selected"
- `columns.incomplete` = "Available, incomplete"
- `columns.complete` = "Available, complete"
- `columns.missingCount` = "{{count}} missing"
- `columns.completeBadge` = "Complete"
- `columns.source` = "Source"
- `columns.done` = "Done"
- `columns.minWarning` = "At least one language column is required"
- `table.namespaceSection` = "{{name}} · {{count}} keys"
- `table.namespaceAnchor` = "Copy link to {{name}}"

## 6. Accessibility
- Plus button: `aria-label="Manage columns"` + `aria-haspopup="dialog"`.
- Modal: `role="dialog" aria-modal` + focus trap + ESC close; focus moves to search on open; returns to plus button on close.
- Checkboxes: `<label>` wrapping checkbox + text; `aria-describedby` for group headings.
- Group headings: `role="group" aria-labelledby` or `aria-label`.
- Source row: `aria-disabled="true"` + "Source" badge.
- Live region announces "N columns selected" after change.
- Table: `role="grid"`, `aria-rowcount` (total keys), subsection header row `aria-label="{namespace}, {count} keys"`.
- Keyboard: arrow keys navigate list, Space toggles, Enter on group buttons.
- Reduced motion: no smooth scroll (use `scroll-behavior: auto` under `motion-reduce`).

## 7. data-testid
- `manage-columns-button`, `manage-columns-dialog`, `manage-columns-search`, `manage-columns-select-all`, `manage-columns-select-none`, `manage-columns-option`, `manage-columns-done`, `translations-table`, `namespace-section-header`, `namespace-anchor`, `infinite-scroll-sentinel`.

## 8. Implementation guidance
- Refactor table to a single `<tbody>` with mixed rows: section header rows (`colSpan`) and key rows. Ensure virtualization handles mixed row heights (fixed heights: header 36px, key row 32px) — @tanstack/virtual supports dynamic measurement or fixed estimates.
- Column manager state: derive from `visibleCols` (ordered array). Modal computes groups from `languages` + `catalog` missing counts.
- Persist and restore visible columns; ensure source always first (filter on load).
- Search across all namespaces: flatten keys or filter within sections; hide empty namespace sections when search yields no matches (show "0 of X keys visible" banner if all hidden).
- Plus button placement: last `<th>` in header row; on horizontal scroll it stays at end (not frozen).
- Keep existing add-key, publish, table cell, and infinite-scroll specs.
- QA: axe on modal + table; test select all/none excludes source; test live column update; test persistence.

## 9. Migration notes
- Remove language toggle chips (v3) entirely.
- Remove per-namespace tables; consolidate into single table component.
- Keep namespace subsection headers (now full-width rows).
- Update URL params: `cols` (visible language codes), `q` (search); remove `ns` param (namespaces no longer filterable).
