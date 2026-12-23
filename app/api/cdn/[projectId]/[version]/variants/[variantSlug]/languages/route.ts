import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { isSafeCdnSegment } from '@/lib/cdn-paths';
import { buildPreviewLanguages, findActiveVariant } from '@/lib/source-release-preview';

export const runtime = 'nodejs';

function corsHeaders(extra: Record<string, string> = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    ...extra,
  };
}

/**
 * VAR-03: GET /api/cdn/:projectId/:version/variants/:variantSlug/languages
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; variantSlug: string }> },
) {
  try {
    const { projectId, version, variantSlug } = await ctx.params;
    if (![projectId, version, variantSlug].every(isSafeCdnSegment)) {
      return NextResponse.json(
        { error: 'Invalid path segment' },
        { status: 400, headers: corsHeaders() },
      );
    }

    const variant = await findActiveVariant(projectId, variantSlug);
    if (!variant) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: corsHeaders() });
    }

    if (version === 'latest') {
      const body = await buildPreviewLanguages(projectId, 'latest', variantSlug);
      if (!body) {
        return NextResponse.json({ error: 'Not found' }, { status: 404, headers: corsHeaders() });
      }
      return NextResponse.json(body, {
        headers: corsHeaders({
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
        }),
      });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        referenceLng: true,
        languages: { orderBy: [{ isSource: 'desc' }, { code: 'asc' }] },
      },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: corsHeaders() });
    }

    const rows = await prisma.publishedCatalog.findMany({
      where: { projectId, version, variantSlug },
      select: { languageCode: true },
      distinct: ['languageCode'],
    });
    if (!rows.length) {
      return NextResponse.json(
        { error: 'Catalog version not found' },
        { status: 404, headers: corsHeaders() },
      );
    }

    const nameByCode = new Map(project.languages.map((l) => [l.code, l.name || l.code]));
    const languages = rows
      .map((r) => ({
        code: r.languageCode,
        name: nameByCode.get(r.languageCode) || r.languageCode,
        isSource: r.languageCode === project.referenceLng,
      }))
      .sort((a, b) => a.code.localeCompare(b.code));

    return NextResponse.json(
      { projectId, version, variantSlug, referenceLng: project.referenceLng, languages },
      {
        headers: corsHeaders({
          'Cache-Control': 'public, max-age=0, must-revalidate',
        }),
      },
    );
  } catch {
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500, headers: corsHeaders() },
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}
