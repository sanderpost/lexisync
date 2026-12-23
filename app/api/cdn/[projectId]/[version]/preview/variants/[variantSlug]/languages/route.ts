import { NextResponse } from 'next/server';
import { isSafeCdnSegment } from '@/lib/cdn-paths';
import {
  buildPreviewLanguages,
  findActiveVariant,
  findPreviewRelease,
} from '@/lib/source-release-preview';

export const runtime = 'nodejs';

function corsHeaders(extra: Record<string, string> = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    ...extra,
  };
}

/**
 * VAR-03: GET /api/cdn/:projectId/:version/preview/variants/:variantSlug/languages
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

    const [release, variant] = await Promise.all([
      findPreviewRelease(projectId, version),
      findActiveVariant(projectId, variantSlug),
    ]);
    const body =
      release && variant ? await buildPreviewLanguages(projectId, version, variantSlug) : null;
    if (!body) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: corsHeaders() });
    }

    return NextResponse.json(body, {
      headers: corsHeaders({
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
      }),
    });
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
