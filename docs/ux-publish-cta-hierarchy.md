# LexiSync — UX Spec: Publish CTA Hierarchy

> Scope: M5 (major). Owner: @ux spec, @developer implement. Fixes competing primary actions in the editor.

## 1. Route & placement
- Route: translation management view (catalog editor).
- Publish control lives in the editor toolbar (top-right), not in a competing card.

## 2. Layout + wireframe
```
┌─────────────────────────────────────────────────────────────┐
│ Toolbar: [Columns] [Add language] [AI translate]  [Publish]│
│          secondary cluster (left)              primary (right)│
├─────────────────────────────────────────────────────────────┤
│ Key table (full width)                                      │
└─────────────────────────────────────────────────────────────┘
```
- Publish is the sole primary CTA in the toolbar. All others are secondary (outline/ghost).
- Empty-state CTAs ("Add your first key", "Clear search") use a distinct tertiary style (text link or ghost button), never `bg-sky-600`.

## 3. Component decomposition
- `EditorToolbar` (existing) gains a `publish` slot rendered as primary button (`bg-sky-600 text-white`, elevated shadow).
- "Add your first key" empty state → ghost button or text link with `text-sky-600`, no filled background.
- "Clear search" → text link (`text-slate-600 underline`).
- Filter pills → outline chips.

## 4. Tokens & breakpoints
- Primary: `bg-sky-600 hover:bg-sky-700 text-white`. Secondary: `border border-slate-300 text-slate-700 bg-white`. Tertiary: `text-sky-600 hover:underline`.
- Mobile: publish button stays in toolbar, full-width on small screens if needed.

## 5. States
- Publish loading: spinner + "Publishing…" inside the primary button; button disabled; `aria-busy="true"`.
- Publish success: toast + version badge update + button returns to idle with new version tooltip.
- Publish error: button returns to idle; error shown in toast + inline banner with retry.

## 6. Interaction & keyboard
- Publish shortcut: `Cmd/Ctrl+Shift+P` (optional, discoverable via tooltip). Must not conflict with browser print.
- Focus order: secondary cluster → primary publish → table.

## 7. State persistence
- N/A (publish is an action, not persisted UI state).

## 8. Accessibility
- Publish button has `aria-label` including version target: "Publish to CDN (version 1.2.0)".
- Loading state: `aria-busy="true"` on button, spinner has `aria-hidden="true"` (text conveys state).
- Disabled state (e.g., no changes): `aria-disabled="true"` + tooltip "No unpublished changes".

## 9. Copy keys
- `editor.publish` = "Publish to CDN"
- `editor.publishing` = "Publishing…"
- `editor.publishSuccess` = "Published version {{version}}"
- `editor.publishNoChanges` = "No unpublished changes"
- `editor.addFirstKey` = "Add your first key"
- `editor.clearSearch` = "Clear search"

## 10. data-testid
- `publish-button`, `publish-spinner`, `add-first-key-cta`, `clear-search-cta`.

## 11. Security/permissions
- Publish gated by role (owner/admin). Translator role: publish button hidden or disabled with tooltip "Only owners can publish."

## 12. Implementation notes
- Remove the `bg-white border rounded-xl p-4` publish card; fold into toolbar.
- Ensure empty-state CTAs never use `bg-sky-600` (scan for `bg-sky-600` in empty-state blocks).