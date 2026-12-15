import prisma from '@/lib/prisma';
import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; ns: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, ns: raw } = await ctx.params;
  const name = decodeURIComponent(raw);
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const ns = await prisma.namespace.findFirst({
    where: { projectId, name },
    include: {
      keys: {
        orderBy: { identifier: 'asc' },
        include: { translations: true },
      },
    },
  });
  if (!ns) return apiError('not_found', `Namespace "${name}" not found`, 404);

  return apiOk({
    projectId,
    name: ns.name,
    keys: ns.keys.map((k) => ({
      identifier: k.identifier,
      translations: Object.fromEntries(k.translations.map((t) => [t.languageCode, t.value])),
    })),
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'keys.write');
  if ('error' in auth) return auth.error;
  const { projectId, ns: raw } = await ctx.params;
  const name = decodeURIComponent(raw);
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const ns = await prisma.namespace.findFirst({ where: { projectId, name } });
  if (!ns) return apiError('not_found', `Namespace "${name}" not found`, 404);

  await prisma.namespace.delete({ where: { id: ns.id } });
  return apiOk({ ok: true, deleted: name });
}
