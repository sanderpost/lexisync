# LexiSync — UX Spec: Editor Shell & Inspector Accessibility

> Scope: B2 (blocker) + M1 (major). Owner: @ux spec, @developer implement. Companion to `docs/ux-component-inventory.md` (editor flow priority flags) and `docs/ux-review-baseline/ux-review-2026-11-07/findings.md`.

## 1. Route & placement
- Route: `/projects/[id]` → translation management view (catalog editor).
- Shell: `EditorShell` wraps the editor. Inspector is a side panel within the shell.
- Container: full-width within dashboard shell; editor owns its own scroll region.

## 2. Layout + wireframe
```
┌─────────────────────────────────────────────────────────────┐
│ <header> (app top bar — already landmarked by DashboardShell)│
├────────────┬────────────────────────────────┬──────────────┤
│  <nav>     │  <main>                        │  <aside>     │
│  (filters/ │  (key table / editor grid)     │  (inspector: │
│   ns list) │                                │   status,    │
│            │                                │   readiness, │
│            │                                │   metadata)  │
└────────────┴────────────────────────────────┴──────────────┘
```

## 3. Component decomposition
- `EditorShell` → landmarks: `<main id="editor-main">`, `<nav aria-label="Editor navigation">` (namespace/filter rail), `<aside aria-labelledby="inspector-heading">` (inspector). Skip link: `<a href="#editor-main" class="sr-only focus:not-sr-only">Skip to editor</a>`.
- `EditorInspector` → `<aside>` with `aria-labelledby="inspector-heading"`; heading `<h2 id="inspector-heading">`. Status region `role="status" aria-live="polite"`. Readiness badge (see separate spec) gets `aria-label`.

## 4. Tokens & breakpoints
- Use existing `--lx-*` where adopted; otherwise `slate-*` (no new tokens). Spacing 4px scale.

## 5. States
- Loading: skeleton in `<main>` with `aria-busy="true"` on the region.
- Empty/error: announced via `aria-live="polite"` region in `<main>`.

## 6. Interaction & keyboard
- Tab order: skip link → nav (filters) → main (table) → inspector. No focus traps.
- Roving tabindex in the key table (already partially in EditorGrid); inspector must not steal focus on selection — use `aria-live` announcement instead.
- Focus ring: `focus-visible:ring-2 ring-sky-600` on all interactive elements (existing convention).
- `prefers-reduced-motion`: gate any slide-in of inspector.

## 7. State persistence
- Inspector open/collapsed state persisted in localStorage `lx-inspector-open` (optional; default open on desktop, collapsed on mobile).

## 8. Accessibility (the core of this spec)
- Landmark roles: `main`, `nav`, `aside` (or `role="complementary"`).
- Skip link to `#editor-main`.
- `aria-label` on nav ("Editor navigation"), aside ("Translation details").
- Inspector status updates via `aria-live="polite"` region; do not move focus.
- All icon buttons in shell/inspector get `aria-label` (not just title).
- Contrast: body text `slate-600` on white minimum (existing rule).

## 9. Copy keys
- `editor.skipToContent` = "Skip to editor content"
- `editor.inspectorHeading` = "Translation details"
- `editor.navLabel` = "Editor navigation"

## 10. data-testid
- `editor-shell`, `editor-main`, `editor-nav`, `editor-inspector`, `editor-skip-link`.

## 11. Security/permissions
- N/A (layout/a11y only).

## 12. Implementation notes
- `EditorShell` is currently 10 lines with no a11y — this is a from-scratch landmark pass, not a tweak.
- Do not change visual layout; only add semantics + skip link + live region.
- @qa verifies: keyboard traversal (Tab order), screen-reader landmark navigation, `aria-live` announcement on selection.