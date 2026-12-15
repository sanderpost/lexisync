import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
  listProjectLanguages,
} from '@/lib/api';
import { MAX_REVIEW_QUEUE_THRESHOLD } from '@/lib/notification-types';

export const runtime = 'nodejs';

export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

const isRealLang = (c: unknown): c is string =>
  typeof c === 'string' && /^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})?$/i.test(c.trim());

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

  // Canonical: referenceLng. sourceLanguage is a deprecated read-alias (same value).
  const referenceLng = project.referenceLng;
  return apiOk({
    id: project.id,
    name: project.name,
    description: project.description,
    referenceLng,
    reviewQueueThreshold: project.reviewQueueThreshold,
    /** @deprecated alias of referenceLng — kept for older clients */
    sourceLanguage: referenceLng,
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
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    name?: string;
    description?: string | null;
    referenceLng?: string;
    /** @deprecated alias of referenceLng */
    sourceLanguage?: string;
    qualityConfig?: unknown;
    reviewQueueThreshold?: number | null;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const updates: {
    name?: string;
    description?: string | null;
    referenceLng?: string;
    sourceLanguage?: string;
    qualityConfig?: object;
    reviewQueueThreshold?: number | null;
  } = {};
  if (body.name?.trim()) updates.name = body.name.trim();
  if (body.description !== undefined) updates.description = body.description;
  if (
    body.qualityConfig !== undefined &&
    body.qualityConfig &&
    typeof body.qualityConfig === 'object'
  ) {
    updates.qualityConfig = body.qualityConfig as object;
  }

  // P2-07: when this many translations wait for review, reviewers get a notification. null = default.
  if (body.reviewQueueThreshold !== undefined) {
    const v = body.reviewQueueThreshold;
    if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= MAX_REVIEW_QUEUE_THRESHOLD)) {
      return apiError(
        'invalid_threshold',
        'reviewQueueThreshold must be a whole number from 1 to ' +
          MAX_REVIEW_QUEUE_THRESHOLD +
          ', or null for the default',
      );
    }
    updates.reviewQueueThreshold = v;
  }

  // Canonical field is referenceLng. Accept deprecated sourceLanguage as alias.
  const incomingRef =
    (isRealLang(body.referenceLng) && body.referenceLng) ||
    (isRealLang(body.sourceLanguage) && body.sourceLanguage) ||
    null;
  if (incomingRef) {
    const code = incomingRef.toLowerCase();
    updates.referenceLng = code;
    // Keep legacy column in lockstep so older readers never diverge.
    updates.sourceLanguage = code;
  }

  const updated = await prisma.project.update({
    where: { id: project.id },
    data: updates,
  });

  if (updates.referenceLng) {
    const code = updates.referenceLng;
    await prisma.projectLanguage.updateMany({
      where: { projectId: project.id, NOT: { code } },
      data: { isSource: false },
    });
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId: project.id, code } },
      create: { projectId: project.id, code, name: code, isSource: true },
      update: { isSource: true },
    });
  }

  return apiOk({
    id: updated.id,
    name: updated.name,
    description: updated.description,
    referenceLng: updated.referenceLng,
    sourceLanguage: updated.referenceLng,
    qualityConfig: updated.qualityConfig,
    reviewQueueThreshold: updated.reviewQueueThreshold,
    updatedAt: updated.updatedAt.toISOString(),
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  await prisma.project.delete({ where: { id: project.id } });
  return apiOk({ ok: true, deleted: projectId });
}
