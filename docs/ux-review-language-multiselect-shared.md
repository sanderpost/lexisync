# LexiSync — UX Spec: Shared `LanguageMultiSelect` Component

> Reuse in `/projects/new` (target languages) and Translations tab ("Add language"). One component, two contexts.

## 1. Component API
```tsx
<LanguageMultiSelect
  value: string[]                      // selected language codes
  onChange: (codes: string[]) => void
  languages?: Language[]                // default: full LANGUAGES list
  exclude?: string[]                   // codes to disable (base/source lang)
  placeholder?: string                 // default "Search languages…"
  max?: number                         // optional soft cap (warn above)
  disabled?: boolean
  id?: string
  ariaLabel?: string
/>
```
`Language = { code: string; name: string; nativeName?: string }`.

## 2. Visual structure
- Container: bordered input box (`border border-slate-300 rounded-lg px-2 py-1.5 bg-white`), focus-within ring sky-400.
- Chips row inside container (wrap): each selected language as a chip `code — name` with × remove button. Chips have `bg-sky-50 text-sky-700 rounded-md px-2 py-0.5 text-xs`.
- Trailing text input (inline) for search, grows to fill.
- Below container: helper line "N selected" + "Clear all" link (when N>0). Dropdown appears below container (absolute, z-50, max-h-64, scroll).

## 3. Behavior
- Typing filters the full language list by code or name (case-insensitive, diacritic-insensitive via normalize('NFD')).
- Click/Enter on a result adds it (if not already selected and not excluded); input clears after add.
- Backspace on empty input removes the last selected chip.
- Arrow Up/Down navigate dropdown results; Enter selects; Esc closes dropdown and blurs? Esc closes dropdown, keeps focus in input.
- Excluded codes render in dropdown as disabled rows with tooltip "Base language" / "Source language" (configurable excludeReason).
- Duplicate prevention: already-selected rows show checkmark and are not re-addable.
- Virtualize dropdown when list > 50 items (use @tanstack/react-virtual, row height 32px, overscan 8).
- Group? No; alphabetical by English name. Show code + name + nativeName (muted) in row.

## 4. Keyboard
- Tab: input → first chip? Actually chips are removable buttons reachable via Tab after input? Recommend chips not in tab order except their × button; Tab moves input → dropdown (when open) → next form field. Remove via Backspace or × click.
- Enter: select highlighted result.
- Esc: close dropdown.
- Home/End: first/last result (when dropdown open).

## 5. Accessibility
- Container `role="combobox"`? Better: input has `role="combobox" aria-expanded aria-controls aria-activedescendant aria-autocomplete="list"`.
- Dropdown `role="listbox"`, options `role="option" aria-selected aria-disabled`.
- Chips: each remove button `aria-label="Remove {name}"`.
- Live region announces "Added {name}" / "Removed {name}" (aria-live polite).
- Focus visible on all interactive elements.

## 6. Empty states
- No matches: "No languages found for '{q}'." in dropdown.
- All selected: "All languages selected." (if applicable) or hide dropdown.

## 7. Embedding in Translations tab ("Add language")
- Replace the inline code+name form with:
  - Button "Add language" opens a small popover/dialog containing `<LanguageMultiSelect>` + "Add (N)" primary button + "Cancel".
  - On Add: call API to create languages, close popover, show toast "Added de, fr", refresh columns.
  - Source/base language passed as `exclude={[sourceCode]}` with reason "Source language".
  - Optionally allow adding language not in list via a "Use custom code" fallback input below the search (advanced disclosure). For v1, full list covers 200+; keep custom fallback for edge cases.
- The multiselect handles many languages (200+) efficiently via virtualization.

## 8. Embedding in /projects/new
- Targets field uses the same component with `exclude={[base]}` (base updates dynamically; if base changes and was selected as target, component auto-removes? Recommend parent handles removal in onChange of base: filter targets). Actually pass exclude and let parent remove excluded from value on base change.
- Base language uses a separate single-select combobox (not this component). Could reuse a `LanguageSelect` single variant, but spec only this multi. For consistency, base field can use the same dropdown logic in single-select mode: add prop `mode="single" | "multi"` (default multi). In single mode, selecting replaces value (array of length 0/1), no chips? Show selected as a single chip or text. Simpler: keep separate `LanguageSelect` component sharing the list/filter/virtualization logic. Recommend extracting shared `useLanguageSearch` hook + `LanguageOption` row to avoid duplication.

## 9. Shared internals (to avoid duplication)
- `lib/languages.ts`: `LANGUAGES` array.
- `hooks/use-language-search.ts`: filtering + diacritic normalization.
- `components/language-option.tsx`: row renderer (code, name, nativeName, selected check, disabled).
- `components/language-multiselect.tsx`: multi component.
- `components/language-select.tsx`: single component (optional, for base field).

## 10. Copy keys
- `lang.search` = "Search languages…"
- `lang.selected` = "{{count}} selected"
- `lang.clearAll` = "Clear all"
- `lang.noResults` = "No languages found for '{{q}}'."
- `lang.allSelected` = "All languages selected"
- `lang.baseLanguage` = "Base language"
- `lang.remove` = "Remove {{name}}"
- `lang.add` = "Add ({{count}})"
- `lang.customCode` = "Use custom code"

## 11. data-testid
- `language-multiselect`, `language-multiselect-input`, `language-chip`, `language-chip-remove`, `language-option`, `language-option-disabled`, `language-clear-all`, `language-dropdown`.

## 12. Implementation notes
- No new deps beyond @tanstack/react-virtual (already added in Slice 2).
- Virtualize only dropdown; chips wrap naturally (CSS flex-wrap).
- Keep component controlled (value/onChange) for easy reuse.
- Unit tests: filter, add/remove, keyboard nav, exclude, virtualization smoke.
