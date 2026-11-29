# LexiSync — UX Review: API Keys Empty State (screenshot review)

> Source: orchestrator description of shipped empty state. Recommendations for developer.

## 1. Layout
- Card: `bg-surface rounded-lg border border-lx-line shadow-sm p-6`. Keep max-width 960px centered within project settings container; don't stretch full viewport (table will later).
- Title row: `flex items-center justify-between gap-4 mb-4`. Title left (`text-lg font-semibold`), actions right. Avoid title competing with the "Intelligence tab" link on the same row — move that link to a secondary line below title or into an info banner.
- "Intelligence tab" link: render as subtle `text-sm text-sky-600 hover:underline` on its own line: "Need auto-translate policies or style guides? → Intelligence tab". Don't make it a competing primary affordance.

## 2. Empty state
- Centered block, `py-12`, max-w-sm mx-auto, text-center.
- Icon: use a key glyph (lucide `KeyRound`) at 40px in slate-300, above text. (Optional but aids scan.)
- Heading "No API keys yet" (`text-base font-semibold text-lx-ink`).
- Supporting line (muted, 14px): "Create a key to authenticate the CLI, SDK, or MCP server. Secrets are shown only once."
- Primary CTA "Create your first key" (`bg-sky-600 text-white`, h-10 px-4). Single CTA; no secondary.
- Remove duplicate "Create key" button in toolbar when empty? Keep toolbar button but disable search; OR hide toolbar entirely in empty state and show only the empty CTA. Recommendation: hide search when empty, keep a single "Create key" button top-right (same as CTA) to avoid two competing buttons. Actually simplest: empty state owns the CTA; toolbar shows only title. When ≥1 key, toolbar shows search + create.

## 3. Search
- Search is unnecessary for empty state and low counts. Rules:
  - Hide search input when 0 keys.
  - Show when ≥ 8 keys OR always show but disabled with placeholder "Search keys (available after creation)"? Better: hide until ≥5 keys, then reveal. Use a threshold constant `SEARCH_MIN_ROWS = 5`.
  - When visible: debounce 150ms, clear button (×), `aria-label="Search API keys"`.

## 4. Create flow
- Clicking CTA opens create dialog (modal desktop / full-screen mobile). Focus moves to Name input on open.
- After creation, dialog switches to copy-once secret panel; on "Done", close and prepend new row to table with highlight (flash) for 2s.
- If user closes before copying secret: confirm "You haven't copied the secret. Close anyway?" (or toast "Secret discarded").

## 5. Copy
- Title: "API keys" (keep).
- Empty heading: "No API keys yet".
- Empty body: "Create a key to authenticate the CLI, SDK, or MCP server. The secret is shown only once."
- CTA: "Create your first key".
- Toolbar CTA (non-empty): "Create key".
- Search placeholder: "Search by name or scope…".
- Intelligence link: "Need auto-translate policies or style guides? Open Intelligence tab →".

## 6. Spacing
- Section padding: `px-6 py-4` (comfortable) since this is settings, not dense editor.
- Title-to-content: `mb-4`. Empty state: `py-12`.
- Button height 40px (h-10), input height 40px, aligned.
- Card gap between title and empty: 16px.

## 7. Accessibility
- Empty state container `role="status"` with `aria-live="polite"` so screen readers announce when list becomes empty.
- CTA receives focus on mount (`autoFocus` or ref focus in useEffect) when empty state renders.
- Search input (when shown): `aria-label`, `type="search"`.
- Intelligence link: descriptive text, not just "here".
- Color contrast: blue CTA on white OK; muted body text slate-500 on white = 4.6:1 (borderline) — use slate-600 (5.9:1) for body.
- Keyboard: Enter on CTA opens dialog; Esc closes.

## 8. data-testid additions
- `api-keys-empty`, `api-keys-empty-cta`, `api-keys-search`, `intelligence-tab-link`.

## Implementation note
Update `docs/ux-spec-api-keys.md` § empty state with these refinements. Developer: apply spacing/a11y; QA: axe pass on empty state.
