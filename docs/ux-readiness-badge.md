# LexiSync — UX Spec: ReadinessBadge (Color-Independent Status)

> Scope: M4 (major, downgraded from a11y-violation to missing-semantics). Owner: @ux spec, @developer implement. Contrast verified passing (see §8); remaining work is icon + aria-label + role="status".

## 1. Route & placement
- Used in: editor inspector, project quality panel, dashboard project cards, status overview.
- Inline badge next to a key/namespace/project.

## 2. Layout + wireframe
```
[● Ready]   [◐ In progress]   [○ Missing]   [✕ Error]
 icon+text   icon+text          icon+text     icon+text
```
Each badge: leading icon (distinct shape) + text label + background tint. Shape differentiates, not just color.

## 3. Component decomposition
- `ReadinessBadge` accepts `status: 'ready' | 'in-progress' | 'missing' | 'error'` and optional `size: 'sm' | 'md'`.
- Icon per status: `CheckCircle` (ready), `Clock` (in-progress), `Circle` (missing), `XCircle` (error) — from lucide-react (already a dep).
- `aria-label` = full status text (e.g., "Ready — all translations published"). `role="status"` on the badge.

## 4. Tokens & breakpoints
- Colors: keep existing emerald/amber/rose/sky tints but add icon + shape. Contrast fix: use `text-emerald-700` (not 800) on `bg-emerald-50`; verify 4.5:1 with axe. If amber fails, darken to `text-amber-800` or add border.
- No new tokens needed.

## 5. States
- Loading: skeleton badge (pulsing gray circle + text placeholder).
- Unknown status: render "Unknown" with neutral gray + `aria-label="Status unknown"`.

## 6. Interaction & keyboard
- Badge is non-interactive by default (display only). If clickable (filter by status), wrap in `<button>` with `aria-pressed` and focus ring.

## 7. State persistence
- N/A.

## 8. Accessibility (core)
- Color is never the sole differentiator: icon shape + text label always present.
- `aria-label` on the badge = full human-readable status (not just the short label).
- `role="status"` so screen readers announce changes without focus.
- Contrast: **verified passing** by @qa's manual check (ok 7.29:1, warn 8.75:1, error 7.30:1 — all ≥4.5:1). No contrast rework needed. Keep these values as the baseline; if tokens change, re-verify.
- Do not rely on `title` attribute alone.

## 9. Copy keys
- `status.ready` = "Ready"
- `status.inProgress` = "In progress"
- `status.missing` = "Missing"
- `status.error` = "Error"
- `status.unknown` = "Unknown"
- `status.aria.ready` = "Ready — all translations published"
- `status.aria.inProgress` = "In progress — translations pending"
- `status.aria.missing` = "Missing — no translations yet"
- `status.aria.error` = "Error — translation failed"

## 10. data-testid
- `readiness-badge`, `readiness-badge-icon`, `readiness-badge-label`.

## 11. Security/permissions
- N/A.

## 12. Implementation notes
- `aria-label` must be the full phrase, not the short label, so screen readers convey meaning.
- @qa: contrast verified passing (no axe re-run needed for contrast). Verify icon + aria-label + role="status" after implementation. M4 severity downgraded to "major (missing semantics)" — not an a11y violation.