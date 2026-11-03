# LexiSync GUI — UX Research-Driven Refactor Plan

> Goal: far-reaching refactor for usability: fewer, simpler screens; better use of screen estate; optimal developer experience; easy platform use via MCP.
> Status: Phase 0 — plan. Implementation to be executed slice-by-slice by developer with UX + QA review.

## 0. UX research synthesis

### Personas
- **Developer integrating i18n** — wants fast sync → edit → publish loop, CLI/SDK first, minimal clicks.
- **Translator/editor** — wants clear empty/missing cells, inline edit, keyboard nav, progress.
- **Project owner/admin** — wants health (quality, coverage, jobs) at a glance, not 4 stacked panels.
- **Agent/automation (MCP)** — wants deterministic tool calls, no UI.

### Friction found (current UI)
- `catalog-editor.tsx` (~2100 LOC) mixes editing, publishing, history, compare, get-to-CDN, and embeds `ProjectQualityPanel` + `ProjectIntelligencePanel` → one very heavy screen.
- `project-quality-panel.tsx` (~1217) and `project-intelligence-panel.tsx` (~1371) each have 5 sub-tabs → deep, complex.
- `operations-center.tsx` global FAB + drawer polls across all pages → noise.
- `dashboard-shell.tsx` sidebar consumes horizontal space on desktop; mobile drawer OK.
- `get-to-cdn-banner.tsx` (~325) is a second, competing status surface.
- Multiple competing status surfaces: Get-to-CDN banner, quality panel, intelligence panel, operations center.

### Principles (research-backed)
1. **One primary surface per task** — editor is for editing; health lives in a compact status rail, not stacked panels.
2. **Progressive disclosure** — advanced (TM, glossary, webhooks, policy) behind "Advanced" drawers/tabs, not default.
3. **Density toggle** — comfortable (default) vs compact for power users.
4. **Keyboard-first** — arrow nav, Enter to edit, Cmd/Ctrl+S save, / to search, ? for shortcuts.
5. **Screen estate** — collapsible sidebar (icon rail on desktop), sticky header, full-width editor grid, resizable columns.
6. **Single source of truth for status** — one "Readiness" badge + drawer; remove duplicate banners.
7. **MCP-native** — every user-facing mutation available as an MCP tool with stable schemas; UI is a thin client over the same API.

## 1. Target information architecture

```
/dashboard                       Projects grid (compact cards)
/dashboard/projects/[id]         Workspace
  ├── Top bar: project name · readiness badge · Publish · ⌘K command palette
  ├── Left: collapsible nav rail (Overview · Editor · Quality · Intelligence · Settings)
  ├── Main: active view (default Editor)
  └── Right (optional): context/inspector drawer (selected key details, history)
/dashboard/projects/[id]/settings  Settings (was nested panel)
/dashboard/settings, billing, admin  unchanged shell
```

Tabs inside panels collapse: Quality sub-tabs become a single scrollable page with anchored sections; Intelligence (TM/glossary/jobs/policy) becomes separate routes or a drawer.

## 2. Screen simplification map

| Current | Problem | Refactor |
|---|---|---|
| `catalog-editor` embeds quality+intelligence | 3 concerns in one screen | Editor only; panels move to routes/tabs |
| `ProjectQualityPanel` 5 sub-tabs | deep | One page, anchored sections + "Advanced" |
| `ProjectIntelligencePanel` 5 sub-tabs | deep | Split: Translate jobs (drawer), TM/glossary (settings), policy (settings) |
| `OperationsCenter` global FAB | noise | Move to top-bar bell with badge; drawer on demand |
| `GetToCdnBanner` | duplicate status | Merge into readiness badge + publish flow |
| Sidebar | wide | Icon rail (48px) + expand on hover/pin |

## 3. Better screen estate

- Desktop: icon rail (48px) + main content `max-w-none` with 16px gutters; editor grid uses virtualized rows.
- Tablet: collapsible drawer.
- Mobile: bottom nav (4 items) + sheet for more.
- Remove redundant padding: `p-4 sm:p-6 lg:p-8` → `px-4 py-3` in dense views.
- Sticky table header; frozen first column (key id); horizontal scroll only inside grid.

## 4. Dev experience (DX)

- Command palette (⌘K) for navigation + actions (publish, translate missing, etc.).
- Keyboard shortcuts documented in `?` overlay.
- URL state for selected namespace/language/filter (shareable).
- Deterministic data attributes (`data-testid`) for automation.
- Storybook? optional; at least component-level vitest.

## 5. MCP integration ("easy use of platform via MCP")

Add an MCP server (new package `packages/lexisync-mcp` or `app/api/mcp`) exposing tools:
- `list_projects`, `get_project`
- `list_catalog` (namespaces/keys/languages)
- `get_translations`, `set_translation` (with revision)
- `publish` (version tag)
- `get_quality_status`, `list_issues`
- `trigger_translate` (fill missing / refresh stale)
- `get_job_status`

Auth: existing session/API key (reuse `api keys` route). Transport: stdio + HTTP (SSE) for desktop agents. Document in `/docs/mcp`.

Backend: thin handlers over existing `lib/*` and API routes; no duplicate business logic. Add `mcp` scope to API keys.

## 6. Implementation slices (for subagent-driven development)

### Slice 1 — Shell & layout (developer, 1-2 days)
- Refactor `DashboardShell`: icon rail + expand; top bar with command palette slot + readiness badge slot.
- Move `LanguageSwitcher` into top bar.
- Mobile bottom nav.
- Keep all routes working.

### Slice 2 — Editor simplification (developer, 2-3 days)
- `catalog-editor` becomes editor-only: remove embedded panels; add density toggle, virtualized grid, keyboard nav, URL state.
- Extract `EditorToolbar`, `EditorGrid`, `EditorInspector` components.

### Slice 3 — Status consolidation (developer + ux, 1-2 days)
- Remove `GetToCdnBanner` duplication; introduce `ReadinessBadge` + `PublishDialog`.
- `OperationsCenter` → top-bar bell drawer.

### Slice 4 — Panels → routes (developer, 2 days)
- Quality page route `/dashboard/projects/[id]/quality` with anchored sections.
- Intelligence split: jobs drawer, TM/glossary/policy settings.

### Slice 5 — MCP server (infra + developer, 2-3 days)
- Create MCP server package, tool handlers, auth, docs, tests.

### Slice 6 — QA & polish (qa + reviewer, 1-2 days)
- Vitest for new components; Playwright smoke for editor + publish; a11y (axe) pass; typecheck + format.

## 7. Risks & mitigations
- Big-bang rewrite risk → slices with feature flags; keep old components until new stable.
- Data attributes / tests → maintain `data-testid`.
- i18n: all new copy via `t(key, { defaultValue })`.

## 8. Acceptance criteria
- Project screen primary content visible without scrolling panels (editor fills viewport).
- No duplicate status banners.
- Keyboard nav + shortcuts work.
- MCP server can list projects and publish a version end-to-end.
- `npm run typecheck`, `npm run test`, `npm run build` green.
