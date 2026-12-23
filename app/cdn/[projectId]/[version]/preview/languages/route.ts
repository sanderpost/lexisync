import { NextResponse } from 'next/server';
import { internalAppOrigin, isSafeCdnSegment } from '@/lib/cdn-paths';

export const runtime = 'edge';

function corsHeaders(extra: Record<string, string> = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    ...extra,
  };
}

/**
 * SR-05: GET /cdn/:projectId/:version/preview/languages
 * Project languages in the same shape as /cdn/:projectId/latest/languages.
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ projectId: string; version: string }> },
) {
  const { projectId, version } = await ctx.params;
  if (![projectId, version].every(isSafeCdnSegment)) {
    return NextResponse.json(
      { error: 'Invalid path segment' },
      { status: 400, headers: corsHeaders() },
    );
  }

  const origin = internalAppOrigin();
  const res = await fetch(
    `${origin}/api/cdn/${encodeURIComponent(projectId)}/${encodeURIComponent(version)}/preview/languages`,
    { cache: 'no-store' },
  );
  const body = await res.arrayBuffer();
  return new NextResponse(body, {
    status: res.status,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
    }),
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}
