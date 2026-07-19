import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { buildWorkingNamespace, getPublishedNamespace } from '@/lib/catalog';
import { checkWriteBudget } from '@/lib/write-limits';
import type { PlanId } from '@/lib/plans';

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

  const { searchParams } = new URL(req.url);
  const namespace = searchParams.get('namespace') || 'common';
  const language = (searchParams.get('language') || project.referenceLng).toLowerCase();
  const version = searchParams.get('version') || 'latest';

  let entries: Record<string, string>;
  if (version === 'latest') {
    entries = await buildWorkingNamespace(projectId, namespace, language);
  } else {
    const pub = await getPublishedNamespace(projectId, version, language, namespace);
    if (pub === null) {
      return apiError(
        'not_found',
        `No published catalog for version=${version} language=${language} ns=${namespace}`,
        404
      );
    }
    entries = pub;
  }

  return apiOk({
    projectId,
    namespace,
    language,
    version,
    count: Object.keys(entries).length,
    entries,
  });
}

export async function PUT(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    namespace?: string;
    languageCode?: string;
    entries?: Record<string, string>;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const namespace = body.namespace?.trim() || 'common';
  const languageCode = (body.languageCode || project.referenceLng).toLowerCase();
  const entries = body.entries;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
    return apiError('validation_error', 'entries must be an object of key → string');
  }

  const identifiers = Object.keys(entries).filter(Boolean);
  const values = identifiers.map((id) => String(entries[id] ?? ''));

  const ns = await prisma.namespace.upsert({
    where: { projectId_name: { projectId, name: namespace } },
    create: { projectId, name: namespace },
    update: {},
  });

  const existing = await prisma.key.findMany({
    where: { namespaceId: ns.id, identifier: { in: identifiers } },
    select: { identifier: true },
  });
  const existingSet = new Set(existing.map((k) => k.identifier));
  const newKeyCount = identifiers.filter((id) => !existingSet.has(id)).length;

  const budget = await checkWriteBudget({
    orgId: auth.org.id,
    planId: auth.org.plan as PlanId,
    newKeyCount,
    values,
  });
  if (budget) return apiError(budget.code, budget.message, budget.status);

  await prisma.projectLanguage.upsert({
    where: { projectId_code: { projectId, code: languageCode } },
    create: {
      projectId,
      code: languageCode,
      name: languageCode,
      isSource: languageCode === project.referenceLng,
    },
    update: {},
  });

  let upserted = 0;
  for (const identifier of identifiers) {
    const value = String(entries[identifier] ?? '');
    const key = await prisma.key.upsert({
      where: { namespaceId_identifier: { namespaceId: ns.id, identifier } },
      create: { namespaceId: ns.id, identifier },
      update: {},
    });
    await prisma.translation.upsert({
      where: { keyId_languageCode: { keyId: key.id, languageCode } },
      create: { keyId: key.id, languageCode, value },
      update: { value },
    });
    upserted += 1;
  }

  return apiOk({ ok: true, namespace, languageCode, upserted });
}
