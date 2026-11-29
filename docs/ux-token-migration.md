# LexiSync — UX Spec: Token Migration (Design Tokens Adoption)

> Scope: M3 (major). Owner: @ux spec (token mapping), @developer implement (migration slice). Prerequisite for D1 > 3 on dashboard/editor.

## 1. Route & placement
- All product surfaces: dashboard, project detail, editor, settings, onboarding.
- Marketing/home already uses `--lx-*`; this spec brings product surfaces in line.

## 2. Layout + wireframe
N/A (styling migration, no layout change).

## 3. Component decomposition
- No new components. Replace `slate-*` class strings with `--lx-*` token references (via Tailwind config extension or CSS vars).

## 4. Tokens & breakpoints
Mapping (Tailwind slate → `--lx-*`):

| Slate (current) | Token (target) | Usage |
|---|---|---|
| `slate-900` (headings) | `--lx-ink` (#0f172a) | headings, primary text |
| `slate-600` (body) | `--lx-ink-muted` (#475569) — **currently unused, adopt now** | body text, labels |
| `slate-200` (borders) | `--lx-line` (#e7e2d8) | borders, dividers |
| `slate-50` (canvas bg) | `--lx-canvas` (#f4f1ea) | page background |
| `slate-50` (surface) | `--lx-surface` (#fffcf7) | card/panel backgrounds |
| `sky-600` (accent/CTA) | `--lx-accent` (#0284c7) — **currently unused, adopt now** | primary buttons, links |
| `sky-100` (accent soft) | `--lx-accent-soft` (#e0f2fe) | hover/selected backgrounds |
| `slate-900` (sidebar) | `--lx-sidebar` (#0f172a) — **currently unused, adopt now** | sidebar background |

Status colors (amber/red/emerald) remain as-is for now — they're semantic, not brand. A future slice can add `--lx-status-*` tokens.

## 5. States
N/A (no state changes).

## 6. Interaction & keyboard
N/A.

## 7. State persistence
N/A.

## 8. Accessibility
- Contrast: `--lx-ink-muted` (#475569) on `--lx-canvas` (#f4f1ea) and `--lx-surface` (#fffcf7) must be verified ≥4.5:1. If any fail, darken the token (not the usage).
- Do not introduce new contrast failures during migration.

## 9. Copy keys
N/A.

## 10. data-testid
N/A.

## 11. Security/permissions
N/A.

## 12. Implementation notes
- Prefer Tailwind config extension (`theme.extend.colors.lx = { ink: 'var(--lx-ink)', ... }`) so classes become `text-lx-ink`, `bg-lx-canvas`, etc. — keeps migration diff readable.
- Migrate surface by surface: (1) dashboard shell, (2) editor, (3) settings, (4) onboarding. One PR per surface; @reviewer gates each.
- Remove unused tokens if a surface proves a token isn't needed — but prefer adoption over deletion.
- @qa: axe contrast check after each surface migration.