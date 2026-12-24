# lexisync-mcp

[Model Context Protocol](https://modelcontextprotocol.io) server for
[LexiSync](https://github.com/sanderpost/lexisync) — open-source, self-hosted translation
management.

## Most users: use your instance's endpoint

Every LexiSync instance already serves MCP over Streamable HTTP at **`{your-instance}/api/mcp`**.
Create an API key with the `mcp` scope in the dashboard and point your MCP client at it:

```json
{
  "mcpServers": {
    "lexisync": {
      "url": "https://lexisync.example.com/api/mcp",
      "headers": { "Authorization": "Bearer sk_your_key" }
    }
  }
}
```

There is no hosted default — always use the URL of your own instance.

## Tools

`ping`, `list_projects`, `get_project`, `list_catalog`, `get_translations`, `set_translation`,
`publish`, `get_quality_status`, `list_issues`, `trigger_translate`, `get_job_status`,
`create_release`, `list_releases`, `freeze_release`, `list_variants`, `generate_variant_overrides`.
Tools are only registered when the host provides the matching data function.

`set_translation` accepts an optional `release` (an open source release the key is added to,
plus newer open releases). Source Releases / OTAP: [docs/source-releases.md](../../docs/source-releases.md). Content Variants: [docs/variants.md](../../docs/variants.md).

## Embedding the server

This package contains the tool definitions and transports; the host supplies the data layer.

```ts
import { createLexiSyncMcpServer, handleMcpHttpRequest } from 'lexisync-mcp';

// Streamable HTTP (e.g. a fetch-style route handler)
export async function POST(req: Request) {
  return handleMcpHttpRequest(req, {
    orgId: 'org_123',
    scopes: ['mcp'],
    listProjects: async () => [{ id: 'p1', name: 'Web', referenceLng: 'en' }],
  });
}

// Or connect any MCP transport yourself
const server = createLexiSyncMcpServer({ orgId: 'org_123', scopes: ['mcp'] });
```

Requires Node.js ≥ 20. ESM only.

## License

MIT
