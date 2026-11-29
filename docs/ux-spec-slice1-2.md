# LexiSync — Design Spec: Slice 1 (Shell & Layout) + Slice 2 (Editor)

> Owner: UX. Implements: developer. Review: QA (axe + smoke), reviewer (a11y/security).
> Source of truth for UX: `docs/ux-refactor-plan.md` (principles, IA). This doc is the concrete handoff spec.

---

## 0. Global design tokens (add to `tailwind.config.js` + `globals.css`)

### 0.1 Spacing scale (4px base, Tailwind defaults; dense views use these)
| Token | Value | Use |
|---|---|---|
| `space-0.5` | 2px | hairline gaps inside cells |
| `space-1` | 4px | icon-to-label, chip padding |
| `space-2` | 8px | control padding, row gap (compact) |
| `space-3` | 12px | section padding, comfortable row gap |
| `space-4` | 16px | page gutter (desktop) |
| `space-6` | 24px | section separation |
| `space-8` | 32px | page top/bottom (non-dense only) |

Dense views: `px-4 py-3` (per plan §3). Comfortable: `px-6 py-4`. Never `p-4 sm:p-6 lg:p-8` in editor.

### 0.2 Radius / elevation
- Controls: `rounded-md` (6px).
- Cards/panels: `rounded-lg` (8px).
- Sheets/modals: `rounded-t-2xl` (mobile) / `rounded-xl` (desktop).
- Elevation: `shadow-sm` cards, `shadow-lg` drawers/modals. No layered shadows.

