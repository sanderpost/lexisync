import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { can, principalFrom } from '@/lib/permissions';
import { requireMemberContext } from '@/lib/members-session';
import { setRequireTwoFactor } from '@/lib/org-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/org/security — whether this organization requires two-factor authentication. */
export async function GET(req: Request): Promise<Response> {
  const ctx = await requireMemberContext(req);
  // requireMemberContext reads the session, not the request body.
  if ('error' in ctx) {
    return ctx.error ?? NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const org = await prisma.organization.findUnique({
    where: { id: ctx.organizationId },
    select: { requireTwoFactor: true },
  });
  if (!org) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({
    requireTwoFactor: org.requireTwoFactor,
    canManage: can(principalFrom(ctx.role), 'org.manage'),
  });
}

/** PATCH /api/org/security { requireTwoFactor } — owners and admins. Audited in the same transaction. */
export async function PATCH(req: Request): Promise<Response> {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) {
    return ctx.error ?? NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { requireTwoFactor?: unknown } | null;
  if (!body || typeof body.requireTwoFactor !== 'boolean') {
    return NextResponse.json({ error: 'invalid' }, { status: 400 });
  }
  const result = await setRequireTwoFactor({
    organizationId: ctx.organizationId,
    requireTwoFactor: body.requireTwoFactor,
    actor: ctx.actor,
  });
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 403 });
  return NextResponse.json({ ok: true, requireTwoFactor: body.requireTwoFactor });
}
