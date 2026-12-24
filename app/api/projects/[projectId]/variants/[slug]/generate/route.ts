import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { rateLimit } from '@/lib/rate-limit';
import { createVariantGenerateJob, findVariantCandidateKeysBySlug } from '@/lib/variant-ai';
import { decodeVariantSlug, legacyVariantErrorResponse, readJsonObject } from '@/lib/variants-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === 'string');
}

/** POST /api/projects/:projectId/variants/:slug/generate — dry-run preview or AI draft job. */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'translate');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!auth.access.canAll('translate')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (
    !(await rateLimit({ key: `jobs:${auth.organizationId}`, limit: 60, windowMs: 3_600_000 })).ok
  ) {
    return NextResponse.json(
      { error: 'Too many translate jobs', code: 'rate_limited' },
      { status: 429 },
    );
  }

  const rawBody = await readJsonObject(req);
  const body: Record<string, unknown> = rawBody ?? {};

  if (body.languages !== undefined && !isStringArray(body.languages)) {
    return NextResponse.json(
      { error: 'languages must be an array of language codes', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (body.keyIds !== undefined && !isStringArray(body.keyIds)) {
    return NextResponse.json(
      { error: 'keyIds must be an array of key IDs', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (body.skipExisting !== undefined && typeof body.skipExisting !== 'boolean') {
    return NextResponse.json(
      { error: 'skipExisting must be a boolean', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
    return NextResponse.json(
      { error: 'dryRun must be a boolean', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (
    body.segmentLimit !== undefined &&
    (typeof body.segmentLimit !== 'number' ||
      !Number.isInteger(body.segmentLimit) ||
      body.segmentLimit < 1)
  ) {
    return NextResponse.json(
      { error: 'segmentLimit must be a positive integer', code: 'validation_error' },
      { status: 400 },
    );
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
      return NextResponse.json({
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
      organizationId: auth.organizationId,
      projectId,
      slug: decodedSlug,
      languages,
      keyIds,
      skipExisting,
      trigger: 'dashboard',
      idempotencyKey,
      segmentLimit: body.segmentLimit as number | undefined,
    });

    return NextResponse.json({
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
      return NextResponse.json({ error: err.message, code: err.message }, { status: 403 });
    }
    return legacyVariantErrorResponse(err);
  }
}
