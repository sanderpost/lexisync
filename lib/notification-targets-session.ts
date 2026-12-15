import { NextResponse } from 'next/server';
import { can, principalFrom } from '@/lib/permissions';
import { requireMemberContext } from '@/lib/members-session';
import type { MemberActor } from '@/lib/members';

export type TargetAdminContext =
  | { error: NextResponse; organizationId?: undefined; actor?: undefined }
  | { error?: undefined; organizationId: string; role: string; actor: MemberActor };

/** The signed-in member of the active organization, only when they are an owner or admin (org.manage). */
export async function requireTargetAdmin(req: Request): Promise<TargetAdminContext> {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) return { error: ctx.error as NextResponse };
  if (!can(principalFrom(ctx.role), 'org.manage')) {
    return { error: NextResponse.json({ error: 'forbidden' }, { status: 403 }) };
  }
  return { organizationId: ctx.organizationId, role: ctx.role, actor: ctx.actor };
}
