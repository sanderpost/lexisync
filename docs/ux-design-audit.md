# LexiSync — Design System & Layout Audit

> Scope: dashboard shell, project pages, translations tab, project settings. Goal: cleaner layout, consistent button placement/affordances, aligned controls.

## 1. Current audit (before)

### 1.1 Dashboard shell
- Rail: 48px collapsed / 224px expanded (good), but transition jitter on navigation (fixed in shell-slide spec).
- Top bar 48px, slots fine.
- Mobile bottom nav 56px + safe area (good).

### 1.2 Project pages
- `/dashboard` projects grid: `p-4 sm:p-6 lg:p-8` (inconsistent with settings `p-4 sm:p-6 lg:p-8` too — okay but heavy). Cards `p-5 sm:p-6`, gap `gap-4 sm:gap-6`; title `text-2xl sm:text-3xl`.
- Inconsistency: cards use `border-[var(--lx-line)] bg-[var(--lx-surface)]` while settings cards use `border-lx-line bg-white`. Mixed surface tokens.
- Button placement: "Add project" is a dashed card in the grid (good) but not in header.

### 1.3 Translations tab
- Toolbar crowded: namespace dropdown, columns panel/button, add language, add key, AI translate, publish. Inconsistent heights (some h-9, some h-10) and gaps.
- Panels stacked above table waste vertical space.
- Language chips `en — English` too wide; no namespace toggle.

### 1.4 Project settings
- `max-w-3xl p-4 sm:p-6 lg:p-8`; cards `bg-white` (not surface token), `rounded-xl` vs projects `rounded-xl` (okay) but translations cards `rounded-lg` (inconsistent radius).
- Save button placement: inline after reference language select, not in card footer. Some cards have footer actions, some don't.
- Danger zone card separate (good).

## 2. Design tokens

### 2.1 Spacing scale (4px base)
| Token | Value | Use |
|---|---|---|
| `space-1` | 4px | icon gap, chip padding-x |
| `space-2` | 8px | inline control gap, card padding (compact) |
| `space-3` | 12px | control vertical padding, row gap |
| `space-4` | 16px | page gutter (mobile), card padding |
| `space-6` | 24px | page gutter (desktop), section gap |
| `space-8` | 32px | page top/bottom (comfortable pages) |
| `space-10` | 40px | empty state padding |

Rule: pick ONE page gutter per breakpoint, don't mix `p-4 sm:p-6 lg:p-8` with `p-6`. Standard: **page `px-4 sm:px-6 lg:px-8 py-6`**, cards `p-4 sm:p-6`.

### 2.2 Radius
- `rounded-md` (6px): inputs, small buttons, chips.
- `rounded-lg` (8px): cards, dropdowns, dialogs.
- `rounded-xl` (12px): large cards/empty states only.
- Never mix `rounded-xl` and `rounded-lg` for same-level cards.

### 2.3 Typography
| Level | Class | Use |
|---|---|---|
| Page title | `text-2xl font-semibold` | h1 |
| Section title | `text-lg font-semibold` | card/section h2 |
| Card title | `text-base font-semibold` | h3 |
| Body | `text-sm` | paragraphs |
| Muted | `text-sm text-slate-500` | secondary |
| Mono | `font-mono text-xs` | keys, ids |
| Numeric | `tabular-nums` | counts, percentages |

### 2.4 Control sizes
| Control | Height | Padding | Font |
|---|---|---|---|
| Button (md) | 40px (`h-10`) | `px-4` | text-sm |
| Button (sm) | 32px (`h-8`) | `px-3` | text-xs |
| Input | 40px | `px-3 py-2` | text-sm |
| Select | 40px | `px-3 py-2` | text-sm |
| Chip | 28px (`h-7`) | `px-2` | text-xs font-mono |
| Icon button | 40px | — | — |

All toolbar controls 40px. Row/cell controls can be 32px.

### 2.5 Color / surface
- Canvas `--lx-canvas`, surface `--lx-surface` (cards), line `--lx-line`.
- Use `bg-[var(--lx-surface)]` everywhere; do NOT use `bg-white` for cards (settings currently does). Inputs can be `bg-white`.
- Accent sky-600 primary; emerald-600 success/publish; rose-600 danger; slate-500/600 muted.

## 3. Button hierarchy & placement conventions

### 3.1 Hierarchy
1. **Primary** (solid sky-600): one per screen — the terminal action (Publish, Save, Create). 
2. **Secondary** (outline slate-200, text slate-700): supporting actions (Add key, AI translate, Add language).
3. **Tertiary** (text link sky-600): low-emphasis (Cancel, Clear, View).
4. **Destructive** (solid rose-600): delete/revoke/remove (danger zone only).
5. **Icon button** (ghost): row actions, toolbars.

### 3.2 Placement rules
- **Toolbar**: primary action at far right; secondary actions to its left; search/filters left. Never scatter primary actions.
- **Card**: title + optional description at top; actions in card footer (right-aligned), separated by `border-t` if the card has multiple actions.
- **Dialog**: Cancel left, primary right; destructive variant uses rose. Sticky footer on long dialogs.
- **Empty state**: single primary CTA centered.
- **Page header**: title left; page-level primary action right (e.g., "New project").

