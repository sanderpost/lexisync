import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  apiRoleGate,
  corsPreflight,
  requireProject,
} from '@/lib/api';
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

/**
 * Bulk register missing keys (saveMissing for AI / i18n runtimes).
 * Only creates empty or fallback values if the key does not exist yet for that language.
 */
export async function OPTIONS() {
  return corsPreflight();
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    namespace?: string;
    languageCode?: string;
    keys?: Record<string, string> | string[];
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
  // Reports keys that are missing: creates keys, and values in this language (P2-02).
  const roleDenied =
    apiRoleGate(preciseAuth.org, 'keys.write') ??
    (languageCode === project.referenceLng
      ? null
      : apiRoleGate(preciseAuth.org, 'translate', languageCode));
  if (roleDenied) return roleDenied;
  if (!(await rateLimit({ key: `v1write:${auth.org.id}`, limit: 300, windowMs: 3_600_000 })).ok) {
    return apiError('rate_limited', 'Too many writes', 429);
  }

  let map: Record<string, string> = {};
  if (Array.isArray(body.keys)) {
    for (const k of body.keys) map[String(k)] = String(k);
  } else if (body.keys && typeof body.keys === 'object') {
    map = body.keys;
  } else {
    return apiError('validation_error', 'keys must be an object or string array');
  }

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

  let created = 0;
  let skipped = 0;
  const keyIds: string[] = [];

  for (const [identifier, fallback] of Object.entries(map)) {
    if (!identifier) continue;
    const { keyId } = await ensureKey(projectId, namespace, identifier);
    keyIds.push(keyId);
    const existing = await prisma.translation.findUnique({
      where: { keyId_languageCode: { keyId, languageCode } },
    });
    if (existing) {
      skipped += 1;
      continue;
    }
    await writeTranslationValue({
      projectId,
      keyId,
      languageCode,
      value: String(fallback ?? identifier),
      origin: 'system',
      referenceLng: project.referenceLng,
      actor: { userId: null, email: null },
    });
    created += 1;
  }

  if (release) {
    try {
      const attached = await attachKeysToReleaseAndNewerOpen(projectId, release, keyIds);
      return apiOk({
        ok: true,
        namespace,
        languageCode,
        created,
        skipped,
        release,
        releaseTargets: attached.releases,
      });
    } catch (e) {
      if (e instanceof SourceReleaseError) return releaseErrorResponse(e);
      throw e;
    }
  }

  return apiOk({ ok: true, namespace, languageCode, created, skipped });
}
