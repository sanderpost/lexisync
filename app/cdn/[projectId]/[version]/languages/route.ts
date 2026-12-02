import { NextResponse } from 'next/server';
import { blobLanguagesPath, internalAppOrigin, isSafeCdnSegment } from '@/lib/cdn-paths';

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
    ...extra,
  };
}

/** GET /cdn/:projectId/:version/languages */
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
  const base = blobBase();

  if (version === 'latest') {
    // Fall back to legacy API for live languages
    const origin = internalAppOrigin();
    const res = await fetch(`${origin}/api/cdn/${encodeURIComponent(projectId)}/latest/languages`, {
      cache: 'no-store',
    });
    const body = await res.arrayBuffer();
    return new NextResponse(body, {
      status: res.status,
      headers: corsHeaders({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
      }),
    });
  }

  if (!base) {
    return NextResponse.json(
      { error: 'CDN not configured' },
      { status: 503, headers: corsHeaders() },
    );
  }

  const blobUrl = `${base}/${blobLanguagesPath(projectId, version)}`;
  const res = await fetch(blobUrl, { cache: 'no-store' });
  if (res.status === 404) {
    return NextResponse.json(
      { error: 'Version not found' },
      { status: 404, headers: corsHeaders() },
    );
  }
  if (!res.ok) {
    return NextResponse.json({ error: 'Upstream error' }, { status: 502, headers: corsHeaders() });
  }

  const body = await res.arrayBuffer();
  return new NextResponse(body, {
    status: 200,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      // Immediate after publish
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'X-CDN-Source': 'vercel-blob',
    }),
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}
