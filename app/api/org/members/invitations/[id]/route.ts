import { NextResponse } from 'next/server';
import { revokeInvitation } from '@/lib/members';
import { failResponse, requireMemberContext } from '@/lib/members-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** DELETE — revoke a pending invitation. */
export async function DELETE(req: Request, { params }: Ctx) {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) return ctx.error;
  const { id } = await params;
  const result = await revokeInvitation({
    organizationId: ctx.organizationId,
    invitationId: id,
    actor: ctx.actor,
  });
  if (!result.ok) return failResponse(result);
  return NextResponse.json({ ok: true });
}
