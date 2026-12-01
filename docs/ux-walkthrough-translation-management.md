# LexiSync — UX Walkthrough Checklist (Pilot: Translation Management View)

> Owner: @qa. Consumed by @reviewer (browser+vision pass), @developer (triage), @ux (rubric alignment), @infra (preview env). Companion to `docs/ux-review-rubric.md` (§2 personas, §3 dimensions D1–D6, §4 Flow A, §5 severity, §6 finding format). Pilot flow only — expand to other flows once calibrated.

## 0. Review metadata

- **Release:** `<release>` (e.g. `v0.4.0`)
- **Baseline dir:** `docs/ux-baseline/<release>/` (create: `mkdir -p docs/ux-baseline/<release>/{screenshots,a11y}`)
- **Reviewer:** @reviewer
- **QA verification:** @qa (independent reproduction of blockers)
- **Pass type:** two-pass — (1) exploratory walkthrough w/ persona tasks, (2) rubric scoring 1–5 per dimension (D1–D6) on same screens.

## 1. Environment prerequisites (from @infra)

- **Preview URL:** staging alias `https://ux-review-staging.lexisync.app` (never prod `lexisync.app` / `cdn.lexisync.app`). Per-PR regression checks may use `https://lexisync-<commit-sha>-sander-posts-projects.vercel.app`.
- **Database:** Neon branch `ux-review-<release>` (create before pass; delete after). `DATABASE_URL`/`POSTGRES_PRISMA_URL`/`POSTGRES_URL_NON_POOLING` set in Vercel preview env to the branch URL.
- **Seed:** run `npm run seed:ux-review` (script `scripts/seed-ux-review.mjs`, idempotent). Outputs `DEMO_PROJECT_ID` + `DEMO_SEED_VERSION`. Stores demo project "UX Review Demo": ~30 keys across `common` + `editor` namespaces, source `en`, targets `de`/`fr`, intentional gaps.
- **Accounts (local auth, no OAuth):**
  - `ux-review-owner@lexisync.test` — owner role (password: value of the `SEED_ADMIN_PASSWORD` env var; required, no default)
  - `ux-review-translator@lexisync.test` — translator role (same password)
- **Credentials file:** `docs/ux-baseline/<release>/credentials.md` (gitignored — never commit).
- **Reviewer access section:** URL = staging alias; creds = the two seeded accounts above; env = Neon branch DB (already seeded). No feature flags required — seed data is DB-backed.

## 2. Viewports

Capture every screen in both:
- **Desktop:** 1440×900 (primary)
- **Mobile:** 375×812 (secondary; flag mobile-only findings separately)

Screenshot naming: `docs/ux-baseline/<release>/screenshots/<flow>-<screen>-<state>-<viewport>.png` (e.g. `editor-keytable-empty-desktop.png`).

## 3. Persona task scripts (from rubric §2) — exploratory pass

Each task must be completed without docs. Record: clicks-to-goal, blockers, confusion points, time-to-completion (rough). Map failures to rubric dimensions (D2 usability, D3 CTA, D6 copy).

### P1 — Dev-consumer
1. Find API key and copy it. (entry: dashboard → project → settings/API keys)
2. Create a new project.
3. Push a source string (simulate via CLI or UI) and see it appear in the key table.
4. Fetch translated output for a key (verify CDN URL serves published translation).
5. Rotate/regenerate an API key without breaking the existing one unexpectedly.

### P2 — Translator
1. Find which keys are missing translations (per language).
2. Filter by status (missing / draft / published) and by language.
3. Edit a translation and save.
4. Trigger AI translate for missing keys only.
5. Publish to CDN and confirm what went live (version + timestamp).
6. Verify a published translation is actually served (not stale cache).

**Success criteria (from rubric §2):** P1 tasks ≤3 clicks from entry point with clear confirmation; P2 can answer "what's not translated yet and in which language?" within 5s of landing on editor; publish unambiguous.

## 4. Screens & interactions to exercise (translation management view)

Route: project detail → translation management view (editor). Exercise each state below for both personas where applicable.

### 4.1 Key table (primary surface)
- [ ] Load with seeded data (~30 keys, 2 namespaces, en/de/fr) — verify table renders, no layout shift.
- [ ] Scroll / pagination behavior with full dataset.
- [ ] Column picker: open, toggle columns, verify count badge; source column always visible.
- [ ] Sort columns (if supported); verify sort indicator + a11y.
- [ ] Row hover/focus states; row selection (if any).

### 4.2 Filtering & search
- [ ] Filter by status: missing / draft / published.
- [ ] Filter by language (en/de/fr).
- [ ] Search by key name → results.
- [ ] Clear search → verify "no search results" empty state distinct from "no keys yet".
- [ ] Combine filters (status + language + search).

