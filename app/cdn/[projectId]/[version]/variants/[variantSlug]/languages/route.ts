import { NextResponse } from 'next/server';
import { internalAppOrigin, isSafeCdnSegment } from '@/lib/cdn-paths';

export const runtime = 'edge';

function corsHeaders(extra: Record<string, string> = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    ...extra,
  };
}

/**
 * VAR-03: GET /cdn/:projectId/:version/variants/:variantSlug/languages
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; variantSlug: string }> },
) {
  const { projectId, version, variantSlug } = await ctx.params;
  if (![projectId, version, variantSlug].every(isSafeCdnSegment)) {
    return NextResponse.json(
      { error: 'Invalid path segment' },
      { status: 400, headers: corsHeaders() },
    );
  }

  const origin = internalAppOrigin();
  const res = await fetch(
    `${origin}/api/cdn/${encodeURIComponent(projectId)}/${encodeURIComponent(version)}/variants/${encodeURIComponent(variantSlug)}/languages`,
    { cache: 'no-store' },
  );
  const body = await res.arrayBuffer();
  const cacheControl =
    res.headers.get('cache-control') ||
    (version === 'latest'
      ? 'public, max-age=60, stale-while-revalidate=120'
      : 'public, max-age=0, must-revalidate');
  return new NextResponse(body, {
    status: res.status,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    }),
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}
