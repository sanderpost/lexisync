# LexiSync — UX Spec: Project "Danger zone" (Settings)

> Route: `/dashboard/projects/[id]/settings` (bottom of page). Destructive: delete project.

## 1. Layout
- Section placed at the very bottom of settings page, separated by a top border (`border-t border-rose-200 mt-8 pt-6`).
- Heading "Danger zone" (`text-base font-semibold text-rose-700`) with a short intro line (muted): "Irreversible actions that affect this project and all its data."
- Single card with rose border (`border border-rose-200 rounded-lg bg-rose-50/40 p-4`) containing the delete action row:
  - Left: title "Delete this project" + description "Permanently remove this project, all keys, translations, versions, and CDN artifacts. This cannot be undone."
  - Right: destructive button "Delete project".
- On narrow screens: stack vertically (button full-width below text).

## 2. Confirmation dialog
- Modal (desktop) / full-screen sheet (mobile), `max-w-md`.
- Title: "Delete project '{name}'?"
- Body warning list (bullet, rose-700 icons):
  - "All keys and translations will be permanently deleted."
  - "All published versions and CDN artifacts will be removed."
  - "Team members will lose access."
  - "This action cannot be undone."
- Confirmation input: "Type the project name to confirm" — text input, must exactly match `project.name` (case-sensitive). Show expected name as a code chip above input: `Type {name} to confirm`.
- Checkbox (optional extra safety): "I understand this is permanent" — recommended to keep friction; but name-typing already sufficient. Use name-typing only to reduce friction slightly. Decision: name-typing required; no checkbox.
- Footer: Cancel (secondary) + "Delete project" (destructive, disabled until input matches exactly). While deleting: spinner + "Deleting…", disable Cancel? Keep Cancel enabled but confirm "Deletion in progress" tooltip.

## 3. Destructive styling
- Button: `bg-rose-600 text-white hover:bg-rose-700`, focus ring rose-400. Disabled: `bg-rose-300 cursor-not-allowed`.
- Section border/card rose tint. No red everywhere — only the action row card and button.
- Success: redirect to `/dashboard` with toast "Project deleted".

## 4. Warnings about data loss
- Inline in card description + dialog bullet list (above).
- Additionally show affected counts if available (optional v2): "This will delete {n} keys across {m} languages and {v} published versions." Nice-to-have; fetch on dialog open.

## 5. Keyboard & a11y
- Dialog: focus trap, ESC closes (unless deleting), `role="dialog" aria-modal="true" aria-labelledby`.
- On open, focus moves to the confirmation input.
- Destructive button disabled until exact match; `aria-disabled` + tooltip "Type the project name to enable".
- Live region announces "Deletion in progress" / errors.
- Reduced motion: no shake; use opacity transition only.

## 6. Copy (i18n keys, defaultValue)
- `dangerZone.title` = "Danger zone"
- `dangerZone.intro` = "Irreversible actions that affect this project and all its data."
- `dangerZone.delete.title` = "Delete this project"
- `dangerZone.delete.description` = "Permanently remove this project, all keys, translations, versions, and CDN artifacts. This cannot be undone."
- `dangerZone.delete.button` = "Delete project"
- `dangerZone.dialog.title` = "Delete project '{{name}}'?"
- `dangerZone.dialog.warning1` = "All keys and translations will be permanently deleted."
- `dangerZone.dialog.warning2` = "All published versions and CDN artifacts will be removed."
- `dangerZone.dialog.warning3` = "Team members will lose access."
- `dangerZone.dialog.warning4` = "This action cannot be undone."
- `dangerZone.dialog.confirmLabel` = "Type {{name}} to confirm"
- `dangerZone.dialog.confirmPlaceholder` = "Project name"
- `dangerZone.dialog.cancel` = "Cancel"
- `dangerZone.dialog.confirmButton` = "Delete project"
- `dangerZone.dialog.deleting` = "Deleting…"
- `dangerZone.dialog.mismatch` = "Name does not match"
- `dangerZone.toast.success` = "Project deleted"
- `dangerZone.toast.error` = "Failed to delete project"

## 7. data-testid
- `danger-zone`, `danger-zone-card`, `delete-project-button`, `delete-project-dialog`, `delete-confirm-input`, `delete-confirm-button`, `delete-cancel-button`, `delete-progress`.

## 8. Security/permission notes
- Only project owner/admin (role check server-side) can delete. Hide section for non-admins? Recommend: show but disable with tooltip "Only project owners can delete." Actually hiding is cleaner for non-admins; but showing disabled communicates capability. Decision: hide for non-admins (less noise).
- Server must verify membership/ownership and soft-delete? Recommend hard delete with audit log entry + cascade. Confirm with infra.
- Rate-limit delete (e.g. 3/hour/user).

## 9. Implementation notes
- Place section at bottom of settings page; anchor `#danger-zone` for deep link.
- Use existing dialog component if available; otherwise build accessible modal.
- On success: clear caches, redirect, toast.
- Keep behind no feature flag (destructive but standard); QA tests exact-match validation + a11y.
