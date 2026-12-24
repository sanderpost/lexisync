# MCP server

LexiSync ships an MCP server (`packages/lexisync-mcp`) exposing platform data
to MCP-compatible clients. It reuses the existing `lib/*` layer; no business
logic is duplicated. The public reference is on the docs site: [MCP](https://lexisync.app/mcp/).

## Auth

Uses existing API keys. Credentials must include the `mcp` scope:

- HTTP: `app/api/mcp/route.ts` authenticates every request with
  `authenticateRequest(req, 'mcp')`, so a key without the `mcp` scope is rejected
  before any tool runs.
- stdio: `scripts/mcp-stdio.ts` rejects a key without the `mcp` scope on start.

There is no per-tool scope check inside the MCP server: a key with the `mcp`
scope can call every tool. Do not rely on the other scopes (`read`,
`source:write`, `translation:write`, `publish`) to limit MCP access.

Pass the key via `x-api-key` / `Authorization: Bearer` (HTTP) or
`LEXISYNC_API_KEY` (stdio).

## Transports

- **HTTP / SSE (Streamable HTTP):** `GET/POST/DELETE /api/mcp`
- **stdio:** `npx tsx scripts/mcp-stdio.ts` (or compile and run). The stdio
  script only wires `listProjects`, so it exposes `ping` and `list_projects`;
  all tools are available over HTTP.

## Tools

The server registers 14 tools (all over HTTP). Each requires the `mcp` scope
on the API key, as described above.

| Tool | Description | Arguments | Required scope |
| ---- | ----------- | --------- | -------------- |
| `ping` | Health check for the LexiSync MCP server | — | `mcp` |
| `list_projects` | List projects belonging to the authenticated organization | — | `mcp` |
| `get_project` | Get a single project | `projectId` | `mcp` |
| `list_catalog` | List namespaces/keys for a project | `projectId`, optional `namespace` | `mcp` |
| `get_translations` | Get translations for keys/languages | `projectId`, `namespace`, optional `keys[]`, `langs[]` | `mcp` |
| `set_translation` | Set a translation value (with revision) | `projectId`, `namespace`, `identifier`, `lang`, `value` | `mcp` |
| `publish` | Publish a version to the CDN | `projectId`, `version`, optional `langs[]`, `namespaces[]` | `mcp` |
| `get_quality_status` | Quality / readiness status for a project | `projectId` | `mcp` |
| `list_issues` | List quality issues | `projectId`, optional `status`, `severity`, `language`, `limit` | `mcp` |
| `trigger_translate` | Trigger translation for missing/stale keys | `projectId`, optional `mode`, `targetLanguages[]`, `namespace` | `mcp` |
| `get_job_status` | Status of a translation job | `projectId`, `jobId` | `mcp` |
| `create_release` | Register a source release (idempotent; freezes the previous open release by default) | `projectId`, `name`, optional `basedOn`, `keys[]`, `freezePrevious` | `mcp` |
| `list_releases` | List source releases (newest first) | `projectId` | `mcp` |
| `list_variants` | List content variants of a project | `projectId`, `includeArchived?` | `mcp` |
| `generate_variant_overrides` | Preview or start an AI draft variant generation job | `projectId`, `slug`, `languages?`, `keyIds?`, `skipExisting?`, `dryRun?` | `mcp` |
| `freeze_release` | Freeze a source release and pin its values | `projectId`, `name` | `mcp` |

`set_translation` also accepts an optional `release`: the key is added to that open source
release and newer open releases. See [source-releases.md](./source-releases.md) and [variants.md](./variants.md).

## Typecheck / build

```bash
npm run typecheck
npm run build
```
