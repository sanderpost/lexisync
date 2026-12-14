import { NextResponse } from 'next/server';
import { resetPassword } from '@/lib/password-reset';
import { clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { token, password } — set a new password with a reset link (P1-06). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    token?: unknown;
    password?: unknown;
  } | null;
  if (!body) return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  const result = await resetPassword({
    token: body.token,
    password: body.password,
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
