# LexiSync — UX Review & Spec: Translations Tab

> Based on orchestrator's described screenshot. Deliverable: concrete recommendations + component spec.

## 1. Overall assessment
The three panels ("Columns to show", "Add language", "AI translate") are stacked above the (empty) key table, competing for attention and pushing the actual editing surface below the fold. For a translator/editor persona, the table is the primary surface; configuration belongs in a toolbar/drawer. Recommend restructuring into: toolbar (columns, add language, AI translate, publish) above a full-width virtualized grid, with panels collapsed into compact controls.

## 2. "Columns to show" pattern
- Current: separate panel with tip + selected source tag. Heavy for a simple toggle.
- Better: a **column picker** control in the editor toolbar: button "Columns (2/5)" opening a popover checklist of languages with checkboxes + "Show all / Hide all" + search. Persist selection per user per project in localStorage (`lx-cols-${projectId}`) and URL param `cols=en,de` for shareability. Default: source language + first target language (or all if ≤4 languages). Source column always visible (disabled checkbox) to avoid confusion.
- Show a compact chip row of active columns? Not needed; the grid header already shows them. The picker button badge shows count.
- data-testid: `column-picker-button`, `column-picker-popover`, `column-checkbox`.

## 3. Adding multiple target languages efficiently
- Current: single-language form (code + name) + Add. Adding 5 languages = 5 submits.
- Better: 
  - Primary: "Add language" opens a dialog with a multi-select of common languages (searchable, grouped by region) + custom code input fallback. User can select multiple; each gets a name auto-filled from locale list (editable). Single "Add (N)" button.
  - Secondary: keep inline quick-add (code + name) for power users but collapse behind "Quick add" disclosure.
  - After add: new columns appear in picker and grid; show toast "Added de, fr, es".
  - Empty name auto-fill from BCP-47 display names (use Intl.DisplayNames).
- data-testid: `add-language-button`, `add-language-dialog`, `language-multi-select`, `language-option`, `add-language-submit`.

## 4. Panel layout
- Remove the three stacked cards from above the table. Move into toolbar as compact controls:
  - Left cluster: namespace select · search · "Columns" picker · "Add language".
  - Right cluster: "AI translate" (secondary, opens dialog/drawer) · "Publish to CDN" (primary).
- AI translate becomes a dialog (not an inline panel) with options: scope (missing only / all empty / selected keys), target languages multi-select, provider status. Show progress + cancel. This keeps the table visible.
- Publish control: keep version badge "production" + button in top-right (already good), but move to global top bar? Keep in editor toolbar; ensure sticky.

## 5. Search empty state
Current: "0 keys, prompt to sync via CLI or enable saveMissing." Good but can be clearer.
- Empty state (no keys at all): centered, icon (FileText), heading "No keys yet", body "Sync keys from your app or enable saveMissing to auto-create them.", two CTAs: "Copy sync command" (copies `npx lexisync sync`) + "Enable saveMissing" (link to settings). Show a small code snippet block.
- Empty search results (keys exist but filter matches none): "No keys match '{q}'." + "Clear search" button. Don't show sync prompt.
- data-testid: `editor-empty`, `editor-empty-sync-cta`, `editor-empty-clear-search`.

## 6. Loading states
- AI translate "currently loading": replace with skeleton/progress. Show spinner + "Translating {n} keys…" + progress bar + "Cancel". Disable publish while running? Publish allowed but warn; recommend disable publish during active job to avoid partial deploys.
- Table initial load: skeleton rows (already spec).
- Language add: button shows spinner + "Adding…", disable inputs.
- Publish: button shows spinner + "Publishing…".

## 7. Copy (i18n keys, defaultValue)
- `translations.columns` = "Columns"
- `translations.columnsCount` = "{{shown}} of {{total}}"
- `translations.showAll` = "Show all"
- `translations.hideAll` = "Hide all"
- `translations.addLanguage` = "Add language"
- `translations.addLanguageMulti` = "Add languages"
- `translations.addLanguageSubmit` = "Add ({{count}})"
- `translations.aiTranslate` = "AI translate"
- `translations.aiTranslateScope` = "Scope"
- `translations.aiTranslateMissing` = "Missing only"
- `translations.aiTranslateAllEmpty` = "All empty"
- `translations.aiTranslateSelected` = "Selected keys"
- `translations.aiTranslating` = "Translating {{count}} keys…"
- `translations.empty.noKeys` = "No keys yet"
- `translations.empty.noKeysBody` = "Sync keys from your app or enable saveMissing to auto-create them."
- `translations.empty.copySync` = "Copy sync command"
- `translations.empty.enableSaveMissing` = "Enable saveMissing"
- `translations.empty.noResults` = "No keys match '{{q}}'."
- `translations.empty.clearSearch` = "Clear search"

## 8. Spacing & density
- Toolbar height 44px, sticky. Table fills rest with `min-h-0 flex-1`.
- Panels removed → table gains ~240px vertical space (primary goal).
- Card surface for empty state only; table area uses canvas bg.

## 9. Accessibility
- Column picker: `aria-expanded`, `aria-haspopup="dialog"`, focus trap in popover, ESC closes, return focus to button.
- Add language dialog: focus trap, ESC, `aria-modal`.
- AI translate progress: `role="status" aria-live="polite"` with count.
- Empty state CTAs keyboard reachable; code snippet focusable/copyable.
- Publish button: `aria-busy` while publishing.

## 10. Implementation notes
- Persist column selection per user+project (localStorage) + URL `cols`.
- Default columns: source + first target (or all if ≤4).
- Add language multi-select uses a searchable list; fallback manual code input.
- Keep old inline panels behind feature flag until QA sign-off.
- Reuse density toggle + virtualized grid from Slice 2 spec.