### 0.3 Color (reuse existing CSS vars; no new palette)
- Canvas `--lx-canvas` (#f4f1ea), surface `--lx-surface` (#fffcf7), line `--lx-line` (#e7e2d8).
- Accent sky-600 for active nav / primary actions.
- Status: emerald-600 success, amber-600 warning, rose-600 error, slate-500 muted.
- Dark rail: slate-900 bg, slate-300 text, sky-600 active.

### 0.4 Typography
- Base 14px (Tailwind `text-sm`) in dense views; 16px (`text-base`) comfortable/marketing.
- Mono for keys/ids: `font-mono text-xs`.
- Tabular nums for counts: `tabular-nums`.

### 0.5 Motion
- Transitions 150–200ms ease-out for rail width, drawer slide. No bouncy easing. Respect `prefers-reduced-motion`.

---

## 1. Slice 1 — Shell & Layout

### 1.1 Breakpoints (Tailwind defaults, explicit)
| Name | Min width | Layout |
|---|---|---|
| `xs` (base) | 0 | Mobile: bottom nav, single column, no rail |
| `sm` | 640px | Mobile sheet wider; toolbar wraps |
| `md` | 768px | Desktop rail appears; bottom nav hidden |
| `lg` | 1024px | Rail expanded default OK; inspector drawer can be pinned |
| `xl` | 1280px | Full editor grid (≥6 language columns visible) |
| `2xl` | 1536px | Extra gutter; no max-width cap on editor |

Rules:
- Rail: hidden below `md` (mobile drawer instead).
- Bottom nav: visible below `md` only.
- Top bar: always visible, height 48px (`h-12`).
- Inspector drawer: overlay below `lg`, pinned panel ≥ `lg`.

### 1.2 Icon rail (desktop)
- Collapsed width: **48px** (`w-12`). Expanded: **224px** (`w-56`).
- Transition: `transition-[width] duration-200 ease-out`.
- Expand triggers: hover (desktop) OR pinned (persisted `lx-rail-pinned`).
- Nav item: 36px height (`h-9`), icon 18px, label appears when expanded.
- Active item: `bg-sky-600 text-white`; inactive `text-slate-300 hover:bg-slate-800`.
- Focus ring: `focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900`.
- Brand mark: 32×32 `LX` chip, top-left.
- Bottom block: org name + plan + user + sign out, collapses to avatar when collapsed.

Wireframe (desktop, collapsed):
```
┌──┬──────────────────────────────────────────────┐
│LX│  [⌘K search…………………]  [Readiness] [Lang ▾]     │  <- top bar h-12
│  │──────────────────────────────────────────────│
│🏠│                                              │
│🔑│              main content                    │
│💳│         (editor grid fills viewport)         │
│🛡│                                              │
│  │                                              │
│  │                                              │
│👤│                                              │
└──┴──────────────────────────────────────────────┘
 48px
```

### 1.3 Top bar
- Height 48px, sticky, `bg-white/90 backdrop-blur`, bottom border `border-slate-200/80`.
- Layout (left→right): mobile menu trigger (md:hidden) · command-palette slot (flex-1, min-w-0) · readiness-badge slot (shrink-0) · LanguageSwitcher (shrink-0).
- Command palette slot: full-width search input trigger, `max-w-xl` centered on xl; placeholder `t('palette.placeholder', {defaultValue:'Search or jump to… (⌘K)'})`.
- Readiness badge slot: single compact badge (see Slice 3, placeholder here).

### 1.4 Mobile bottom nav
- Height 56px (`h-14`), fixed bottom, 4 items + "More".
- Each item: icon 20px + label 11px, stacked, `flex-1`.
- Active: `text-sky-600`; inactive `text-slate-500`.
- Main content gets `pb-16 md:pb-0` (already) to avoid overlap.
- Safe area: add `pb-[env(safe-area-inset-bottom)]` on nav.

### 1.5 Mobile drawer / "More" sheet
- Drawer: left slide, width `min(18rem, 88vw)`, overlay `bg-slate-900/50`.
- More sheet: bottom sheet, `rounded-t-2xl`, drag handle 4×40px bar.
- Focus trap + ESC close + body scroll lock (already). Add `role="dialog" aria-modal="true"`.

### 1.6 Command palette slot contract
- Component: `<CommandPalette />` (to be built Slice 1 or 3). Slot accepts any React node.
- Trigger: global `⌘K` / `Ctrl+K` opens; `/` in non-input context focuses search.
- Minimum: input + grouped list (Navigation, Actions, Projects). Keyboard: ↑↓ navigate, Enter select, Esc close.
- `data-testid="command-palette"`, `data-testid="command-palette-input"`, `data-testid="command-palette-item"`.

### 1.7 data-testid additions (Slice 1)
- `desktop-rail`, `desktop-rail-nav`, `rail-pin-toggle`, `mobile-bottom-nav`, `mobile-more-sheet`, `top-bar`, `command-palette-slot`, `readiness-badge-slot`, `language-switcher`.
- Nav items keep `nav-${href}`.

### 1.8 A11y requirements (Slice 1)
- Rail: `<nav aria-label="Primary">`; active link `aria-current="page"`.
- Mobile nav: `<nav aria-label="Mobile navigation">`.
- Top bar: `<header>` landmark.
- All icon-only buttons have `aria-label` (localized).
- Focus visible on every interactive element (no `outline-none` without replacement).
- Skip link: add `<a href="#main" className="sr-only focus:not-sr-only ...">Skip to content</a>` as first child of shell.
- Color contrast ≥ 4.5:1 for text on slate-900 rail (slate-300 on slate-900 = 9.5:1 OK; slate-500 would fail — avoid).
- Reduced motion: gate rail width transition and drawer slide behind `motion-safe:`.

---

## 2. Slice 2 — Editor

### 2.1 Component decomposition
Extract from `catalog-editor.tsx` (~2100 LOC) into:
- `components/editor/editor-toolbar.tsx` — namespace/lang filters, density toggle, search, save/publish actions.
- `components/editor/editor-grid.tsx` — virtualized table (rows + header).
- `components/editor/editor-inspector.tsx` — right drawer: selected key details, history, meta.
- `components/editor/editor-shell.tsx` — orchestrates data fetching, URL state, keyboard.

`catalog-editor.tsx` becomes thin wrapper importing `EditorShell`.

### 2.2 Density toggle
- Values: `comfortable` (default) | `compact`.
- Persisted: `localStorage['lx-editor-density']` + URL param `?density=compact`.
- Row height: comfortable 40px, compact 28px.
- Cell padding: comfortable `px-3 py-2`, compact `px-2 py-1`.
- Font: comfortable `text-sm`, compact `text-xs`.
- Toggle control in toolbar: segmented button with icons (Rows icon). `data-testid="density-toggle"`, `aria-pressed`.

### 2.3 Virtualized grid
- Use `@tanstack/react-virtual` (add dependency) or windowing via `react-window`. Prefer `@tanstack/react-virtual` (React 19 compatible, headless).
- Virtualize **rows** only (keys). Columns (languages) rendered fully (typically ≤12). Horizontal scroll container for many columns.
- Sticky header row (`position: sticky; top: 0`) with `z-10`, background surface.
- Frozen first column (key id/identifier): `position: sticky; left: 0; z-20`, with right shadow separator when scrolled.
- Row height from density token (fixed for virtualizer).
- Overscan: 8 rows.
- `data-testid="editor-grid"`, `data-testid="editor-row"` (per row, `data-key-id`), `data-testid="editor-cell"` (per cell, `data-lang`).

### 2.4 Keyboard navigation
- Arrow Up/Down: move row selection.
- Arrow Left/Right: move column (language) focus.
- Enter / F2: enter edit mode on focused cell.
- Esc: cancel edit / exit edit mode.
- Tab: move to next editable cell (row-major); Shift+Tab previous.
- Cmd/Ctrl+S: save current cell (blur + persist); toast confirmation.
- `/`: focus search/filter input.
- `?`: open shortcuts overlay.
- Home/End: first/last column in row; Cmd+↑/↓: first/last row.
- Space: toggle row selection (for bulk).
- All shortcuts disabled when focus is in an input/textarea (except Esc, Cmd+S).

Shortcuts overlay: modal listing all shortcuts, `data-testid="shortcuts-overlay"`.

### 2.5 URL state (shareable)
Query params on `/dashboard/projects/[id]` (or `?view=editor`):
| Param | Values | Default |
|---|---|---|
| `ns` | namespace name | first namespace |
| `lang` | comma list of visible language codes | all |
| `q` | search query | '' |
| `density` | `comfortable` \| `compact` | `comfortable` |
| `row` | selected key id | none |
| `col` | focused language code | source lang |
| `missing` | `1` to filter missing-only | off |

Use `useSearchParams` + `router.replace` (shallow) on change; debounce 150ms. Back/forward restores. Persist density to localStorage too (URL wins on load if present).

### 2.6 Editor toolbar
Left cluster: namespace select · language multi-select (chips) · search input (with `/` hint) · "Missing only" toggle.
Right cluster: density toggle · "Translate missing" (secondary) · "Publish" (primary, opens PublishDialog — Slice 3).
Toolbar height 44px, sticky under top bar? No — top of editor view, scrolls with content? Keep sticky within editor view: `sticky top-0 z-10 bg-surface` (below global top bar). Actually editor view is main content; toolbar sticky at top of main.

### 2.7 Editor inspector (right drawer)
- Width 320px (`w-80`) when pinned (≥lg), overlay sheet on smaller.
- Content: selected key id, namespace, source value, per-language status (origin, stale, revision), history link, "View in CDN" link.
- Empty state: "Select a key to see details" + keyboard hint.
- `data-testid="editor-inspector"`, `data-testid="inspector-empty"`.

### 2.8 Empty / error / loading states
- Loading: skeleton rows (8) with shimmer; `data-testid="editor-loading"`.
- Empty (no keys): illustration-free empty state: "No keys in this namespace. Add your first key." + "Add key" button. `data-testid="editor-empty"`.
- Empty (filter no results): "No keys match your filters." + clear filters button.
- Error: inline banner with retry; `data-testid="editor-error"`.

### 2.9 A11y (Slice 2)
- Grid: `role="grid"`, header `role="row"`, cells `role="gridcell"`, row `role="row"` with `aria-selected`.
- Roving tabindex: only focused cell has `tabindex=0`; others `-1`. Arrow keys move focus.
- Editable cell: `aria-label="{key} — {language}"`, `aria-live="polite"` region announces save.
- Focus management: entering edit mode focuses input and selects text.
- Color not sole indicator: missing cells show icon (⚠) + amber bg; stale shows ↻; use `aria-label`.
- Virtualized list: announce row count via `aria-rowcount` on grid.
- Shortcuts overlay: focus trap, ESC, `role="dialog" aria-modal`.

### 2.10 Performance targets
- Initial grid render (1000 keys × 6 langs) < 100ms after data load.
- Scroll: 60fps (virtualizer).
- Cell save round-trip: optimistic update, revert on error, toast.

---

## 3. Acceptance (slices)

Slice 1:
- Rail collapsed 48px / expanded 224px, pin persisted.
- Mobile bottom nav 4+more, sheet works.
- Top bar slots render provided children.
- Skip link + focus rings + reduced motion.
- `data-testid`s present.

Slice 2:
- Editor renders grid with virtualization; density toggle switches row height.
- Keyboard nav + shortcuts overlay.
- URL params round-trip (share link restores state).
- Empty/loading/error states.
- axe (via QA) no critical violations.

## 4. Implementation notes for developer
- Add deps: `@tanstack/react-virtual` (Slice 2). No new UI lib.
- Keep old `catalog-editor.tsx` until new stable (feature flag `NEXT_PUBLIC_EDITOR_V2=1` optional); QA can toggle. Plan §7.
- All new copy via `t(key, { defaultValue })` in `dashboard` or new `editor` namespace. Add keys to locale files.
- Maintain `data-testid` for automation (plan §4, §7).
- Do not remove old components until Slice 6 sign-off.
