import { NextResponse } from 'next/server';
import { readCdnFile, cdnStorageDriver } from '@/lib/cdn-storage';
import { isPrivatePath } from '@/lib/editor-v2/screenshots';

export const runtime = 'nodejs';

/**
 * Serves published CDN JSON from local disk when CDN_STORAGE=fs.
 * Used as upstream by /cdn/* proxy (same process in Docker).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (cdnStorageDriver() !== 'fs') {
    return NextResponse.json({ error: 'Filesystem CDN driver not active' }, { status: 404 });
  }
  const { path: parts } = await ctx.params;
  const pathname = parts.map(decodeURIComponent).join('/');
  if (pathname.includes('..')) {
    return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
  }
  // ED-18: private files (screenshots) share the volume but are never public.
  if (isPrivatePath(pathname)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const buf = await readCdnFile(pathname);
  if (!buf) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const immutable = pathname.includes('/immutable/');
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': immutable
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=0, must-revalidate',
      'Access-Control-Allow-Origin': '*',
      'X-CDN-Source': 'local-fs',
    },
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS, HEAD',
    },
  });
}
