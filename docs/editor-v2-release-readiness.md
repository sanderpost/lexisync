# Editor v2 — release readiness (ED-20)

Status of the audit that has to pass before Editor v2 becomes the default. The
flag flip and the removal of the legacy editor needed an explicit go from the PO.
Both are done (see below).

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

## Browser pass (P1-01)

### Automated in browser CI (done, 15 Dec 2026)

Playwright 1.66.0 (its bundled Chromium), @axe-core/playwright 4.14.1 / axe-core 4.14.1,
rule tags WCAG 2.0/2.1 A + AA (including `color-contrast`), serious and critical
violations fail the build. Specs: `e2e/tests/a11y.spec.ts` (pages) and
`e2e/tests/a11y-editor.spec.ts` (editor), `e2e/tests/perf.spec.ts` (budgets).

- Axe on the editor with each right-panel tab open (Context, Assist, Historie,
  Reacties) and with the Add key dialog, the shortcut help and view settings open:
  **0 serious or critical violations**.
  - Findings, fixed in the same PR (#122): hints and empty-state text in the Context
    tab, Assist tab, screenshots section and the shortcut help used `text-slate-400`
    (2.56:1 on white, 4.5:1 needed); now `text-slate-600`.
  - The screenshot view, glossary quick add, propagate offer, save conflict and bulk bar
    are opened by `e2e/tests/a11y-dialogs.spec.ts` (`e2e/dialog-fixtures.ts`) and included
    in the same serious/critical axe gate. jsdom axe above still covers them without layout.
- 10k × 10 catalog, scripted scroll for 3 s plus typing 38 characters in a cell on the
  CI runner (headless Chromium, software rendering): **0 long tasks (worst 0 ms, budget
  200 ms)**; scroll frame rate 59 fps (logged, not asserted).

### Still manual (Sander)

Seed: `PERF_PROJECT_ID=<id> node scripts/seed-editor-perf.mjs` (10k × 10 by
default), open `/projects/<id>`. Record date and versions here when done, and open an
issue for every finding.

1. Screenreader pass on the dialogs CI now opens with axe (screenshot view, glossary quick add,
   propagate offer, save conflict, bulk bar). Colour contrast on those dialogs is in the browser CI.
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
3. Performance profile (DevTools Performance) while scrolling the seeded project on a
   real GPU: ≥ 50 fps (CI measured 59 fps in software rendering, which is only an
   indication).

| Check | Browser + screenreader | Version | Date | Result / issue |
| --- | --- | --- | --- | --- |
| Axe on those dialogs | Chrome | | | covered by e2e/tests/a11y-dialogs.spec.ts |
| Grid, editor, bulk bar, variant tabs | NVDA + Firefox | | | |
| Grid, editor, bulk bar, variant tabs | VoiceOver + Safari | | | |
| Panel tabs and dialogs | NVDA + Firefox | | | |
| Panel tabs and dialogs | VoiceOver + Safari | | | |
| Scroll profile (≥ 50 fps) | Chrome | | | |

## Flag flip and legacy removal

- Flag flip (#89, merged 6 Dec 2026): **done**. Editor v2 became the default and shipped in 1.1.0.
- Legacy removal (#94, merged 6 Dec 2026): **done**. `components/catalog-editor.tsx`,
  `components/editor/editor-grid.tsx`, the unused Get-to-CDN banner, the flag
  (`lib/editor-v2/flag.ts`) and every v1 branch are gone; `NEXT_PUBLIC_EDITOR_V2`
  is ignored. The Releases and CDN & audit sections live in
  `project-releases-panel.tsx` / `project-cdn-panel.tsx` (shared
  `publish-notice.tsx`). The editor docs on lexisync.app (#95) went live with it.
