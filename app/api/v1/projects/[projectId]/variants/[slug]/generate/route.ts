import {
  authenticateRequest,
  apiError,
  apiForbidden,
  apiOk,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { rateLimit } from '@/lib/rate-limit';
import { createVariantGenerateJob, findVariantCandidateKeysBySlug } from '@/lib/variant-ai';
import { decodeVariantSlug, readJsonObject, variantErrorResponse } from '@/lib/variants-http';

export const runtime = 'nodejs';

export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === 'string');
}

/**
 * POST /api/v1/projects/:projectId/variants/:slug/generate
 *
 * Body: { languages?, keyIds?, skipExisting?, dryRun?, idempotencyKey?, segmentLimit? }
 *
 * - `dryRun: true`: returns candidate key count and preview list without creating a job
 *   or calling the AI provider.
 * - Otherwise: creates and starts a `TranslateJob` (with `variantId`) that writes
 *   grammatically rewritten **draft** `VariantOverride` rows without touching Base.
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'translate');
  if ('error' in auth) return auth.error;
  if (!auth.org.access.canAll('translate')) {
    return apiForbidden('Your API key may not do this in every language.');
  }
  if (!(await rateLimit({ key: `jobs:${auth.org.id}`, limit: 60, windowMs: 3_600_000 })).ok) {
    return apiError('rate_limited', 'Too many translate jobs', 429);
  }

  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const rawBody = await readJsonObject(req);
  const body: Record<string, unknown> = rawBody ?? {};

  if (body.languages !== undefined && !isStringArray(body.languages)) {
    return apiError('validation_error', 'languages must be an array of language codes', 400);
  }
  if (body.keyIds !== undefined && !isStringArray(body.keyIds)) {
    return apiError('validation_error', 'keyIds must be an array of key IDs', 400);
  }
  if (body.skipExisting !== undefined && typeof body.skipExisting !== 'boolean') {
    return apiError('validation_error', 'skipExisting must be a boolean', 400);
  }
  if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
    return apiError('validation_error', 'dryRun must be a boolean', 400);
  }
  if (
    body.segmentLimit !== undefined &&
    (typeof body.segmentLimit !== 'number' ||
      !Number.isInteger(body.segmentLimit) ||
      body.segmentLimit < 1)
  ) {
    return apiError('validation_error', 'segmentLimit must be a positive integer', 400);
  }

  const decodedSlug = decodeVariantSlug(slug);
  const languages = body.languages as string[] | undefined;
  const keyIds = body.keyIds as string[] | undefined;
  const skipExisting = body.skipExisting as boolean | undefined;
  const dryRun = body.dryRun === true;

  try {
    if (dryRun) {
      const preview = await findVariantCandidateKeysBySlug(projectId, decodedSlug, {
        languages,
        keyIds,
        skipExisting,
      });
      return apiOk({
        dryRun: true,
        projectId,
        variantId: preview.variantId,
        variantSlug: preview.variantSlug,
        languages: preview.languages,
        totalKeys: preview.totalKeys,
        totalPairs: preview.totalPairs,
        candidates: preview.candidates,
      });
    }

    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.length > 0
        ? body.idempotencyKey
        : `variant-generate:${projectId}:${decodedSlug}:${Date.now()}`;

    const out = await createVariantGenerateJob({
      organizationId: auth.org.id,
      projectId,
      slug: decodedSlug,
      languages,
      keyIds,
      skipExisting,
      trigger: 'api',
      idempotencyKey,
      segmentLimit: body.segmentLimit as number | undefined,
    });

    return apiOk({
      jobId: out.jobId,
      status: out.status,
      itemCount: out.itemCount,
      targetLanguages: out.targetLanguages,
      variantId: out.variantId,
      variantSlug: out.variantSlug,
      reused: out.reused,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ai_disabled_by_platform_admin') {
      return apiError(err.message, err.message, 403);
    }
    return variantErrorResponse(err);
  }
}
