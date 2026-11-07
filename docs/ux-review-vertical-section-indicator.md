# LexiSync — UX Spec: Vertical Section Indicator (Key Path Bars)

> Visual: small horizontal bars representing namespace/subnamespace levels for a key path.
> Example: key `common.z.a` → bars `[namespace: common] — [subnamespace: a] — [subnamespace: z]` (segments sorted within path).

## 1. Concept & placement
- A compact inline indicator shown in the **key column** of the translations table (left of the key text) and optionally in the **inspector drawer** for the selected key.
- It visualizes the hierarchical path of a key identifier (dot-separated) as a chain of small horizontal bars, one per segment, colored by depth.
- Purpose: help editors scan/filter by section; make deep key paths legible; support grouping/sorting by namespace/subnamespace.
- Not a navigation sidebar by default; an inline affordance. A larger "section navigator" variant (§6) can be added later.

## 2. Parsing & sorting
- Split key identifier on `.` → segments. First segment = namespace; rest = subnamespaces.
- Bars render in **path order** (namespace first, then subnamespaces in original order) by default. An optional `sortSegments` prop sorts subnamespace segments alphabetically (as in example: a before z) for display only; original key unchanged.
- Empty segments skipped. Max 6 bars; if more, collapse middle with `…` (e.g. `common … z`).

## 3. Visual spec
- Each bar: height 6px, min-width 12px, max-width 48px (scales with segment length? no—fixed width per level for alignment; label on hover).
- Colors by depth (use existing palette): depth0 slate-400, depth1 sky-400, depth2 indigo-400, depth3 violet-400, depth4+ slate-300. Source column? bars in key column only.
- Bars connected by a 1px slate-200 line (12px gap) to suggest hierarchy.
- Hover a bar: tooltip "{level}: {segment}" (e.g. "subnamespace: a"). Focusable via keyboard (tab into bar group? optional).
- Container: `inline-flex items-center gap-1`, `aria-hidden="true"` if purely decorative; otherwise expose as text.
- Reduced motion: no animation.

## 4. Variants
- **Inline (table key cell):** bars 6px high, compact, left of key text. Hidden on very small screens? Keep but shrink to 4px.
- **Inspector (selected key):** larger bars 8px high with visible labels under each bar; acts as a breadcrumb. Clicking a bar filters the table to that namespace/subnamespace (optional, v2).
- **Section navigator (optional, future):** vertical list of bars on the left rail of the table grouping rows; highlights current scroll section. Out of scope for v1; spec note only.

## 5. Accessibility
- The indicator is decorative by default (`aria-hidden="true"`) because the key text already conveys the path. If used as filter control, each bar becomes a button with `aria-label="Filter by {segment}"`.
- Color not sole indicator: bars have distinct lengths? Keep lengths fixed but add tooltip + (in inspector) labels.
- Contrast: bars on white canvas; slate-300 may be low—use slate-400 minimum for depth4+.

## 6. Copy & i18n
- Tooltips use raw segment names (no translation needed) but level labels localized:
  - `section.namespace` = "Namespace"
  - `section.subnamespace` = "Subnamespace"
  - `section.level` = "Level {{n}}"

## 7. data-testid
- `section-indicator`, `section-bar` (per bar, `data-segment`, `data-depth`), `section-ellipsis`.

## 8. Implementation notes
- Component: `components/section-indicator.tsx` with props:
  ```ts
  { keyId: string; sortSegments?: boolean; variant?: 'inline' | 'inspector'; onSegmentClick?: (segment, depth) => void }
  ```
- Derive segments via `keyId.split('.')`; memoize.
- Use for grouping/sorting: table can group rows by first segment; indicator makes groups visible.
- No new deps.
- Unit tests: parsing, sorting, collapse >6, aria-hidden default.

## 9. Interaction with other specs
- Works with translations table v2 (key column), add-key editor (preview of path), and column/namespace filters.
- If `onSegmentClick` provided, bar becomes a button and filters by that segment.
