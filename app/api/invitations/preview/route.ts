import { NextResponse } from 'next/server';
import { previewInvitation } from '@/lib/members';
import { failResponse } from '@/lib/members-session';
import { clientIp, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { token } — what the invite page shows (organization, invited email, role). */
export async function POST(req: Request) {
  const rl = await rateLimit({
    key: `invite-preview:${clientIp(req)}`,
    limit: 60,
    windowMs: 10 * 60 * 1000,
  });
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  if (!body) return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  const result = await previewInvitation(body.token);
  if (!result.ok) return failResponse(result);
  const { ok: _ok, ...data } = result;
  return NextResponse.json(data);
}
