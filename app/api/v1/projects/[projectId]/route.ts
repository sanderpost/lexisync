import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
  listProjectLanguages,
} from '@/lib/api';

export const runtime = 'nodejs';

export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const languages = await listProjectLanguages(project.id);
  const namespaces = await prisma.namespace.findMany({
    where: { projectId: project.id },
    select: { name: true, _count: { select: { keys: true } } },
    orderBy: { name: 'asc' },
  });
  const versions = await prisma.publishedCatalog.findMany({
    where: { projectId: project.id },
    select: { version: true, publishedAt: true },
    distinct: ['version'],
    orderBy: { publishedAt: 'desc' },
  });

  return apiOk({
    id: project.id,
    name: project.name,
    description: project.description,
    referenceLng: project.referenceLng,
    languages,
    namespaces: namespaces.map((n) => ({ name: n.name, keyCount: n._count.keys })),
    versions: versions.map((v) => ({
      version: v.version,
      publishedAt: v.publishedAt.toISOString(),
    })),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    links: {
      languages: `/api/v1/projects/${project.id}/languages`,
      namespaces: `/api/v1/projects/${project.id}/namespaces`,
      translations: `/api/v1/projects/${project.id}/translations`,
      download: `/api/v1/projects/${project.id}/download`,
      versions: `/api/v1/projects/${project.id}/versions`,
      cdn: `/api/cdn/${project.id}/{version}/{lng}/{ns}`,
    },
  });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: { name?: string; description?: string | null; referenceLng?: string };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const updated = await prisma.project.update({
    where: { id: project.id },
    data: {
      name: body.name?.trim() || undefined,
      description: body.description === undefined ? undefined : body.description,
      referenceLng: body.referenceLng?.toLowerCase() || undefined,
    },
  });

  if (body.referenceLng) {
    const code = body.referenceLng.toLowerCase();
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId: project.id, code } },
      create: { projectId: project.id, code, isSource: true },
      update: { isSource: true },
    });
  }

  return apiOk({
    id: updated.id,
    name: updated.name,
    description: updated.description,
    referenceLng: updated.referenceLng,
    updatedAt: updated.updatedAt.toISOString(),
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  await prisma.project.delete({ where: { id: project.id } });
  return apiOk({ ok: true, deleted: projectId });
}
