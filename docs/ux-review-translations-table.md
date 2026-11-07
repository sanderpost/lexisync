# LexiSync — UX Review: Translations Table

> Screenshot: namespace "common (1 key)", table with key `common.button.save`, en source + nl columns, empty inputs. User reports "something is wrong with the table."

## 1. Observed issues (likely)
- Empty inputs give no affordance: unclear whether they are editable, what the source value is, or whether the key is missing. No placeholder/hint.
- Only 2 columns shown (en, nl) with no indication of which is source vs target; no status (missing/stale/review).
- No row actions (copy source, history, delete key) and no selection.
- Table appears cramped; no sticky header/frozen first column; horizontal scroll unclear.
- "1 keys" pluralization bug ("1 keys" should be "1 key").
- No loading/empty distinction: an empty source value is ambiguous (missing vs intentionally blank).
- No progress/coverage indicator per language.

## 2. Recommendations

### 2.1 Column clarity
- Header row: source column marked with a "source" badge (e.g. `en · source`) in sky; target columns show language name + status dot.
- Each target column header shows coverage: `nl 0/1` (missing count) in muted text.
- Column width: key column min 240px (frozen), each language column min 200px, max 360px, resizable (drag handle) optional v2.

### 2.2 Cell affordance & status
- Empty target cell: placeholder text "Add translation…" (muted) inside input; input has subtle border on hover/focus only (not always bordered) to reduce noise; on focus show full border + sky ring.
- Source cell: read-only styling (slightly tinted bg `bg-slate-50`) with a copy icon button on hover ("Copy source").
- Status indicators per cell:
  - Missing: amber dot + `aria-label="Missing"` + placeholder "Missing".
  - Stale: orange ↻ icon + tooltip "Source changed; review needed".
  - Reviewed/approved: green check (optional).
  - Never show color alone; always icon + tooltip + aria-label.
- Row-level: if any target missing, row has left amber accent bar (2px) for quick scan.

### 2.3 Row actions
- Hover row reveals action cluster at end of key column: copy source, view history, delete key (⋯ menu). On mobile, actions in row's overflow menu always visible.
- Row selection checkbox (left of key) for bulk operations (translate selected, delete selected). Bulk action bar appears when ≥1 selected.

### 2.4 Key column
- Show key id in mono `common.button.save`; below it, optional description (muted, truncated) and namespace (if grouped view). Click key opens inspector drawer (Slice 2).
- Filter/search highlights matching substring.

### 2.5 Table chrome
- Sticky header (`position: sticky; top: 0`) with surface bg + shadow on scroll.
- Frozen first column (key) with right separator shadow when scrolled horizontally.
- Horizontal scroll container only inside grid; page does not scroll horizontally.
- Virtualized rows (Slice 2) for large key sets.
- Footer: "Showing X of Y keys" + missing count summary.

### 2.6 Empty / loading states
- Loading: skeleton rows (8).
- Empty namespace: "No keys in 'common'. Add your first key." + Add key CTA.
- Empty search: "No keys match '{q}'." + Clear search.
- Empty source value: show "—" (em dash) not blank, with tooltip "Source value empty".

### 2.7 Inline editing UX
- Click cell or Enter/F2 enters edit mode; input auto-selects text.
- Esc cancels; Enter saves (single-line) and moves down; Tab moves right.
- Optimistic save with subtle spinner; on error revert + toast + red border.
- Debounce auto-save? Recommend explicit save on blur + Enter to avoid partial; show "Unsaved" dot when dirty.

### 2.8 Pluralization & copy
- "1 key" not "1 keys"; use i18n pluralization `{{count}} key` / `{{count}} keys`.
- Column header aria-label includes language name.

### 2.9 Accessibility
- `role="grid"`, `aria-rowcount`, `aria-colcount`.
- Roving tabindex (Slice 2).
- Cell edit input `aria-label="{key} — {language}"`.
- Status icons have text alternatives.
- Color not sole indicator.

### 2.10 Performance
- Virtualized rows; only render visible + 8 overscan.
- Avoid re-rendering all rows on single cell edit (memoize row).

## 3. Concrete layout sketch
```
┌─ Toolbar: [ns: common ▾] [search…] [Columns (2)] [Add key] [AI translate] [Publish] ─┐
├──────────────────────────────────────────────────────────────────────────────────────┤
│ ☐ │ Key (frozen)              │ en · source      │ nl (0/1 missing) │   …          │
│───┼───────────────────────────┼──────────────────┼──────────────────┼──────────────│
│ ☐ │ common.button.save        │ Save             │ Add translation… │   ⋯          │
│   │   (description)           │                  │ ⚠ missing        │              │
└──────────────────────────────────────────────────────────────────────────────────────┘
Footer: Showing 1 of 1 keys · 1 missing in nl
```

## 4. Copy keys (additions)
- `table.source` = "source"
- `table.missing` = "Missing"
- `table.stale` = "Source changed — review"
- `table.addTranslation` = "Add translation…"
- `table.copySource` = "Copy source"
- `table.emptyValue` = "—"
- `table.keysCount` = "{{count}} key" / "{{count}} keys"
- `table.showing` = "Showing {{shown}} of {{total}} keys"
- `table.missingCount` = "{{count}} missing in {{lang}}"

## 5. data-testid
- `translations-table`, `table-header`, `table-row`, `table-cell`, `table-key`, `table-source-cell`, `table-target-cell`, `table-status-missing`, `table-status-stale`, `table-row-actions`, `table-footer`.

## 6. Implementation notes
- Apply status logic from existing CellMeta (origin, stale, reviewStatus). Map to UI badges.
- Virtualization already specified in Slice 2; ensure row memoization.
- Pluralization via i18next `_plural` suffix or `t(key, { count })`.
- Source column read-only; targets editable.
- Keep table as primary surface; panels collapsed (per translations tab review).
