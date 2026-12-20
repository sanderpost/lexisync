import { NextResponse } from 'next/server';
import { canManageMembers, listMembers } from '@/lib/members';
import { requireMemberContext } from '@/lib/members-session';
import { getLimits, isUnlimited } from '@/lib/limits';
import { isSmtpConfiguredAsync } from '@/lib/smtp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET — members of the active organization; pending invitations only for owners and admins. */
export async function GET(req: Request) {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) return ctx.error;
  const canManage = canManageMembers(ctx.role);
  const { members, invitations } = await listMembers(ctx.organizationId);
  const { maxMembers } = getLimits();
  return NextResponse.json({
    me: { userId: ctx.userId, role: ctx.role, languages: ctx.languages },
    canManage,
    smtp: await isSmtpConfiguredAsync(),
    limit: isUnlimited(maxMembers) ? null : maxMembers,
    members,
    invitations: canManage ? invitations : [],
  });
}
