# LexiSync — UX Spec: Translations Tab v2 (Major Refactor)

> Replaces translations tab review. Comprehensive. Focus: search, filters, columns, namespaces, infinite scroll, Add key CTA.

## 1. Layout overview
```
┌─ Editor toolbar (sticky) ──────────────────────────────────────────────────────┐
│ [ns anchor: common ▾]  [visible namespaces toggle]  [visible languages tags]   │
│ [search (debounced)]   [Add key ✚] (CTA)   [AI translate]  [Publish]          │
├───────────────────────────────────────────────────────────────────────────────┤
│ Parent scroll container (infinite scroll across all namespaces)                │
│  ┌ Namespace: common (12 keys) ──────────────────────────────────────────┐    │
│  │ table (keys × visible languages)                                       │    │
│  └───────────────────────────────────────────────────────────────────────┘    │
│  ┌ Namespace: auth (8 keys) ─────────────────────────────────────────────┐    │
│  │ table                                                                  │    │
│  └───────────────────────────────────────────────────────────────────────┘    │
│  … infinite load more …                                                     │
└───────────────────────────────────────────────────────────────────────────────┘
```
- Toolbar sticky at top of editor view (below global top bar). Height 48px (compact) / 52px.
- Parent scroll container: `overflow-y-auto`, contains all namespace sections. No pagination; infinite scroll loads more keys per namespace in batches.

## 2. Search
- Input with placeholder "Search keys…" + search icon. Debounce 200ms.
- Trigger search when `term.length > 2` (or immediately on Enter). Below threshold, show all keys (no filtering).
- Highlight matched substring in key id and values (`<mark>`).
- Clear button (×) when non-empty.
- While debouncing: subtle spinner in input.
- Results count shown in footer: "X of Y keys visible" (see § empty states).

## 3. Empty states
- Truly empty project (0 keys total): centered empty state with "No keys yet" + sync prompt + "Add your first key" CTA (per translations table review).
- Empty due to filter (keys exist but search/columns/namespaces filter yields 0): 
  - Inline banner (not centered full empty): "0 of {total} keys visible" + [Clear filter] button + [Clear search] if search active.
  - Do NOT show "add first key" here.
- data-testid: `filter-empty-banner`, `clear-filter-button`.

## 4. Columns control (visible languages)
- Replace the "Columns" button with a `LanguageMultiSelect` (shared component) rendered inline as a tag field:
  - Shows selected language chips inside the control; clicking opens dropdown to toggle.
  - Source language always included (disabled chip, non-removable).
  - Changes apply immediately (no separate Apply button) but debounce re-render 100ms to avoid jank.
  - Persist selection per user+project (localStorage `lx-cols-${projectId}`) + URL `cols=en,de`.
  - Default: source + first target (or all if ≤4).
- Label: "Visible languages" (muted, small) above or as placeholder "Languages".
- data-testid: `visible-languages-control`.

## 5. Filters removed
- Remove status filter (missing/stale/all) and language filter dropdowns. Keep search only.
- Rationale: columns control + search cover 90% of use cases; status filtering can be added later as a chip toggle if needed. Reduces toolbar clutter.

## 6. Namespaces as anchors + visible namespaces toggle
- Each namespace is a section with an anchor id `#ns-{name}` and a heading "Namespace: {name} ({count} keys)".
- Top toolbar includes a "Namespaces" control: a multiselect tag field (reuse `LanguageMultiSelect`? No—use a simpler `NamespaceMultiSelect` or the same component generalized). Shows selected namespace chips; dropdown lists all namespaces with counts. Selecting toggles visibility of that namespace section.
- Default: all namespaces visible.
- Clicking a namespace chip in toolbar scrolls to that section (smooth scroll) and focuses heading.
- Section heading has an anchor link icon (copy link) on hover.
- data-testid: `namespace-anchor`, `visible-namespaces-control`, `namespace-section`.

## 7. Infinite scroll (parent container)
- Remove pagination controls.
- Parent scroll container loads keys in batches (e.g. 50 per namespace, or global 100) as user scrolls; use IntersectionObserver on a sentinel at bottom.
- Show "Loading more…" spinner at bottom while fetching; "All keys loaded" when done.
- Maintain scroll position on filter changes? Reset to top on search (acceptable).
- Virtualization still applies per namespace table (Slice 2).

## 8. Add key CTA
- Button "Add key" with icon (Plus) and highlighted styling: `bg-sky-600 text-white hover:bg-sky-700` (primary), h-10, icon left. Not secondary.
- Keyboard shortcut `N` (when not in input) opens Add key dialog (per add-key spec).
- data-testid: `add-key-button` (keep).

## 9. Other toolbar controls
- AI translate: secondary button, opens dialog.
- Publish: primary? Actually Publish is the most important final action; make it primary sky-600 too? To avoid two primaries, make Add key secondary (outline) and Publish primary. But user asked Add key highlighted CTA. Compromise: Add key = solid sky (primary) only when empty state? Hmm. Decision: Publish remains primary (solid sky) because it's the terminal action; Add key = solid slate/indigo? Let's define: Add key = `bg-sky-500` solid (highlighted) and Publish = `bg-emerald-600` solid (success color) to distinguish. Or keep both sky but Add key outline with icon. User explicitly wants highlighted CTA with icon for Add key. I'll make Add key solid sky-600 and Publish solid emerald-600 (publish = go live). Document this choice.
- Language switcher stays in global top bar.

## 10. Accessibility
- Search input `type="search"`, `aria-label`.
- Infinite scroll sentinel has `aria-live="polite"` "Loading more keys".
- Namespace anchor links keyboard focusable; smooth scroll respects reduced motion.
- Visible languages/namespaces controls follow LanguageMultiSelect a11y spec.

## 11. Copy keys (additions)
- `translations.search` = "Search keys…"
- `translations.visibleLanguages` = "Visible languages"
- `translations.visibleNamespaces` = "Visible namespaces"
- `translations.filterEmpty` = "0 of {{total}} keys visible"
- `translations.clearFilter` = "Clear filter"
- `translations.clearSearch` = "Clear search"
- `translations.loadingMore` = "Loading more…"
- `translations.allLoaded` = "All keys loaded"
- `translations.addKey` = "Add key"

## 12. data-testid
- `translations-toolbar`, `translations-search`, `visible-languages-control`, `visible-namespaces-control`, `add-key-button`, `filter-empty-banner`, `clear-filter-button`, `namespace-section`, `namespace-anchor`, `infinite-scroll-sentinel`, `loading-more`.

## 13. Implementation notes
- Debounce search 200ms; threshold >2.
- Infinite scroll: use IntersectionObserver; page size 50 global or per-namespace. Avoid rendering all namespaces' full tables at once if huge; but namespaces are sections; virtualize each table.
- Persist visible languages/namespaces in localStorage + URL (cols, ns).
- Remove old status/language filters and pagination components (or leave behind flag until QA).
- Combine with prior specs (add-key editor, language multiselect, table review).
