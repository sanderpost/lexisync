import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { createVariant, listVariants } from '@/lib/variants';
import { legacyVariantErrorResponse, readJsonObject } from '@/lib/variants-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string }> };

/** GET /api/projects/:projectId/variants — list Content variants with counts for the dashboard UI. */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const includeArchived = new URL(req.url).searchParams.get('includeArchived') === 'true';
  const [variants, languageRows] = await Promise.all([
    listVariants(projectId, { includeArchived }),
    prisma.projectLanguage.findMany({
      where: { projectId },
      select: { code: true, name: true, isSource: true },
      orderBy: [{ isSource: 'desc' }, { code: 'asc' }],
    }),
  ]);

  const variantIds = variants.map((v) => v.id);
  let staleMap = new Map<string, number>();
  let draftMap = new Map<string, number>();

  if (variantIds.length > 0) {
    const [staleGroups, draftGroups] = await Promise.all([
      prisma.variantOverride.groupBy({
        by: ['variantId'],
        where: { variantId: { in: variantIds }, stale: true },
        _count: { _all: true },
      }),
      prisma.variantOverride.groupBy({
        by: ['variantId'],
        where: { variantId: { in: variantIds }, contentStatus: 'draft' },
        _count: { _all: true },
      }),
    ]);
    staleMap = new Map(staleGroups.map((g) => [g.variantId, g._count._all]));
    draftMap = new Map(draftGroups.map((g) => [g.variantId, g._count._all]));
  }

  return NextResponse.json({
    projectId,
    canManage: auth.access.can('project.manage'),
    canTranslate: auth.access.can('translate'),
    languages: languageRows.map((l) => ({
      code: l.code,
      name: l.name || l.code,
      isSource: l.isSource,
    })),
    variants: variants.map((v) => ({
      ...v,
      staleCount: staleMap.get(v.id) ?? 0,
      draftCount: draftMap.get(v.id) ?? 0,
    })),
  });
}

/** POST /api/projects/:projectId/variants — create a Content variant. */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'project.manage');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJsonObject(req);
  if (!body) {
    return NextResponse.json(
      { error: 'Body must be a JSON object', code: 'invalid_json' },
      { status: 400 },
    );
  }
  if (typeof body.slug !== 'string') {
    return NextResponse.json(
      { error: 'slug is required', code: 'validation_error' },
      { status: 400 },
    );
  }
  if (typeof body.name !== 'string') {
    return NextResponse.json(
      { error: 'name is required', code: 'validation_error' },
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

  try {
    const variant = await createVariant(projectId, {
      slug: body.slug,
      name: body.name,
      parentId: body.parentId as string | null | undefined,
      parentSlug: body.parentSlug as string | null | undefined,
      terminologyInstruction: body.terminologyInstruction as string | null | undefined,
    });
    return NextResponse.json({ projectId, variant }, { status: 201 });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}