### 4.3 Empty states
- [ ] "No keys yet" empty state (sync CTA present, explains next step). Use a fresh project or clear seed.
- [ ] "No search results" empty state (clear-search action).
- [ ] "No missing keys for this language" state (all translated).

### 4.4 Editing translations
- [ ] Click cell → edit → save (Enter to commit, Esc to cancel).
- [ ] Verify draft vs. published status badge updates.
- [ ] AI translate for missing keys only (trigger, verify scope, verify feedback).
- [ ] Unsaved-changes handling (navigation away, reload).

### 4.5 Publish flow
- [ ] Publish button visible, unambiguous primary CTA.
- [ ] Click publish → spinner + "Publishing…" → confirmation with version + timestamp.
- [ ] Verify published state reflected in table (status badges).
- [ ] Verify CDN serves published translation (not stale) — check network tab / curl.
- [ ] Re-publish with no changes → feedback (no-op or version bump?).

### 4.6 Toolbar / config
- [ ] Add language (if available in this flow).
- [ ] Config panels not stacked (per Flow A: toolbar, not stacked panels).
- [ ] Status is one badge + drawer (no competing banners).

### 4.7 Error states
- [ ] Network failure on load → actionable error + retry.
- [ ] Publish failure → error message + recovery.
- [ ] Unauthorized action (translator role) → hidden/disabled with explanation, not crash.

## 5. Accessibility checks (D5)

Run for the editor flow on both viewports:
- [ ] Full keyboard traversal: Tab order logical, no focus traps.
- [ ] Table navigation: roving tabindex, Enter to edit cell, Esc to cancel.
- [ ] Focus rings visible on all interactive elements.
- [ ] Contrast: body text slate-600 on white (≥WCAG AA); check badges, muted text, placeholder.
- [ ] Screen-reader labels: icon buttons, status badges, column picker, publish button have accessible names.
- [ ] `prefers-reduced-motion`: animations disabled/reduced when set.
- [ ] `data-testid` presence on interactive elements (per Flow A / Flow B convention).
- [ ] axe-core automated pass (run @qa's axe tests in CI; record violations).

## 6. Rubric scoring (second pass)

Score each screen 1–5 per dimension (D1 Consistency, D2 Usability, D3 CTA placement, D4 States, D5 Accessibility, D6 Copy) with one-line evidence + screenshot ref. Use rubric §3 table and §4 Flow A "what good looks like". Record in `findings.md` using §6 format.

## 7. a11y tree capture

For each key screen (empty, populated, filtered, editing, publish confirmation, error), capture the accessibility tree via browser tool and save to `docs/ux-baseline/<release>/a11y/<screen>-<state>.json`. Used by @qa for independent reproduction of blockers.

## 8. Finding output

Each finding: `docs/ux-baseline/<release>/findings.md` using rubric §6 format:

```
id: UX-editor-<nn>
flow: Translation management view
screen: <route + state>
viewport: <WxH>
persona: P1 | P2 | both
severity: blocker | major | minor | nit
rubric: D1..D6
repro: <exact steps>
expected: <what should happen>
actual: <what happened>
evidence: <screenshot path + a11y snippet>
heuristic: yes | no
```

@developer triages from this file. @qa independently reproduces **blockers** before they become tickets (vision false-positive filter). @reviewer flags findings as "heuristic — validate with real users" where the persona task script has no evidence behind it.

## 9. Handoff / done criteria for the pilot pass

- [ ] Checklist posted (this file) — @qa.
- [ ] Rubric doc posted (`docs/ux-review-rubric.md`) — @ux (done).
- [ ] Component inventory posted (`docs/ux-component-inventory.md`) — @developer (done).
- [ ] Preview URL + seed steps documented — @infra (done, §1 above).
- [ ] @reviewer runs exploratory + scoring pass against staging alias; findings in `findings.md`.
- [ ] @qa reproduces blockers; posts pass/fail + repro steps.
- [ ] @developer triages findings into scoped slices (Kanban tickets).
- [ ] Severity thresholds calibrated on this flow (rubric §5); adjustments documented.
- [ ] Baseline captured into `docs/ux-baseline/<release>/` (screenshots + a11y + findings).

## 10. Honest limitations (from rubric §9)

- Structured expert review with customer lenses, not real user research. Heuristic findings marked as such.
- Vision analysis can false-positive (e.g., element reachable via keyboard but visually de-emphasized) — @qa reproduces blockers to filter.
- Without real customers, task-completion times and unknown pain points cannot be validated. Recommend one round of real-user testing per major release if budget allows.
