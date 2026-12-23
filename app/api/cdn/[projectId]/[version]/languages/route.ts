import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const runtime = 'nodejs';

/**
 * Public: languages available for a published (or latest) catalog.
 * GET /api/cdn/:projectId/:version/languages
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ projectId: string; version: string }> },
) {
  try {
    const { projectId, version } = await ctx.params;
    if (!projectId || !version) {
      return NextResponse.json({ error: 'Missing path segments' }, { status: 400 });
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
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    let languages: { code: string; name: string; isSource?: boolean }[] = [];

    if (version === 'latest') {
      if (project.languages.length) {
        languages = project.languages.map((l) => ({
          code: l.code,
          name: l.name || l.code,
          isSource: l.isSource,
        }));
      } else {
        languages = [
          {
            code: project.referenceLng || 'en',
            name: project.referenceLng || 'en',
            isSource: true,
          },
        ];
      }
    } else {
      const rows = await prisma.publishedCatalog.findMany({
        where: { projectId, version, variantSlug: '' },
        select: { languageCode: true },
        distinct: ['languageCode'],
      });
      if (!rows.length) {
        return NextResponse.json({ error: 'Catalog version not found' }, { status: 404 });
      }
      const nameByCode = new Map(project.languages.map((l) => [l.code, l.name || l.code]));
      languages = rows
        .map((r) => ({
          code: r.languageCode,
          name: nameByCode.get(r.languageCode) || r.languageCode,
          isSource: r.languageCode === project.referenceLng,
        }))
        .sort((a, b) => a.code.localeCompare(b.code));
    }

    return NextResponse.json(
      { projectId, version, referenceLng: project.referenceLng, languages },
      {
        headers: {
          'Cache-Control':
            version === 'latest'
              ? 'public, max-age=60, stale-while-revalidate=120'
              : 'public, max-age=300, stale-while-revalidate=600',
          'Access-Control-Allow-Origin': '*',
        },
      },
    );
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