### 3.3 Affordances
- Solid button = primary action; outline = secondary; text = tertiary; dashed card = add/create in grid context.
- Buttons with icons: icon 16px + 8px gap + label. Never icon-only without `aria-label` + tooltip.
- Disabled: `opacity-50 cursor-not-allowed` + `aria-disabled`; loading: spinner + `aria-busy`.

## 4. Grid & alignment

### 4.1 Page grid
- Content max-width: `max-w-3xl` (forms/settings), `max-w-5xl` (tables/catalog), `max-w-none` (editor grid).
- Page gutter: `px-4 sm:px-6 lg:px-8`.
- Vertical rhythm: header `mb-6`, sections `space-y-6`, cards `space-y-4`.

### 4.2 Card grid
- Projects: `grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4`.
- Cards aligned to same height (`items-stretch`), equal padding `p-4 sm:p-6`.

### 4.3 Toolbar
- Height 48px (single row) or 52px (wrapped); controls aligned to center; gap `gap-2`; search `min-w-0 flex-1 max-w-sm`; right cluster `ml-auto flex items-center gap-2`.

### 4.4 Table alignment
- Key column frozen, left-aligned; language columns left-aligned, equal min-width 200px; numeric/count columns right-aligned.
- Header sticky; row height 32px (compact) / 40px (comfortable); cell padding `px-3 py-1.5`.
- Status badges inline with `gap-1`; no wrapping.

## 5. Responsive breakpoints
- `sm` 640: 2-col grids.
- `md` 768: desktop rail appears, bottom nav hidden, 2-col settings.
- `lg` 1024: expanded rail default, inspector pinned, 3-col projects.
- `xl` 1280: full editor grid, max-w-5xl tables.
- Mobile: single column, bottom nav 56px, content `pb-16`.

## 6. Before/after guidance

### 6.1 Project list (`/dashboard`)
Before: mixed surface tokens; "Add project" only as dashed card.
After: header row with title left + "New project" primary right; cards `bg-surface border-line rounded-lg p-4 sm:p-6`; dashed add-card same height.

### 6.2 Translations tab
Before: stacked panels; crowded toolbar; wide chips.
After: toolbar `[ns chips] [lang chips] [search] [+ Add key] [AI translate] [Publish + indicator]`; table fills viewport; no panels above.

### 6.3 Project settings
Before: cards `bg-white`; actions inline; reference save button next to select.
After: cards `bg-surface`; card footers with right-aligned actions; reference language card footer "Save" primary; danger zone bottom.

### 6.4 Dialogs
Before: inconsistent footer placement.
After: uniform footer (Cancel left, primary right, destructive rose), sticky, 40px buttons.

## 7. Copy keys (design system)
- `ui.primary.save` = "Save"
- `ui.primary.create` = "Create"
- `ui.primary.publish` = "Publish to CDN"
- `ui.secondary.addKey` = "Add key"
- `ui.secondary.addLanguage` = "Add language"
- `ui.tertiary.cancel` = "Cancel"
- `ui.tertiary.clear` = "Clear"
- `ui.destructive.delete` = "Delete"
- `ui.destructive.remove` = "Remove"
- `ui.loading` = "Loading…"
- `ui.empty` = "Nothing here yet"

## 8. Accessibility
- Focus visible: `focus-visible:ring-2 ring-sky-400 ring-offset-2` on all interactive elements.
- Buttons: `aria-busy` when loading; `aria-pressed` on toggles; `aria-expanded` on dropdowns.
- Dialogs: `role="dialog" aria-modal` + focus trap + ESC.
- Tables: `role="grid"` + `aria-rowcount`.
- Contrast: body text slate-600 minimum (4.6:1); muted slate-500 only for non-essential.
- Reduced motion: `motion-reduce:transition-none` on rail/drawers.

## 9. Prioritized implementation checklist

### P0 (visual consistency, low risk)
1. Replace all `bg-white` cards with `bg-[var(--lx-surface)]`; unify radius (`rounded-lg` for cards, `rounded-md` for controls).
2. Standardize page gutters: `px-4 sm:px-6 lg:px-8 py-6`.
3. Standardize control heights: all toolbar controls 40px; chips 28px.
4. Move card actions to footers (right-aligned) across settings.
5. Fix translations toolbar layout (v3 spec): chips left, search, then actions; Add key prominent; Publish far right.

### P1 (layout)
6. Projects page header with "New project" primary action; consistent card heights.
7. Translations table: sticky header + frozen key column + horizontal scroll inside grid.
8. Dialogs: uniform footer; 40px buttons; focus trap.
9. Remove density toggle; single editor density.

### P2 (polish)
10. Empty states: consistent centered layout, single CTA, 40px padding.
11. Loading: skeleton components per surface.
12. Motion: gate transitions behind `motion-safe:`; respect reduced motion.
13. Icon system: use lucide consistently; 16px in buttons, 18px nav, 20px mobile nav.
14. Add design tokens to `tailwind.config.js` (spacing aliases, radius, type) and use classes instead of arbitrary values.

## 10. Implementation notes
- Introduce `components/ui/` primitives: `Button` (variants: primary/secondary/tertiary/destructive), `Input`, `Select`, `Card`, `Chip`, `Dialog`. All existing screens migrate incrementally.
- Add a `PageHeader` component (title + subtitle + actions) to enforce header conventions.
- Use `tailwind-merge` + `clsx` (already deps) for class composition.
- Do not break existing `data-testid`s; update components behind flags if risky.
- QA: axe pass + visual regression on shell, projects, translations, settings.
