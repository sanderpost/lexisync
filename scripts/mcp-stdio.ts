import prisma from '@/lib/prisma';
import { getOrganizationByKey } from '@/lib/auth';
import { createLexiSyncMcpServer } from '@/packages/lexisync-mcp/src/server';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

async function main() {
  const apiKey = process.env.LEXISYNC_API_KEY;
  if (!apiKey) {
    console.error('LEXISYNC_API_KEY is required for stdio transport');
    process.exit(1);
  }
  const org = await getOrganizationByKey(apiKey);
  if (!org || !org.scopes.includes('mcp')) {
    console.error('Invalid API key or missing mcp scope');
    process.exit(1);
  }
  const server = createLexiSyncMcpServer({
    orgId: org.id,
    scopes: org.scopes,
    listProjects: async () => {
      const projects = await prisma.project.findMany({
        where: { organizationId: org.id },
        select: { id: true, name: true, referenceLng: true },
        orderBy: { createdAt: 'desc' },
      });
      return projects;
    },
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
