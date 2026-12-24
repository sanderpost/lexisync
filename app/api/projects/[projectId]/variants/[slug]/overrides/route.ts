import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import {
  deleteVariantOverride,
  listVariantOverrides,
  upsertVariantOverride,
  type OverrideContentStatus,
  type OverrideOrigin,
  type OverrideReviewStatus,
} from '@/lib/variants';
import { decodeVariantSlug, legacyVariantErrorResponse, readJsonObject } from '@/lib/variants-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

/** GET /api/projects/:projectId/variants/:slug/overrides — list sparse overrides. */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(req.url).searchParams;
  const languageCode = (sp.get('lng') || sp.get('languageCode') || '').trim() || undefined;
  const namespace = sp.get('namespace')?.trim() || undefined;
  const decoded = decodeVariantSlug(slug);
  try {
    const overrides = await listVariantOverrides(projectId, decoded, {
      languageCode,
      namespace,
    });
    return NextResponse.json({ projectId, slug: decoded, count: overrides.length, overrides });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}

/** PUT /api/projects/:projectId/variants/:slug/overrides — create or update an override. */
export async function PUT(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'translate');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJsonObject(req);
  if (!body) {
    return NextResponse.json(
      { error: 'Body must be a JSON object', code: 'invalid_json' },
      { status: 400 },
    );
  }
  const languageCode =
    typeof body.languageCode === 'string'
      ? body.languageCode.trim()
      : typeof body.lng === 'string'
        ? body.lng.trim()
        : '';
  if (!languageCode) {
    return NextResponse.json(
      { error: 'languageCode is required', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (typeof body.value !== 'string') {
    return NextResponse.json(
      { error: 'value is required', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (!auth.access.can('translate', languageCode)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const keyId = typeof body.keyId === 'string' ? body.keyId.trim() : undefined;
  const namespace = typeof body.namespace === 'string' ? body.namespace.trim() : undefined;
  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : undefined;
  if (!keyId && !(namespace && identifier)) {
    return NextResponse.json(
      { error: 'keyId (or namespace + identifier) is required', code: 'validation_error' },
      { status: 400 },
    );
  }

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await upsertVariantOverride(projectId, decoded, {
      keyId,
      namespace,
      identifier,
      languageCode,
      value: body.value,
      contentStatus:
        typeof body.contentStatus === 'string'
          ? (body.contentStatus as OverrideContentStatus)
          : undefined,
      reviewStatus:
        typeof body.reviewStatus === 'string'
          ? (body.reviewStatus as OverrideReviewStatus)
          : undefined,
      origin: typeof body.origin === 'string' ? (body.origin as OverrideOrigin) : 'human',
      actorUserId: auth.actor.userId,
      actorEmail: auth.actor.email,
    });
    return NextResponse.json({ projectId, slug: decoded, ...result });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}

/** DELETE /api/projects/:projectId/variants/:slug/overrides — delete an override (reset to inherited). */
export async function DELETE(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'translate');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(req.url).searchParams;
  let keyId = sp.get('keyId')?.trim() || undefined;
  let namespace = sp.get('namespace')?.trim() || undefined;
  let identifier = sp.get('identifier')?.trim() || undefined;
  let languageCode = (sp.get('languageCode') || sp.get('lng') || '').trim() || undefined;

  if (!languageCode || (!keyId && !(namespace && identifier))) {
    const body = await readJsonObject(req);
    if (body) {
      if (!keyId && typeof body.keyId === 'string') keyId = body.keyId.trim();
      if (!namespace && typeof body.namespace === 'string') namespace = body.namespace.trim();
      if (!identifier && typeof body.identifier === 'string') identifier = body.identifier.trim();
      if (!languageCode && typeof body.languageCode === 'string') {
        languageCode = body.languageCode.trim();
      }
      if (!languageCode && typeof body.lng === 'string') languageCode = body.lng.trim();
    }
  }

  if (!languageCode) {
    return NextResponse.json(
      { error: 'languageCode is required', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (!keyId && !(namespace && identifier)) {
    return NextResponse.json(
      { error: 'keyId (or namespace + identifier) is required', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (!auth.access.can('translate', languageCode)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await deleteVariantOverride(projectId, decoded, {
      keyId,
      namespace,
      identifier,
      languageCode,
    });
    return NextResponse.json({ projectId, slug: decoded, ...result });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}
