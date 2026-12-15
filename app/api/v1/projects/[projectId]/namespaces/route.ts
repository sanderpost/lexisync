import prisma from '@/lib/prisma';
import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const namespaces = await prisma.namespace.findMany({
    where: { projectId },
    orderBy: { name: 'asc' },
    include: { _count: { select: { keys: true } } },
  });

  return apiOk({
    projectId,
    namespaces: namespaces.map((n) => ({
      name: n.name,
      keyCount: n._count.keys,
      createdAt: n.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'keys.write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: { name?: string };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }
  const name = body.name?.trim();
  if (!name) return apiError('validation_error', 'name is required');

  const ns = await prisma.namespace.upsert({
    where: { projectId_name: { projectId, name } },
    create: { projectId, name },
    update: {},
  });

  return apiOk({ name: ns.name, id: ns.id }, { status: 201 });
}
