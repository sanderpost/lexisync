# LexiSync — Design Spec: Project-Scoped API Keys Management UI

> Owner: UX. Implements: developer. Review: QA + reviewer (security).
> Scope: project-scoped API keys (name, scopes, preview, created, expires, last used), create dialog, delete confirm, copy-once secret.

## 0. Route & placement
- Route: `/dashboard/projects/[id]/settings/api-keys` (or tab within project settings). Add nav entry under project workspace "Settings → API keys".
- Also global keys at `/dashboard/settings` (existing) remain; project-scoped is a filtered subset with `projectId` bound. Reuse same components with `scope="project" | "org"`.

## 1. Layout
Page: title "API keys" + subtitle "Manage keys for this project. Secrets are shown only once at creation."
Toolbar: search input (left) + "Create key" primary button (right).
Table below, full width, dense (`text-sm`), horizontal scroll on small screens.

### Table columns
| Column | Width | Content |
|---|---|---|
| Name | min 160px, flex 2 | bold name + optional description (muted, truncated) |
| Scopes | min 180px | chip list (max 3 visible + "+N") |
| Key preview | 140px | mono `lx_••••abcd` + copy (preview only) |
| Created | 120px | relative + tooltip absolute |
| Expires | 120px | date or "Never" + status chip (active/expiring/expired) |
| Last used | 120px | relative or "Never" |
| Actions | 80px | overflow menu (⋯): Revoke |

Row height 40px comfortable / 32px compact (reuse density token). Hover row highlight. Click row → opens details drawer (optional, v2); v1: no row click, actions via menu.

Empty state: "No API keys yet." + "Create your first key" button. Illustration-free.

## 2. Create dialog
Modal (desktop) / full-screen sheet (mobile). Title "Create API key".

Fields:
1. **Name** (required) — text input, max 64, placeholder "e.g. CI deploy key". Validation: non-empty, unique within project.
2. **Scopes** (required) — multi-select checkbox group in 2 columns. Available scopes: `read:catalog`, `write:catalog`, `publish`, `translate`, `quality:read`, `mcp`. Each with label + short description. "Select all" link (top right of group). At least one required.
3. **Expiration** — segmented control: `7 days` | `30 days` | `90 days` | `Custom` | `Never`. Custom reveals date picker (native `<input type="date">`, min = tomorrow). Presets compute date = now + N days (end of day UTC).
4. **Description** (optional) — textarea, max 280.

Footer: Cancel (secondary) + "Create key" (primary). Disable submit until valid. Loading state on button.

### Copy-once secret display (after create)
Replace form with a success panel:
- Heading "Key created" + check icon.
- Secret shown in a mono box with `Copy` button and "Reveal/hide" toggle. Default revealed.
- Warning banner (amber): "This secret is shown only once. Copy it now — you won't be able to see it again."
- "Done" button closes dialog. On close, secret cleared from state (no re-open).
- `data-testid="secret-display"`, `data-testid="copy-secret"`.

## 3. Delete / revoke
Row action "Revoke" → confirm dialog:
- Title "Revoke API key?"
- Body "Revoking '{name}' immediately disables it. This cannot be undone."
- Input: type key name to confirm (for safety) OR checkbox "I understand". Use name-typing for high-risk? Recommend checkbox for speed but name-typing for keys with publish scope. Simplify: always checkbox "I understand this key will stop working immediately."
- Buttons: Cancel + "Revoke" (destructive, rose).
- On success: toast "Key revoked", row removed with fade.

## 4. States & a11y
- Loading: skeleton rows (6).
- Error: inline banner with retry.
- Scope chips: `aria-label` full list on hover/focus; tooltip.
- Dialog: focus trap, ESC closes (but block if secret not copied? No—allow close; show toast "Secret discarded" if not copied). `role="dialog" aria-modal`.
- Table: `role="table"`, headers `scope="col"`, sortable? v1 not sortable. Add `aria-sort` none.
- Destructive button focus ring rose.
- All copy via t(key,{defaultValue}).

## 5. Copy (i18n keys, defaultValue)
- `apiKeys.title` = "API keys"
- `apiKeys.subtitle` = "Manage keys for this project. Secrets are shown only once at creation."
- `apiKeys.create` = "Create key"
- `apiKeys.empty` = "No API keys yet."
- `apiKeys.emptyCta` = "Create your first key"
- `apiKeys.col.name/scopes/preview/created/expires/lastUsed` 
- `apiKeys.never` = "Never"
- `apiKeys.expiring` = "Expiring soon"
- `apiKeys.expired` = "Expired"
- `apiKeys.dialog.title` = "Create API key"
- `apiKeys.dialog.name` = "Name"
- `apiKeys.dialog.scopes` = "Scopes"
- `apiKeys.dialog.selectAll` = "Select all"
- `apiKeys.dialog.scopesRequired` = "Select at least one scope"
- `apiKeys.dialog.expiration` = "Expiration"
- `apiKeys.dialog.description` = "Description (optional)"
- `apiKeys.dialog.submit` = "Create key"
- `apiKeys.secret.title` = "Key created"
- `apiKeys.secret.warning` = "This secret is shown only once. Copy it now — you won't be able to see it again."
- `apiKeys.secret.copy` = "Copy"
- `apiKeys.secret.copied` = "Copied"
- `apiKeys.secret.done` = "Done"
- `apiKeys.revoke.title` = "Revoke API key?"
- `apiKeys.revoke.body` = "Revoking '{name}' immediately disables it. This cannot be undone."
- `apiKeys.revoke.confirm` = "I understand this key will stop working immediately."
- `apiKeys.revoke.submit` = "Revoke"
- `apiKeys.revoke.success` = "Key revoked"
- `apiKeys.toast.discarded` = "Secret discarded"

## 6. data-testid
- `api-keys-table`, `api-keys-row`, `api-key-name`, `scopes-chip`, `key-preview`, `create-key-button`, `create-key-dialog`, `scope-checkbox`, `expiration-preset`, `custom-date`, `secret-display`, `copy-secret`, `revoke-dialog`, `revoke-confirm-checkbox`, `revoke-submit`.

## 7. Security notes (for reviewer)
- Secret returned only in create response; never in list. Preview = last 4 chars.
- Revoke is soft-delete (revokedAt) not hard delete; audit log entry.
- Rate-limit create (e.g. 10/hour/project). Scope validation server-side.
- Copy button uses navigator.clipboard; fallback select+execCommand.
