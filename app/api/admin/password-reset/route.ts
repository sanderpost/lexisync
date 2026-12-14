import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { adminCreateResetLink, appBaseUrl } from '@/lib/password-reset';
import { clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { userId } — platform admin generates a copyable reset link, valid 60 min (P1-06). */
export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { userId?: unknown } | null;
  const userId = typeof body?.userId === 'string' ? body.userId : '';
  if (!userId) return NextResponse.json({ error: 'userId required' }, { status: 400 });
  const result = await adminCreateResetLink({
    userId,
    admin: { id: admin.id, email: admin.email },
    baseUrl: appBaseUrl(req),
    ip: clientIp(req),
  });
  if ('error' in result)
    return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    ok: true,
    url: result.url,
    expiresAt: result.expiresAt.toISOString(),
  });
}
