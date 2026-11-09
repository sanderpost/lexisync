# LexiSync — UX Spec: Translations Tab v3 (Refinements)

> Supersedes v2 where conflicting. User feedback items 1–6.

## 1. Language chips (visible target languages)
- Remove `en — English` chips and the "Search languages" input. No search needed; target languages are already added (≤ ~10).
- Render a compact multiselect tag toggle for visible target languages:
  - Each selected target language shown as a small chip: `en`, `de`, `fr` (code only), 28px high, `px-2 text-xs font-mono`.
  - Clicking a chip toggles that language column visibility (active = sky-100 bg + sky-700 text; inactive = slate-100 + slate-500 + line-through? no strikethrough—use muted and remove from table).
  - Source language chip always shown and non-removable (disabled, tooltip "Source language"), styled sky-50.
  - Dropdown: no separate dropdown—chips row itself is the toggle. If chips overflow, wrap to second line (no horizontal scroll).
  - Label: "Visible languages" (muted, 12px) above chips; or placeholder "Languages".
- Persist per user+project in localStorage `lx-cols-${projectId}` + URL `cols=en,de`.
- data-testid: `visible-languages-control`, `language-chip`, `language-chip-${code}`.

## 2. Visible namespaces control
- Replace button with a real multiselect tag toggle:
  - Chip row of namespaces: each chip = namespace name (`common`, `auth`) with count `common 12`. Toggle on/off.
  - Clicking a chip filters table to that namespace; clicking again clears. Also supports multi-select (multiple chips active) via click (toggle each independently), not single-select.
  - An "All" chip at start toggles all on; "None" clears.
  - Show total keys visible: "12 of 20 namespaces".
- data-testid: `visible-namespaces-control`, `namespace-chip`, `namespace-chip-${name}`, `namespace-all`, `namespace-none`.

## 3. Add key CTA
- Prominent icon+text button `+ Add key` (Plus icon 16px), solid sky-600, h-10, placed **first in the toolbar's right cluster** (or immediately after search) so it isn't lost.
- Keyboard shortcut `N` (when focus not in input) opens dialog.
- data-testid: `add-key-button` (unchanged).

## 4. Add language → Project Settings
- Remove "Add language" from translations toolbar entirely.
- Add a new card in **Project Settings** page: "Manage project languages".
  - Lists current languages: source (badge, non-removable) + target languages, each with code, name, and a remove (×) button.
  - Add language: `LanguageMultiSelect` (searchable tag field, full list) with "Add (N)" button. Exclude existing languages + source.
  - Remove language = **danger zone**: opens confirm dialog "Remove language '{name}'?" with warning "All translations for {lang} will be permanently deleted." + type language code to confirm (or checkbox). Destructive rose button. Confirm then remove + refresh table.
  - Layout: card max-w-3xl, two-column on desktop (list left, add right) or stacked on mobile.
- data-testid: `manage-languages-card`, `add-language-button` (settings), `language-row`, `remove-language-button`, `remove-language-dialog`, `remove-language-confirm`, `remove-language-input`.
- Copy keys: `settings.languages.title` = "Manage project languages", `settings.languages.add` = "Add language", `settings.languages.removeTitle` = "Remove language '{{name}}'?", `settings.languages.removeBody` = "All translations for {{lang}} will be permanently deleted.", `settings.languages.source` = "Source language".

## 5. Publish to CDN — publishing indicator
- Replace plain "Publish to CDN" button with a publish control cluster in toolbar:
  - **Translation percentage**: circular or linear progress (e.g. `87%` complete) for visible languages; tooltip "87% of keys have translations (excluding source)".
  - **Publishing status**: idle `Publish to CDN` (primary) → busy `Publishing…` with spinner + `aria-busy` → done `Published` with green check for 3s, then revert.
  - **Last published**: small muted text "Last published: {relative date}" (tooltip absolute).
  - **Changes since**: "N changes since" badge (amber when >0) next to button; tooltip "N keys changed since last publish".
- Clicking the indicator (not button) opens a small popover with breakdown: per-language completion %, last published version/tag, N changes list (key ids).
- data-testid: `publish-control`, `publish-percentage`, `publish-status`, `publish-last`, `publish-changes`, `publish-popover`.

## 6. Comfortable toggle
- Remove the density/comfortable toggle entirely from the toolbar (and settings). Use one dense editor density (row 32px, `px-3 py-1.5`, text-sm) — already the default in v2 spec. Remove related state/localStorage keys (`lx-editor-density`, `?density=`).
- If the user had compact persisted, ignore it (one density now).

## 7. Toolbar final layout (left → right)
```
[namespace chips row (toggle)]   [visible language chips]   [search keys…]   [Add key +]   [AI translate]   [Publish to CDN + indicators]
```
- Namespace and language chip rows can wrap; toolbar height auto (min 48px, max ~80px with wrap). Sticky.
- Search: debounced (>2 chars), per v2.

## 8. Copy keys (v3 additions/changes)
- `translations.visibleLanguages` = "Visible languages"
- `translations.visibleNamespaces` = "Visible namespaces"
- `translations.all` = "All"
- `translations.none` = "None"
- `translations.addKey` = "Add key"
- `publish.percentage` = "{{percent}}% translated"
- `publish.last` = "Last published: {{date}}"
- `publish.changes` = "{{count}} changes since"
- `publish.busy` = "Publishing…"
- `publish.done` = "Published"
- `publish.openPopover` = "Publishing details"

## 9. Accessibility
- Chip toggles: `aria-pressed` (visible) on each chip; source chip `aria-disabled="true"` + tooltip.
- Search: `type="search"` + `aria-label`.
- Publish percentage: `role="progressbar" aria-valuenow aria-valuemin="0" aria-valuemax="100" aria-label`.
- Publish button `aria-busy` while publishing.
- Namespace/language chip rows: keyboard focusable, Enter/Space toggles.
- Remove language dialog: focus trap, ESC, destructive button disabled until confirmation.

## 10. Implementation notes
- Remove add-language from translations toolbar; add settings card (§4) reusing `LanguageMultiSelect` + confirm dialog.
- Remove density toggle component + state + localStorage cleanup.
- Persist visible languages/namespaces (localStorage + URL `cols`, `ns`).
- Publish indicator: compute % from loaded translations (missing count); "changes since" from published version diff (API). Popover optional v2.
- Keep infinite scroll per v2.
- QA: axe on toolbar, chip toggles, publish indicator, settings language card.

## 11. Migration/cleanup checklist
- Delete density toggle UI/state/localStorage.
- Delete translations-toolbar add-language control.
- Update toolbar layout.
- Add settings card.
- Add publish indicator cluster.
- Reuse `LanguageMultiSelect` from shared spec.
