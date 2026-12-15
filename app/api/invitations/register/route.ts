import { NextResponse } from 'next/server';
import { registerWithInvitation } from '@/lib/members';
import { failResponse } from '@/lib/members-session';
import { startLoginSession } from '@/lib/session';
import { clientIp, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { token, name?, password } — create a local account for the invited address and sign in. */
export async function POST(req: Request) {
  const ip = clientIp(req);
  const rl = await rateLimit({ key: `invite-register:${ip}`, limit: 20, windowMs: 60 * 60 * 1000 });
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const body = (await req.json().catch(() => null)) as {
    token?: unknown;
    name?: unknown;
    password?: unknown;
  } | null;
  if (!body) return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  const result = await registerWithInvitation({
    token: body.token,
    name: body.name,
    password: body.password,
    ip,
    userAgent: req.headers.get('user-agent'),
  });
  if (!result.ok) return failResponse(result);
  await startLoginSession({
    userId: result.user.id,
    email: result.user.email,
    name: result.user.name ?? undefined,
    organizationId: result.organizationId,
  });
  return NextResponse.json({ ok: true, organizationId: result.organizationId });
}
