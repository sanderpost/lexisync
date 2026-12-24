import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { archiveVariant, deleteVariant, getVariant, updateVariant } from '@/lib/variants';
import { decodeVariantSlug, legacyVariantErrorResponse, readJsonObject } from '@/lib/variants-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

/** GET /api/projects/:projectId/variants/:slug — get a single Content variant. */
export async function GET(_req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const variant = await getVariant(projectId, decodeVariantSlug(slug));
    return NextResponse.json({ projectId, variant });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}

/** PATCH /api/projects/:projectId/variants/:slug — update a Content variant. */
export async function PATCH(req: Request, ctx: Ctx) {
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
  if (body.name !== undefined && typeof body.name !== 'string') {
    return NextResponse.json(
      { error: 'name must be a string', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (body.parentId !== undefined && body.parentId !== null && typeof body.parentId !== 'string') {
    return NextResponse.json(
      { error: 'parentId must be a string or null', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (
    body.parentSlug !== undefined &&
    body.parentSlug !== null &&
    typeof body.parentSlug !== 'string'
  ) {
    return NextResponse.json(
      { error: 'parentSlug must be a string or null', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (
    body.terminologyInstruction !== undefined &&
    body.terminologyInstruction !== null &&
    typeof body.terminologyInstruction !== 'string'
  ) {
    return NextResponse.json(
      { error: 'terminologyInstruction must be a string or null', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (
    body.archivedAt !== undefined &&
    body.archivedAt !== null &&
    typeof body.archivedAt !== 'string'
  ) {
    return NextResponse.json(
      { error: 'archivedAt must be an ISO date string or null', code: 'validation_error' },
      { status: 400 },
    );
  }

  try {
    const variant = await updateVariant(projectId, decodeVariantSlug(slug), {
      name: body.name as string | undefined,
      parentId: body.parentId as string | null | undefined,
      parentSlug: body.parentSlug as string | null | undefined,
      terminologyInstruction: body.terminologyInstruction as string | null | undefined,
      archivedAt: body.archivedAt as string | null | undefined,
    });
    return NextResponse.json({ projectId, variant });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}

/** DELETE /api/projects/:projectId/variants/:slug — delete (or ?archive=true) a Content variant. */
export async function DELETE(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'project.manage');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const decoded = decodeVariantSlug(slug);
  const archive = new URL(req.url).searchParams.get('archive') === 'true';
  try {
    if (archive) {
      const variant = await archiveVariant(projectId, decoded);
      return NextResponse.json({ projectId, archived: true, variant });
    }
    const result = await deleteVariant(projectId, decoded);
    return NextResponse.json({ projectId, ...result });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}
