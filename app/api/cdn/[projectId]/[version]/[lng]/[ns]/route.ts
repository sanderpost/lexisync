import { NextResponse } from 'next/server';
import { getPublishedNamespace, buildWorkingNamespace } from '@/lib/catalog';

export const runtime = 'nodejs';

/**
 * Locize-style CDN:
 *   GET /api/cdn/:projectId/:version/:lng/:ns
 *
 * - version "latest" → live working copy (not cache-heavy)
 * - any other version → published immutable snapshot (long cache)
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; lng: string; ns: string }> }
) {
  try {
    const { projectId, version, lng, ns } = await ctx.params;
    if (!projectId || !version || !lng || !ns) {
      return NextResponse.json({ error: 'Missing path segments' }, { status: 400 });
    }

    if (version === 'latest') {
      const data = await buildWorkingNamespace(projectId, ns, lng);
      return NextResponse.json(data, {
        headers: {
          'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    const data = await getPublishedNamespace(projectId, version, lng, ns);
    if (data === null) {
      return NextResponse.json({ error: 'Catalog version not found' }, { status: 404 });
    }

    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}