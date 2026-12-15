import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { authenticateRequest } from '@/lib/api';
import { handleMcpHttpRequest } from '@/packages/lexisync-mcp/src/http';
import { publishProjectVersion } from '@/lib/catalog';
import { qualityStatusSummaryFast } from '@/lib/quality';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(req: NextRequest) {
  const auth = await authenticateRequest(req, 'mcp');
  if ('error' in auth) return auth.error;
  const orgId = auth.org.id;

  return handleMcpHttpRequest(req, {
    orgId,
    scopes: auth.org.scopes,
    listProjects: async () => {
      const projects = await prisma.project.findMany({
        where: { organizationId: orgId },
        select: { id: true, name: true, referenceLng: true },
        orderBy: { createdAt: 'desc' },
      });
      return projects;
    },
    getProject: async (projectId) => {
      return prisma.project.findFirst({ where: { id: projectId, organizationId: orgId } });
    },
    listCatalog: async (projectId, namespace) => {
      const namespaces = await prisma.namespace.findMany({
        where: { projectId, ...(namespace ? { name: namespace } : {}) },
        include: { keys: { select: { id: true, identifier: true } } },
      });
      return namespaces.map((n) => ({ name: n.name, keys: n.keys.map((k) => k.identifier) }));
    },
    getTranslations: async (projectId, nsName, keys, langs) => {
      const ns = await prisma.namespace.findFirst({ where: { projectId, name: nsName } });
      if (!ns) return {};
      const rows = await prisma.translation.findMany({
        where: {
          key: { namespaceId: ns.id },
          ...(langs?.length ? { languageCode: { in: langs } } : {}),
        },
        include: { key: true },
      });
      const out: Record<string, Record<string, string>> = {};
      for (const r of rows) {
        if (keys && !keys.includes(r.key.identifier)) continue;
        out[r.key.identifier] = out[r.key.identifier] || {};
        out[r.key.identifier][r.languageCode] = r.value;
      }
      return out;
    },
    setTranslation: async (projectId, nsName, identifier, lang, value) => {
      // P2-02: the key acts as the member who made it: their languages and role.
      if (!auth.org.access.can('translate', lang)) throw new Error('forbidden');
      const ns = await prisma.namespace.findFirst({ where: { projectId, name: nsName } });
      if (!ns) throw new Error('namespace_not_found');
      const key = await prisma.key.findFirst({ where: { namespaceId: ns.id, identifier } });
      if (!key) throw new Error('key_not_found');
      const row = await prisma.translation.upsert({
        where: { keyId_languageCode: { keyId: key.id, languageCode: lang } },
        update: { value },
        create: { keyId: key.id, languageCode: lang, value },
      });
      return row;
    },
    publish: async (projectId, version, langs) => {
      if (!auth.org.access.can('publish')) throw new Error('forbidden');
      return publishProjectVersion(projectId, version, langs);
    },
    getQualityStatus: async (projectId) => {
      return qualityStatusSummaryFast(projectId);
    },
    listIssues: async (projectId, filters) => {
      // Reuse quality validation? Return empty list placeholder
      return { issues: [], filters };
    },
    triggerTranslate: async (projectId, opts) => {
      return { status: 'not_implemented', projectId, opts };
    },
    getJobStatus: async (projectId, jobId) => {
      const job = await prisma.translateJob.findFirst({ where: { id: jobId, projectId } });
      return job;
    },
  });
}

export { handle as GET, handle as POST, handle as DELETE };
