import { NextResponse } from 'next/server';
import { internalAppOrigin, isSafeCdnSegment } from '@/lib/cdn-paths';

export const runtime = 'edge';

function corsHeaders(extra: Record<string, string> = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS, HEAD',
    'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
    ...extra,
  };
}

/**
 * VAR-03: GET /cdn/:projectId/:version/preview/variants/:variantSlug/:lng/:ns(.json)
 */
export async function GET(
  _req: Request,
  ctx: {
    params: Promise<{
      projectId: string;
      version: string;
      variantSlug: string;
      lng: string;
      ns: string;
    }>;
  },
) {
  let { projectId, version, variantSlug, lng, ns } = await ctx.params;
  ns = ns.replace(/\.json$/i, '');

  if (![projectId, version, variantSlug, lng, ns].every(isSafeCdnSegment)) {
    return NextResponse.json(
      { error: 'Invalid path segment' },
      { status: 400, headers: corsHeaders() },
    );
  }

  const origin = internalAppOrigin();
  const apiUrl = `${origin}/api/cdn/${encodeURIComponent(projectId)}/${encodeURIComponent(version)}/preview/variants/${encodeURIComponent(variantSlug)}/${encodeURIComponent(lng)}/${encodeURIComponent(ns)}`;
  const res = await fetch(apiUrl, { cache: 'no-store' });
  const body = await res.arrayBuffer();
  return new NextResponse(body, {
    status: res.status,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
      'X-CDN-Source': 'working-copy-preview-variant',
    }),
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

export async function HEAD(
  req: Request,
  ctx: {
    params: Promise<{
      projectId: string;
      version: string;
      variantSlug: string;
      lng: string;
      ns: string;
    }>;
  },
) {
  const res = await GET(req, ctx);
  return new NextResponse(null, { status: res.status, headers: res.headers });
}
