import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createLexiSyncMcpServer } from './server';
import type { LexiSyncMcpContext } from './server';

export async function handleMcpHttpRequest(
  req: Request,
  ctx: LexiSyncMcpContext,
): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });
  const server = createLexiSyncMcpServer(ctx);
  await server.connect(transport);
  return transport.handleRequest(req);
}
