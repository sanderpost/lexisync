import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import {
  deleteVariantGlossaryTerm,
  listVariantGlossaryTerms,
  upsertVariantGlossaryTerm,
  type GlossaryTermKind,
} from '@/lib/variants';
import { decodeVariantSlug, legacyVariantErrorResponse, readJsonObject } from '@/lib/variants-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

/** GET /api/projects/:projectId/variants/:slug/glossary — list variant glossary terms. */
export async function GET(_req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const decoded = decodeVariantSlug(slug);
  try {
    const terms = await listVariantGlossaryTerms(projectId, decoded);
    return NextResponse.json({ projectId, slug: decoded, terms });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}

/** POST /api/projects/:projectId/variants/:slug/glossary — upsert a variant glossary term. */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'project.manage');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJsonObject(req);
  if (!body) {
    return NextResponse.json(
      { error: 'Body must be a JSON object', code: 'invalid_json' },
      { status: 400 },
    );
  }
  if (typeof body.sourceTerm !== 'string') {
    return NextResponse.json(
      { error: 'sourceTerm is required', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (typeof body.kind !== 'string') {
    return NextResponse.json(
      { error: 'kind is required', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (
    body.languageCode !== undefined &&
    body.languageCode !== null &&
    typeof body.languageCode !== 'string'
  ) {
    return NextResponse.json(
      { error: 'languageCode must be a string or null', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (
    body.targetTerm !== undefined &&
    body.targetTerm !== null &&
    typeof body.targetTerm !== 'string'
  ) {
    return NextResponse.json(
      { error: 'targetTerm must be a string or null', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (body.caseSensitive !== undefined && typeof body.caseSensitive !== 'boolean') {
    return NextResponse.json(
      { error: 'caseSensitive must be a boolean', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
    return NextResponse.json(
      { error: 'enabled must be a boolean', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (body.notes !== undefined && body.notes !== null && typeof body.notes !== 'string') {
    return NextResponse.json(
      { error: 'notes must be a string or null', code: 'validation_error' },
      { status: 400 },
    );
  }

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await upsertVariantGlossaryTerm(projectId, decoded, {
      sourceTerm: body.sourceTerm,
      languageCode: body.languageCode as string | null | undefined,
      targetTerm: body.targetTerm as string | null | undefined,
      kind: body.kind as GlossaryTermKind,
      caseSensitive: body.caseSensitive as boolean | undefined,
      notes: body.notes as string | null | undefined,
      enabled: body.enabled as boolean | undefined,
    });
    return NextResponse.json(
      { projectId, slug: decoded, ...result },
      { status: result.created ? 201 : 200 },
    );
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}

/** DELETE /api/projects/:projectId/variants/:slug/glossary — delete a variant glossary term. */
export async function DELETE(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'project.manage');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(req.url).searchParams;
  let termId = sp.get('termId')?.trim() || '';
  if (!termId) {
    const body = await readJsonObject(req);
    if (body && typeof body.termId === 'string') termId = body.termId.trim();
  }
  if (!termId) {
    return NextResponse.json(
      { error: 'termId is required', code: 'validation_error' },
      { status: 400 },
    );
  }

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await deleteVariantGlossaryTerm(projectId, decoded, termId);
    return NextResponse.json({ projectId, slug: decoded, ...result });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}
