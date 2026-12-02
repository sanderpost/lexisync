import { NextResponse } from 'next/server';
import { waitUntil } from '@/lib/wait-until';
import { blobTagPath, internalAppOrigin, isSafeCdnSegment } from '@/lib/cdn-paths';

export const runtime = 'edge';

function blobBase(): string {
  const blob = (process.env.BLOB_PUBLIC_BASE_URL || '').replace(/\/$/, '');
  if (blob) return blob;
  // Docker / self-host filesystem driver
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

async function proxyBlob(
  blobUrl: string,
  cacheControl: string,
  req: Request,
  meter?: { origin: string; projectId: string; version: string },
) {
  if (!blobUrl) {
    return NextResponse.json(
      { error: 'CDN storage not configured' },
      { status: 503, headers: corsHeaders() },
    );
  }

  const incomingEtag = req.headers.get('if-none-match');

  const res = await fetch(blobUrl, {
    // Always revalidate against Blob for floating tags; hash URLs are immutable content
    cache: cacheControl.includes('immutable') ? 'force-cache' : 'no-store',
    headers: incomingEtag ? { 'If-None-Match': incomingEtag } : undefined,
  });

  if (res.status === 404) {
    return NextResponse.json(
      { error: 'Catalog not found' },
      { status: 404, headers: corsHeaders() },
    );
  }
  if (!res.ok) {
    return NextResponse.json(
      { error: 'CDN upstream error', status: res.status },
      { status: 502, headers: corsHeaders() },
    );
  }

  if (meter) {
    const origin = meter.origin;
    waitUntil(meterHit(origin, meter.projectId, meter.version));
  }

  const etag = res.headers.get('etag');
  const body = await res.arrayBuffer();

  return new NextResponse(body, {
    status: 200,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...(etag ? { ETag: etag } : {}),
      'X-CDN-Source': process.env.CDN_STORAGE === 'fs' ? 'local-fs' : 'blob',
    }),
  });
}

/** GET /cdn/:projectId/:version/:lng/:ns  OR  .../:ns.json */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; lng: string; ns: string }> },
) {
  const base = blobBase();
  if (!base) {
    return NextResponse.json(
      { error: 'BLOB_PUBLIC_BASE_URL not configured' },
      { status: 503, headers: corsHeaders() },
    );
  }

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

  // latest = working copy — fall through to Node API (needs DB)
  if (version === 'latest') {
    const apiUrl = `${origin}/api/cdn/${encodeURIComponent(projectId)}/latest/${encodeURIComponent(lng)}/${encodeURIComponent(ns)}`;
    const res = await fetch(apiUrl, { cache: 'no-store' });
    const body = await res.arrayBuffer();
    waitUntil(meterHit(origin, projectId, 'latest'));
    return new NextResponse(body, {
      status: res.status,
      headers: corsHeaders({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
        'X-CDN-Source': 'working-copy',
      }),
    });
  }

  const path = blobTagPath(projectId, version, lng, ns);
  const blobUrl = `${base}/${path}`;

  // Floating tag: force revalidate so a new publish is visible immediately
  return proxyBlob(blobUrl, 'public, max-age=0, must-revalidate', req, {
    origin,
    projectId,
    version,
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
