import { NextResponse } from 'next/server';
import { acceptInvitation } from '@/lib/members';
import { failResponse } from '@/lib/members-session';
import { getSession } from '@/lib/session';
import { clientIp, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { token } — accept with the signed-in account (its email must be the invited address). */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const rl = await rateLimit({
    key: `invite-accept:${clientIp(req)}`,
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  if (!body) return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  const result = await acceptInvitation({
    token: body.token,
    userId: session.userId,
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
  });
  if (!result.ok) return failResponse(result);
  session.organizationId = result.organizationId;
  await session.save();
  return NextResponse.json({ ok: true, organizationId: result.organizationId });
}
