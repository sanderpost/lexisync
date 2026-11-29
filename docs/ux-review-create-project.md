# LexiSync — UX Spec: Create Project Page (/projects/new)

> Issues: missing app shell; base language limited to selected targets; language picker not scalable to 200+.

## 1. Shell & layout
- Wrap page in `DashboardShell` (same as dashboard) so nav rail/top bar/bottom nav present. Use `commandPaletteSlot`/`readinessBadgeSlot` null (no project context yet) or pass org-level.
- Content container: `max-w-2xl` centered within main; padding `px-6 py-8` (comfortable; this is a form, not dense editor).
- Breadcrumb: "Projects / New project" at top of content (text-sm muted). Back link to /dashboard/projects.
- Title "Create a project" (text-2xl font-semibold). Subtitle muted: "Set up a project, pick your base language and target languages. You can change these later."

## 2. Form fields
1. **Project name** (required) — text input, max 80, autofocus on load. Validation inline: "Name is required" / "Already exists".
2. **Base language** (required) — searchable select (combobox) over the full language list (200+). Default: browser language if in list else English. Not limited to selected targets. Help text: "The language your source copy is written in. Can be changed later."
   - Use a combobox component: input filters list, keyboard nav, Enter selects. Show code + native name + English name.
3. **Target languages** (required, ≥1) — searchable multiselect tag field:
   - Input with placeholder "Search languages…"; as user types, dropdown shows matches (code + name), click/Enter adds as a tag chip.
   - Selected tags render as removable chips above/below input (wrap). Each chip: code + name + ×. Keyboard: Backspace removes last tag when input empty; arrow keys navigate chips.
   - Exclude base language from selectable targets (auto-disabled with tooltip "Base language").
   - Show count "N selected" + "Clear all".
   - Support 200+ languages via full ISO 639-1 (+ common regions). Virtualize dropdown if >50 items (use @tanstack/virtual or simple windowing). Group by region? Optional; alphabetical by English name is fine.
   - Persist recent selections? Optional v2.

## 3. Language data
- Replace `COMMON_LANGS` (11) with full list `lib/languages.ts` exporting `LANGUAGES: { code, name, nativeName }[]` (~200 entries). Source: ISO 639-1 + a few common variants (pt-BR, zh-CN). Dedupe by code.
- Base language combobox and target picker both consume this list.
- Name auto-fill from list (no manual name input needed); but allow override? Keep auto.

## 4. Actions
- Primary "Create project" (disabled until name + base + ≥1 target). Loading spinner + "Creating…".
- Secondary "Cancel" → /dashboard.
- On success redirect to `/projects/{id}` and toast "Project created".
- Error banner above buttons (rose), `role="alert"`.

## 5. Validation & edge cases
- Base language must be in list (combobox enforces).
- If user selects base language as a target, remove from targets automatically with toast "Base language removed from targets".
- Duplicate code prevention in multiselect.
- Max targets? No hard limit but warn >20 ("Many languages — consider adding later").

## 6. Copy (i18n keys)
- `createProject.title` = "Create a project"
- `createProject.subtitle` = "Set up a project, pick your base language and target languages. You can change these later."
- `createProject.name` = "Project name"
- `createProject.namePlaceholder` = "My app"
- `createProject.base` = "Base language"
- `createProject.baseHelp` = "The language your source copy is written in. Can be changed later."
- `createProject.targets` = "Target languages"
- `createProject.targetsPlaceholder` = "Search languages…"
- `createProject.targetsCount` = "{{count}} selected"
- `createProject.targetsClear` = "Clear all"
- `createProject.baseDisabled` = "Base language"
- `createProject.submit` = "Create project"
- `createProject.creating` = "Creating…"
- `createProject.cancel` = "Cancel"
- `createProject.success` = "Project created"
- `createProject.tooMany` = "Many languages — consider adding later"

## 7. a11y
- Combobox: `role="combobox" aria-expanded aria-controls aria-activedescendant`, keyboard nav, ESC closes.
- Tag chips: each removable button with `aria-label="Remove {name}"`.
- Form labels associated; errors `aria-describedby`.
- Focus management: on submit error, focus first invalid field.

## 8. data-testid
- `create-project-page`, `project-name-input`, `base-language-combobox`, `base-language-option`, `target-language-input`, `target-language-option`, `target-tag`, `target-tag-remove`, `create-project-submit`, `create-project-cancel`, `create-project-error`.

## 9. Implementation notes
- Wrap in DashboardShell; ensure mobile bottom nav doesn't overlap form (pb-16 already).
- Add `lib/languages.ts` with full list; unit test coverage for search/filter.
- Reuse combobox/tag components if exist; otherwise build minimal accessible ones (no new deps).
- Keep old page behind redirect? Replace directly; no feature flag needed (small page).
- Update `/dashboard` "New project" link target unchanged.
