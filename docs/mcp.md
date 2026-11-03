# MCP server

LexiSync ships an MCP server (`packages/lexisync-mcp`) exposing platform data
to MCP-compatible clients. It reuses the existing `lib/*` layer; no business
logic is duplicated.

## Auth

Uses existing API keys. Credentials must include the `mcp` scope:

```
ALL_SCOPES now includes 'mcp'
```

Pass the key via `x-api-key` / `Authorization: Bearer` (HTTP) or
`LEXISYNC_API_KEY` (stdio).

## Transports

- **HTTP / SSE (Streamable HTTP):** `GET/POST/DELETE /api/mcp`
- **stdio:** `npx tsx scripts/mcp-stdio.ts` (or compile and run)

## Tools

- `ping` — health check
- `list_projects` — projects for the authenticated org

## Typecheck / build

```bash
npm run typecheck
npm run build
```
