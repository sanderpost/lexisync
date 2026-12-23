import { NextResponse } from 'next/server';
import { buildPreviewLanguages, findPreviewRelease } from '@/lib/source-release-preview';

export const runtime = 'nodejs';

/**
 * SR-05: languages for a Source Release preview (project's configured languages,
 * same shape as /api/cdn/:projectId/latest/languages).
 * GET /api/cdn/:projectId/:version/preview/languages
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

    const release = await findPreviewRelease(projectId, version);
    const body = release ? await buildPreviewLanguages(projectId, version) : null;
    if (!body) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    return NextResponse.json(body, {
      headers: {
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
