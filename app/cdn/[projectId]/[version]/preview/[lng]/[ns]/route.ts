import { NextResponse } from 'next/server';
import { waitUntil } from '@/lib/wait-until';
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

async function meterHit(origin: string, projectId: string, version: string) {
  const secret = process.env.CDN_HIT_SECRET || process.env.SESSION_SECRET || '';
  try {
    await fetch(`${origin}/api/internal/cdn-hit`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-cdn-hit-secret': secret,
      },
      body: JSON.stringify({ projectId, version }),
    });
  } catch {
    /* ignore */
  }
}

/**
 * SR-05: GET /cdn/:projectId/:version/preview/:lng/:ns  OR  .../:ns.json
 * Working copy scoped to the Source Release key manifest (open or frozen releases).
 * Unknown project, unknown release or archived release → 404.
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; lng: string; ns: string }> },
) {
  let { projectId, version, lng, ns } = await ctx.params;
  ns = ns.replace(/\.json$/i, '');

  if (![projectId, version, lng, ns].every(isSafeCdnSegment)) {
    return NextResponse.json(
      { error: 'Invalid path segment' },
      { status: 400, headers: corsHeaders() },
    );
  }

  // Trusted origin from config — never the request Host (SSRF + hit-secret leak).
  const origin = internalAppOrigin();
  const apiUrl = `${origin}/api/cdn/${encodeURIComponent(projectId)}/${encodeURIComponent(version)}/preview/${encodeURIComponent(lng)}/${encodeURIComponent(ns)}`;
  const res = await fetch(apiUrl, { cache: 'no-store' });
  const body = await res.arrayBuffer();
  if (res.ok) {
    waitUntil(meterHit(origin, projectId, `preview:${version}`));
  }
  return new NextResponse(body, {
    status: res.status,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      // Same short cache as "latest": preview always reflects the working copy.
      'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
      'X-CDN-Source': 'working-copy-preview',
    }),
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

export async function HEAD(
  req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; lng: string; ns: string }> },
) {
  const res = await GET(req, ctx);
  return new NextResponse(null, { status: res.status, headers: res.headers });
}
