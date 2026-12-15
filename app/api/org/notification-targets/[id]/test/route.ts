import { NextResponse } from 'next/server';
import { testTarget } from '@/lib/notification-targets';
import { rateLimit } from '@/lib/rate-limit';
import { appBaseUrl } from '@/lib/password-reset';
import { requireTargetAdmin } from '@/lib/notification-targets-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TESTS_PER_MINUTE = 10;

/** POST: send a test message to the target. Answers {ok:true} or {ok:false, error: <short code>}. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireTargetAdmin(req);
  if (ctx.error) return ctx.error;
  const rl = await rateLimit({
    key: 'notification-target-test:' + ctx.organizationId,
    limit: TESTS_PER_MINUTE,
    windowMs: 60 * 1000,
  });
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const r = await testTarget({
    organizationId: ctx.organizationId,
    id: (await params).id,
    actor: ctx.actor,
    baseUrl: appBaseUrl(req),
  });
  if ('ok' in r && r.ok) return NextResponse.json({ ok: true });
  if (r.status === 404) return NextResponse.json({ error: r.error }, { status: 404 });
  return NextResponse.json({ ok: false, error: r.error });
}
