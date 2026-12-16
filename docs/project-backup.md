# Project backup and restore (P2-13)

A project backup is one zip with everything needed to move a project to another LexiSync
instance or to keep a copy of it.

## Export

- Dashboard: **Import and export** → **Project backup** → **Download backup** (project managers,
  owners and admins: the `project.manage` right).
- HTTP: `GET /api/projects/:id/backup` with a dashboard session. The answer is
  `application/zip` named `lexisync-backup-<project>-<yyyy-mm-dd>.zip`.
- Each download writes an audit row `project.backup.export`.

### What is in the zip

| File | Contents |
| --- | --- |
| `manifest.json` | `format: "lexisync-project-backup"`, `schemaVersion`, `exportedAt`, counts, screenshot list, `excluded` |
| `project.json` | name, description, reference and source language, languages (name, source, review required), namespaces, quality config, auto-translate config, style guide, review queue threshold |
| `keys.json` | every key: namespace, identifier, description, max length, tags, screenshot links with highlight; every translation: value, draft/active, review status, reject reason, origin, stale |
| `glossary.csv` | the glossary in the P2-11 CSV format (all columns) |
| `translation-memory.tmx` | this project's translation memory as TMX 1.4 (P2-11) |
| `screenshots/00001.png` … | the screenshot images |

Revision history is not included (the ticket makes it optional). Storage paths and database ids
are not in the zip; screenshots get archive ids.

### Never included

| Left out | Why |
| --- | --- |
| API keys (`ApiCredential`, hashes, previews) and the organization keys | secrets |
| Machine translation provider keys | secrets |
| Webhooks, their secrets and deliveries | secrets, and the target may not exist on the new instance |
| Notification targets (Slack/Teams URLs) | secrets |
| Members, invitations, roles | belong to the organization |
| Two-factor secrets, recovery codes, sessions, sign-in accounts, OIDC identities | secrets |
| Organization-wide translation memory | belongs to the organization, not the project |
| Revision history, comments, tasks | not in this schema version |
| Audit log, publish history and CDN manifests, import batches, translate jobs and AI runs, quality issues | instance history; quality issues are found again |

### Limits

The server refuses a backup above 100 MB, 5000 files or 100 000 keys (HTTP 413).

## Schema version

`manifest.json` carries `schemaVersion` (now 1). A restore reads every version up to its own
and refuses a newer one with: *"This backup uses schema version N, made by a newer LexiSync. This
version reads up to schema version M. Upgrade LexiSync and try again."*
