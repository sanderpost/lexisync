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
 * VAR-03: GET /cdn/:projectId/:version/variants/:variantSlug/:lng/:ns(.json)
 */
export async function GET(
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
  let { projectId, version, variantSlug, lng, ns } = await ctx.params;
  ns = ns.replace(/\.json$/i, '');

  if (![projectId, version, variantSlug, lng, ns].every(isSafeCdnSegment)) {
    return NextResponse.json(
      { error: 'Invalid path segment' },
      { status: 400, headers: corsHeaders() },
    );
  }

  const origin = internalAppOrigin();
  const apiUrl = `${origin}/api/cdn/${encodeURIComponent(projectId)}/${encodeURIComponent(version)}/variants/${encodeURIComponent(variantSlug)}/${encodeURIComponent(lng)}/${encodeURIComponent(ns)}`;
  const incomingEtag = req.headers.get('if-none-match');
  const res = await fetch(apiUrl, {
    cache: 'no-store',
    headers: incomingEtag ? { 'If-None-Match': incomingEtag } : undefined,
  });

  const etag = res.headers.get('etag');
  const cacheControl =
    res.headers.get('cache-control') ||
    (version === 'latest'
      ? 'public, max-age=30, stale-while-revalidate=60'
      : 'public, max-age=0, must-revalidate');
  const cdnSource = res.headers.get('x-cdn-source') || 'variant-catalog';

  if (res.status === 304) {
    return new NextResponse(null, {
      status: 304,
      headers: corsHeaders({
        'Cache-Control': cacheControl,
        ...(etag ? { ETag: etag } : {}),
        'X-CDN-Source': cdnSource,
      }),
    });
  }

  const body = await res.arrayBuffer();
  return new NextResponse(body, {
    status: res.status,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...(etag ? { ETag: etag } : {}),
      'X-CDN-Source': cdnSource,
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
