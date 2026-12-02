import { NextResponse } from 'next/server';
import { waitUntil } from '@/lib/wait-until';
import { blobHashPath, internalAppOrigin, isSafeCdnSegment } from '@/lib/cdn-paths';

export const runtime = 'edge';

function blobBase(): string {
  const blob = (process.env.BLOB_PUBLIC_BASE_URL || '').replace(/\/$/, '');
  if (blob) return blob;
  const app = (process.env.INTERNAL_APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').replace(
    /\/$/,
    '',
  );
  if (app) return `${app}/api/cdn-files`;
  return '';
}

function corsHeaders(extra: Record<string, string> = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS, HEAD',
    ...extra,
  };
}

/**
 * Immutable content-addressed slice:
 * GET /cdn/:projectId/immutable/:hash/:lng/:ns
 * Long-cache safe — hash changes when content changes.
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ projectId: string; hash: string; lng: string; ns: string }> },
) {
  const base = blobBase();
  if (!base) {
    return NextResponse.json({ error: 'BLOB_PUBLIC_BASE_URL not configured' }, { status: 503 });
  }

  let { projectId, hash, lng, ns } = await ctx.params;
  ns = ns.replace(/\.json$/i, '');
  if (![projectId, hash, lng, ns].every(isSafeCdnSegment)) {
    return NextResponse.json(
      { error: 'Invalid path segment' },
      { status: 400, headers: corsHeaders() },
    );
  }
  // version segment unused in path helper — hash path layout
  const path = blobHashPath(projectId, 'any', lng, ns, hash);
  const blobUrl = `${base}/${path}`;

  const res = await fetch(blobUrl, { cache: 'force-cache' });
  if (res.status === 404) {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: corsHeaders() });
  }
  if (!res.ok) {
    return NextResponse.json({ error: 'Upstream error' }, { status: 502, headers: corsHeaders() });
  }

  // Trusted origin from config — never the request Host (SSRF + hit-secret leak).
  const origin = internalAppOrigin();
  const secret = process.env.CDN_HIT_SECRET || process.env.SESSION_SECRET || '';
  waitUntil(
    fetch(`${origin}/api/internal/cdn-hit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cdn-hit-secret': secret },
      body: JSON.stringify({ projectId, version: `hash:${hash}` }),
    }).catch(() => undefined),
  );

  const body = await res.arrayBuffer();
  const etag = res.headers.get('etag');
  return new NextResponse(body, {
    status: 200,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      ...(etag ? { ETag: etag } : {}),
      'X-CDN-Source': 'vercel-blob-hash',
    }),
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}
