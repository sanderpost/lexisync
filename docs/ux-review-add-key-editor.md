# LexiSync — UX Spec: Direct "Add Key" Editor (Translations Tab)

> Locize/Tolgee-style: create a key inline from the editor without leaving the page. Replaces CLI-only flow for quick edits.

## 1. Entry points
- Toolbar button "Add key" (secondary) in editor toolbar (left cluster, after search). Shortcut `N` (when not in input).
- Empty state CTA "Add your first key" (when no keys) opens same dialog.
- data-testid: `add-key-button`.

## 2. Dialog structure
Modal (desktop, max-w-lg) / full-screen sheet (mobile). Title "Add key".

Fields:
1. **Key name** (required) — text input, monospace, placeholder "common.welcome.title". Validation: non-empty, unique within namespace (client-side check against loaded keys; server re-validates). Auto-suggest namespace prefix? No.
2. **Namespace** (required) — select/combobox of existing namespaces + "Create new…" (inline input when selected). Default: currently selected namespace filter (or first).
3. **Description** (optional) — textarea, max 280, placeholder "What this key is for".
4. **Translations (optional)** — collapsible section "Add translations now" (collapsed by default to keep dialog short). When expanded:
   - For each visible language column? Better: a compact list of languages (source + targets) with a text input per language. Show source language first (highlighted), then targets. Empty allowed (key can be created with no translations).
   - Each row: language code chip + input (single-line for short, textarea auto-grow for long? single-line default; Enter doesn't submit inside; Ctrl+Enter submits).
   - "Copy source to all empty" link (fills empty target inputs with source value) — helpful.
   - Markdown/plural? v1 plain text only.

Footer: Cancel (secondary) + "Save key" (primary, disabled until valid). Loading: spinner + "Saving…".

## 3. Behavior
- On submit: create key (+ translations) via API, close dialog, prepend new row to grid with 2s highlight, toast "Key added", optionally focus the new row.
- If user typed translations and closes without saving: confirm "Discard unsaved translations?" (only if dirty).
- Namespace "Create new": inline input appears; on save, namespace created server-side (or client creates via API). If creation fails, keep dialog open with error.
- Duplicate key name: inline error under name field; submit stays disabled.

## 4. Empty state integration
- When grid has 0 keys, empty state CTA opens this dialog (not a separate flow). After first key created, grid renders.

## 5. Keyboard
- `N` opens dialog (when focus not in input).
- Inside dialog: Tab order name → namespace → description → (expanded) translations → Cancel → Save.
- Enter in name/namespace/description does not submit (avoid accidental); Ctrl/Cmd+Enter submits from anywhere in dialog.
- Esc closes (with dirty confirm).

## 6. Copy (i18n keys)
- `addKey.button` = "Add key"
- `addKey.title` = "Add key"
- `addKey.name` = "Key name"
- `addKey.namePlaceholder` = "common.welcome.title"
- `addKey.nameDuplicate` = "A key with this name already exists in this namespace"
- `addKey.nameRequired` = "Key name is required"
- `addKey.namespace` = "Namespace"
- `addKey.namespaceNew` = "Create new namespace"
- `addKey.description` = "Description (optional)"
- `addKey.translationsToggle` = "Add translations now"
- `addKey.copySource` = "Copy source to empty"
- `addKey.cancel` = "Cancel"
- `addKey.submit` = "Save key"
- `addKey.saving` = "Saving…"
- `addKey.discardTitle` = "Discard unsaved changes?"
- `addKey.discardBody` = "Your key and translations won't be saved."
- `addKey.discardConfirm` = "Discard"
- `addKey.success` = "Key added"
- `addKey.error` = "Failed to add key"

## 7. Accessibility
- Dialog `role="dialog" aria-modal`, focus trap, ESC close (with dirty confirm), `aria-labelledby`.
- On open focus name input; on close return focus to trigger button.
- Validation errors `aria-describedby` + `aria-invalid`.
- Translation inputs labeled by language code (visually hidden label or aria-label).

## 8. data-testid
- `add-key-dialog`, `add-key-name`, `add-key-namespace`, `add-key-namespace-new`, `add-key-description`, `add-key-translations-toggle`, `add-key-translation-input` (per lang, `data-lang`), `add-key-copy-source`, `add-key-cancel`, `add-key-submit`, `add-key-error`, `add-key-discard-dialog`.

## 9. States
- Loading: skeleton none; button spinner.
- Error: inline banner (rose) above footer, `role="alert"`.
- Success: close + highlight row + toast.

## 10. Implementation notes
- Reuse dialog component from danger zone / create project.
- Client-side duplicate check against loaded keys in current namespace; server authoritative.
- Keep dialog controlled by parent (open state) for reuse from empty state.
- No new deps.
- Feature flag not needed; small additive.
- Update editor toolbar to include button; update empty state CTA to open same dialog.
