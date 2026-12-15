import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { clientIp } from '@/lib/rate-limit';
import type { Fail, MemberActor } from '@/lib/members';
import { normalizeRole } from '@/lib/permissions';

/** The signed-in member of the active organization, with their role. */
export async function requireMemberContext(req: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) {
    return { error: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) };
  }
  const m = await prisma.membership.findUnique({
    where: {
      userId_organizationId: { userId: session.userId, organizationId: session.organizationId },
    },
    select: { role: true, languages: true },
  });
  if (!m) return { error: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) };
  // A stored value this version does not know has no rights (viewer is the least a member can be).
  const role = normalizeRole(m.role) ?? 'viewer';
  const actor: MemberActor = {
    userId: session.userId,
    email: session.email || null,
    role,
    via: 'dashboard',
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
  };
  return {
    userId: session.userId,
    organizationId: session.organizationId,
    role,
    languages: m.languages,
    actor,
  };
}

export function failResponse(f: Fail) {
  return NextResponse.json(
    { error: f.error, ...(f.message ? { message: f.message } : {}) },
    { status: f.status },
  );
}
