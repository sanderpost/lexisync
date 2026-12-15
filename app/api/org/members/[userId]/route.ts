import { NextResponse } from 'next/server';
import { canManageMembers, changeMemberRole, removeMember } from '@/lib/members';
import { failResponse, requireMemberContext } from '@/lib/members-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ userId: string }> };

/** PATCH { role } — change a member's role. */
export async function PATCH(req: Request, { params }: Ctx) {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) return ctx.error;
  if (!canManageMembers(ctx.role))
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as {
    role?: unknown;
    languages?: unknown;
  } | null;
  if (!body) return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  const { userId } = await params;
  const result = await changeMemberRole({
    organizationId: ctx.organizationId,
    userId,
    role: body.role,
    languages: body.languages,
    actor: ctx.actor,
  });
  if (!result.ok) return failResponse(result);
  return NextResponse.json({ ok: true, role: result.role, languages: result.languages });
}

/** DELETE — remove a member (revokes the API keys they created in this organization). */
export async function DELETE(req: Request, { params }: Ctx) {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) return ctx.error;
  if (!canManageMembers(ctx.role))
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { userId } = await params;
  const result = await removeMember({
    organizationId: ctx.organizationId,
    userId,
    actor: ctx.actor,
  });
  if (!result.ok) return failResponse(result);
  return NextResponse.json({ ok: true, revokedKeys: result.revokedKeys });
}
