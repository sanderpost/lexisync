import { NextResponse } from 'next/server';
import { recordCdnHit } from '@/lib/cdn-stats';

export const runtime = 'nodejs';

/**
 * Fire-and-forget hit counter for the edge CDN proxy.
 * Auth: shared secret header (not public).
 */
export async function POST(req: Request) {
  const secret = process.env.CDN_HIT_SECRET || process.env.SESSION_SECRET || '';
  const got = req.headers.get('x-cdn-hit-secret') || '';
  if (!secret || got !== secret) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      projectId?: string;
      version?: string;
      variantSlug?: string;
    };
    if (!body.projectId || !body.version) {
      return NextResponse.json({ error: 'bad request' }, { status: 400 });
    }
    // Don't count hash: prefix versions as separate if needed — map to base tag when possible
    const version = body.version.startsWith('hash:') ? 'production' : body.version;
    const variantSlug = typeof body.variantSlug === 'string' ? body.variantSlug : '';
    await recordCdnHit(body.projectId, version, variantSlug);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'fail' }, { status: 500 });
  }
}
