import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  apiRoleGate,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { buildWorkingNamespace, getPublishedNamespace } from '@/lib/catalog';
import { checkWriteBudget } from '@/lib/write-limits';
import { ensureKey, writeTranslationValue } from '@/lib/revisions';
import { rateLimit } from '@/lib/rate-limit';
import {
  assertOpenRelease,
  attachKeysToReleaseAndNewerOpen,
  optionalReleaseName,
  SourceReleaseError,
} from '@/lib/source-releases';
import { releaseErrorResponse, releaseFromRequest } from '@/lib/source-releases-http';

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
        404,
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
    release?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const namespace = body.namespace?.trim() || 'common';
  const languageCode = (body.languageCode || project.referenceLng).toLowerCase();
  const preciseAuth = await authenticateRequest(
    req,
    languageCode === project.referenceLng ? 'source:write' : 'translation:write',
  );
  if ('error' in preciseAuth) return preciseAuth.error;
  if (!(await rateLimit({ key: `v1write:${auth.org.id}`, limit: 300, windowMs: 3_600_000 })).ok) {
    return apiError('rate_limited', 'Too many writes', 429);
  }
  // Source text is edited by whoever may edit keys; other languages by their translators (P2-02).
  const roleDenied =
    languageCode === project.referenceLng
      ? apiRoleGate(preciseAuth.org, 'keys.write')
      : apiRoleGate(preciseAuth.org, 'translate', languageCode);
  if (roleDenied) return roleDenied;
  const entries = body.entries;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
    return apiError('validation_error', 'entries must be an object of key → string');
  }

  const identifiers = Object.keys(entries).filter(Boolean);
  const values = identifiers.map((id) => String(entries[id] ?? ''));

  // SR-03: optional release targeting (body `release` or `?release=`). Validate before mutating.
  let release: string | undefined;
  try {
    release = optionalReleaseName(
      releaseFromRequest(req, body as unknown as Record<string, unknown>),
    );
    if (release) await assertOpenRelease(projectId, release);
  } catch (e) {
    if (e instanceof SourceReleaseError) return releaseErrorResponse(e);
    throw e;
  }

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

  if (newKeyCount > 0) {
    const keyDenied = apiRoleGate(preciseAuth.org, 'keys.write');
    if (keyDenied) return keyDenied;
  }

  const budget = await checkWriteBudget({
    orgId: auth.org.id,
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
  const keyIds: string[] = [];
  for (const identifier of identifiers) {
    const value = String(entries[identifier] ?? '');
    const { keyId } = await ensureKey(projectId, namespace, identifier);
    keyIds.push(keyId);
    await writeTranslationValue({
      projectId,
      keyId,
      languageCode,
      value,
      origin: 'sync',
      referenceLng: project.referenceLng,
      actor: { userId: null, email: null },
    });
    upserted += 1;
  }

  if (release) {
    try {
      const attached = await attachKeysToReleaseAndNewerOpen(projectId, release, keyIds);
      return apiOk({
        ok: true,
        namespace,
        languageCode,
        upserted,
        release,
        releaseTargets: attached.releases,
      });
    } catch (e) {
      if (e instanceof SourceReleaseError) return releaseErrorResponse(e);
      throw e;
    }
  }

  return apiOk({ ok: true, namespace, languageCode, upserted });
}
