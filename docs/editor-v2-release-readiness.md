# Editor v2 — release readiness (ED-20)

Status of the audit that has to pass before `NEXT_PUBLIC_EDITOR_V2` becomes the
default. The flag flip and the removal of the legacy editor need an explicit go
from the PO and are **not** part of this change.

## Automated (in CI)

- `components/editor/a11y-editor.test.tsx` runs axe-core with the WCAG 2.0/2.1/2.2
  A + AA rule tags on: the grid (source row, target rows, plural and gender
  variant tabs, ICU, presence avatars, comment icons), the Context tab
  (screenshots, enlarged view, "Bestaande koppelen"), Assist, History, Comments,
  the open cell editor, the shortcut help, view settings, Add key, the bulk bar,
  glossary quick add, the propagate offer and a save conflict. Zero violations
  are required (all impacts).
  - `color-contrast` cannot be computed without layout (jsdom); it is part of
    the browser pass below.
- Grid semantics: `role="grid"` → namespace rows (one gridcell spanning both
  columns, the chevron button carries `aria-expanded`) and per key a
  `role="rowgroup"` named after the key with one `role="row"` per language.
  The key column is visual only (the "rowspan"): `aria-hidden`, and every
  language row has `aria-describedby` pointing at it (description, max length,
  tags, badges).
- Every language row's name: `key · taal (bron) · status · waarde`
  (value shortened to 160 characters, "leeg" when empty), plus "geselecteerd"
  for a bulk selection (`aria-selected`). Row numbers (`aria-rowindex`) count
  language rows.
- Save results are announced in the polite live region (outside the grid):
  "<key> (<taal>) opgeslagen.", failure and conflict messages.
- `components/editor/perf-budget.test.tsx`: 10,000 keys × 10 visible languages
  with the real virtualiser. Budgets (CI, ~10× headroom because runners are
  slow): plural/variant projection < 1 s, first render < 3 s with at most 60
  key blocks in the DOM, one cell update re-render < 1 s, 20 × ArrowDown < 6 s.
  Measured locally (M-series Mac): 21 ms, 60 ms (8 blocks / 80 rows), 16 ms,
  318 ms; on the CI runner 20 × ArrowDown took 2.4 s (≈120 ms per step).
- ED-27 fixed that: `components/editor/nav-perf.test.tsx` times every
  ArrowDown step on the 10k × 10 catalog and counts re-renders (render probe,
  `lib/editor-v2/render-probe.ts`). Budgets: median < 50 ms / p95 < 100 ms
  locally, < 100 / < 250 ms on CI; at most one grid render per step and, in the
  default view, at most two key-block renders. Local jsdom, median per step:
  13 → 1.1 ms (default view), 8 → 7 ms (collapse). Real browser (headless
  Chrome, React production build, keydown → React commit): 8.3 → 1.6 ms;
  with 4× CPU throttling 24 → 1.3 ms, and keydown → next paint p95 51 → 24 ms.
  What changed: rows only depend on focus in collapse mode, so a focus move
  keeps the same items array (indexes, row numbers and virtualiser
  measurements stay valid); navigation uses an index per items array instead of
  walking all ~100k stops; key blocks and language rows are memoised with
  stable callbacks; a row's own focus event no longer re-renders the grid.

## Manual pass (to do before the flip)

Seed: `PERF_PROJECT_ID=<id> node scripts/seed-editor-perf.mjs` (10k × 10 by
default), open `/projects/<id>` with `NEXT_PUBLIC_EDITOR_V2=1`.

1. Browser axe (axe DevTools extension) on the editor, each right-panel tab and
   each dialog — confirms `color-contrast` and anything layout dependent.
2. NVDA + Firefox and VoiceOver + Safari, for each:
   - Tab into the grid: the first language row reads key, language, status,
     value; arrow keys move between language rows and namespace rows; the key
     description is read as the description.
   - Enter opens the editor (CodeMirror is labelled "<key> · <taal>"); type,
     Enter saves → "… opgeslagen." is read once, without moving focus.
   - Space selects a row ("geselecteerd"); the bulk bar is reachable.
   - Plural / variant tabs inside a row are announced as tabs with a selected
     state.
   - Right panel tabs (Context, Assist, Historie, Reacties) and their content;
     the screenshot view dialog (Esc closes, focus returns).
   - Add key (Alt+N), shortcut help (?), view settings: focus moves in and
     back, Esc closes.
3. Performance profile while scrolling the seeded project: ≥ 50 fps, no long
   tasks > 200 ms when typing in a cell.

## Flag flip (prepared, not merged)

Draft PR: default on, `NEXT_PUBLIC_EDITOR_V2=0` keeps v1 for one release.
Touches `editorV2Enabled()` (app/projects/[projectId]/load-project.ts),
`components/dashboard-shell.tsx` (project tree), their tests, `.env.example`,
CHANGELOG.

## Legacy editor removal (plan, release after the flip)

The v2 project routes (`components/editor/project-tab-view.tsx`) no longer
render `components/catalog-editor.tsx`. Steps:

1. Done: the Quality, Intelligence, Releases and CDN sections are standalone
   components (`project-quality-panel`, `project-intelligence-panel`,
   `project-releases-panel`, `project-cdn-panel`, shared `publish-notice`);
   the v1 `CatalogEditor` imports the same sections for its tabs.
2. Delete the v1 editor grid (`CatalogEditor` editor tab, `components/editor/editor-grid.tsx`
   if unused, the v1 branches in `page.tsx` / `project-tab-page.tsx`) and the
   flag itself.
3. Update `components/a11y.test.tsx` (EditorGrid smoke) and the coverage
   include list; statements stay at 100 %.
4. Docs on lexisync.app: editor pages and screenshots (docs-site repo).
