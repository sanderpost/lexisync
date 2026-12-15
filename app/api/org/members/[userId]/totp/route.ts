import { NextResponse } from 'next/server';
import { requireMemberContext } from '@/lib/members-session';
import { resetMemberTotp } from '@/lib/totp-reset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ userId: string }> };

const STATUS: Record<string, number> = {
  forbidden: 403,
  self: 400,
  not_found: 404,
  not_enabled: 409,
};

/** POST /api/org/members/:userId/totp — owner or admin resets another member's 2FA. */
export async function POST(req: Request, { params }: Ctx): Promise<Response> {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) {
    return ctx.error ?? NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const { userId } = await params;
  const result = await resetMemberTotp({
    organizationId: ctx.organizationId,
    userId,
    actor: ctx.actor,
  });
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: STATUS[result.error] ?? 400 });
  }
  return NextResponse.json({ ok: true });
}
