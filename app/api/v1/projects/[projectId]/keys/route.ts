import prisma from '@/lib/prisma';
import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

async function ensureNamespace(projectId: string, name: string) {
  return prisma.namespace.upsert({
    where: { projectId_name: { projectId, name } },
    create: { projectId, name },
    update: {},
  });
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const { searchParams } = new URL(req.url);
  const namespace = searchParams.get('namespace') || undefined;
  const q = searchParams.get('q') || undefined;
  const limit = Math.min(Number(searchParams.get('limit') || 500), 2000);
  const offset = Math.max(Number(searchParams.get('offset') || 0), 0);

  const keys = await prisma.key.findMany({
    where: {
      namespace: {
        projectId,
        ...(namespace ? { name: namespace } : {}),
      },
      ...(q
        ? {
            OR: [
              { identifier: { contains: q } },
              { translations: { some: { value: { contains: q } } } },
            ],
          }
        : {}),
    },
    include: {
      namespace: { select: { name: true } },
      translations: true,
    },
    orderBy: { identifier: 'asc' },
    take: limit,
    skip: offset,
  });

  return apiOk({
    projectId,
    namespace: namespace || null,
    count: keys.length,
    offset,
    limit,
    keys: keys.map((k) => ({
      identifier: k.identifier,
      namespace: k.namespace.name,
      translations: Object.fromEntries(k.translations.map((t) => [t.languageCode, t.value])),
      updatedAt: k.updatedAt.toISOString(),
    })),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    namespace?: string;
    keys?: Array<string | { identifier: string; value?: string; languageCode?: string }>;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const namespace = body.namespace?.trim() || 'common';
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    return apiError('validation_error', 'keys must be a non-empty array of strings or objects');
  }

  const ns = await ensureNamespace(projectId, namespace);
  let created = 0;
  let updated = 0;

  for (const item of body.keys) {
    const identifier = typeof item === 'string' ? item : item.identifier;
    if (!identifier?.trim()) continue;
    const existing = await prisma.key.findUnique({
      where: { namespaceId_identifier: { namespaceId: ns.id, identifier: identifier.trim() } },
    });
    const key =
      existing ||
      (await prisma.key.create({
        data: { namespaceId: ns.id, identifier: identifier.trim() },
      }));
    if (existing) updated += 1;
    else created += 1;

    if (typeof item === 'object' && item.value !== undefined) {
      const languageCode = (item.languageCode || project.referenceLng).toLowerCase();
      await prisma.translation.upsert({
        where: { keyId_languageCode: { keyId: key.id, languageCode } },
        create: { keyId: key.id, languageCode, value: String(item.value) },
        update: { value: String(item.value) },
      });
    }
  }

  return apiOk({ ok: true, namespace, created, updated, total: created + updated }, { status: 201 });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const { searchParams } = new URL(req.url);
  const namespace = searchParams.get('namespace');
  const identifier = searchParams.get('identifier');
  if (!namespace || !identifier) {
    return apiError('validation_error', 'namespace and identifier query params required');
  }

  const ns = await prisma.namespace.findFirst({ where: { projectId, name: namespace } });
  if (!ns) return apiError('not_found', 'Namespace not found', 404);

  const key = await prisma.key.findUnique({
    where: { namespaceId_identifier: { namespaceId: ns.id, identifier } },
  });
  if (!key) return apiError('not_found', 'Key not found', 404);

  await prisma.key.delete({ where: { id: key.id } });
  return apiOk({ ok: true, deleted: { namespace, identifier } });
}