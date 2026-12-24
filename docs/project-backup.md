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
| `variants.json` | Content Variants: each variant's slug, name, parent (by slug), terminology instruction and archive date, its glossary terms and its overrides (namespace, key, language, value, draft/active, review status, origin, stale). Root variants come before child variants. Backups made before this file existed restore with no variants. |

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
| Source Releases (releases, key manifests, pins) | release/publish history; CI/CD registers releases again |
| Variant override revision history | revision history, like translation revisions |

### Limits

The server refuses a backup above 100 MB, 5000 files or 100 000 keys (HTTP 413).

## Restore

- Dashboard: **New project** → **Restore a project backup**. Choose the zip, optionally give the new
  project another name, and press **Restore as new project**.
- HTTP: `POST /api/projects/restore` with the zip as the request body
  (`Content-Type: application/zip`) and an optional `?name=`. Answer: `201` with
  `{ projectId, name, schemaVersion, counts, warnings }`.

### Restore always creates a new project

A restore never overwrites. It creates a new project in the organization you are signed in to;
existing projects are not touched. To replace a project, restore the backup and delete the old
project yourself afterwards.

- **Rights:** `project.manage` in the organization of your session (owner, admin, manager), the
  same right that creates a project. The organization cannot be chosen in the request, so nobody
  can restore into an organization where they do not have that right.
- **Limits:** the instance limits apply as for any other write (`LIMIT_MAX_PROJECTS`,
  `LIMIT_MAX_KEYS`, `LIMIT_MAX_LANGUAGES`, `LIMIT_MAX_NAMESPACES`, `LIMIT_MAX_VALUE_BYTES`).
- **Checks before writing:** zip paths with `..`, an absolute path or a backslash are refused (zip
  slip); the body, the unpacked size and the file count are capped at 100 MB and 5000 files; a
  newer `schemaVersion` is refused (422); duplicate keys or languages, invalid language codes,
  links to screenshots that are not in the zip and images that are not PNG, JPEG or WebP up to 5 MB
  are refused (400).
- **History:** revision history is not in the backup, so every restored value starts at revision 1
  with origin `restore`. Review status, reject reason, draft/active, stale and origin are kept; an
  approved value is approved at its new revision 1.
- **Glossary and translation memory** go through the P2-11 importers, so each is limited to
  20 000 rows. Rows in a language the new project does not have are reported as warnings.
- **All or nothing:** settings, languages, namespaces, keys and translations are written in one
  transaction. If storing screenshots or importing the glossary or translation memory fails, the
  new project is deleted again. Screenshot files already stored for it may stay behind in storage.
- Each restore writes an audit row `project.backup.restore`.
- The proxy buffers request bodies, 10 MB by default. `experimental.proxyClientMaxBodySize` in
  `next.config.ts` raises that to 110 MB, above the 100 MB restore cap, so a large backup is not
  cut. The same applies to the file, translation memory and glossary imports (20 MB).

## Nightly export (optional)

Off by default. Set `BACKUP_EXPORT_DIR` to turn it on:

| Variable | Default | Meaning |
| --- | --- | --- |
| `BACKUP_EXPORT_DIR` | empty (off) | Directory for the backups, e.g. `/data/backups` on the `/data` volume |
| `BACKUP_EXPORT_RETENTION` | `7` | Backups kept per project (1–365) |
| `BACKUP_EXPORT_HOUR` | `2` | Hour (UTC, 0–23) from which the daily run starts |

- The server checks every 15 minutes; once the hour has passed it exports every project of every
  organization once that day, to
  `<BACKUP_EXPORT_DIR>/<organization slug>/<project id>/lexisync-backup-<name>-<yyyy-mm-dd>.zip`.
  A project that already has a file for today is skipped, so a restart does not export twice.
- A file is written as `.partial` and renamed when complete.
- **Retention:** after writing, only the newest `BACKUP_EXPORT_RETENTION` files named
  `lexisync-backup-…-<date>.zip` are kept in each project folder. Other files are never deleted.
- **Replicas:** a lock file `.lexisync-backup.lock` in the directory makes sure only one replica on
  a shared volume runs at a time (a lock older than 6 hours is taken over).
- A project that fails (for example above the 100 MB cap) is logged with its id and skipped; the
  others go on. The log never contains file contents.
- The files contain all project content (but no secrets, see above). Keep the directory readable only
  by the operator, and copy it off the machine if it is your only backup.
- The job starts from `instrumentation.ts` when the Node.js server starts. There is no new
  workflow or cron.

## Schema version

`manifest.json` carries `schemaVersion` (now 1). A restore reads every version up to its own
and refuses a newer one with: *"This backup uses schema version N, made by a newer LexiSync. This
version reads up to schema version M. Upgrade LexiSync and try again."*
