import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { getOrganizationByKey, type AuthOrg } from '@/lib/auth';
import { accessFor, accessForKey, forbidden, keyMayDo, type Access } from '@/lib/access';
import { normalizeRole, type Action } from '@/lib/permissions';

export * from '@/lib/access';

/** The member's access in an organization; null when they are not a member. */
export async function loadAccess(userId: string, organizationId: string): Promise<Access | null> {
  const m = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId, organizationId } },
    select: { role: true, languages: true },
  });
  if (!m) return null;
  // A stored role this version does not know gets the least a member can have.
  return accessFor({ role: normalizeRole(m.role) ?? 'viewer', languages: m.languages });
}

/**
 * For routes that only need the session: signed in, member of the active organization, and
 * allowed to do `action`. 401 without a session, 403 when the role does not allow it.
 */
export async function requireSessionAccess(action: Action) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  const access = await loadAccess(session.userId, session.organizationId);
  if (!access) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!access.can(action)) return { error: forbidden() };
  return { session, userId: session.userId, organizationId: session.organizationId, access };
}

export type Caller = {
  organizationId: string;
  access: Access;
  /** The API key, when the call came with one. */
  org: AuthOrg | null;
};

/**
 * Routes that work with a dashboard session or an API key (x-api-key): who is calling, and may they
 * do `action`? A key is limited by its scopes and by the member who created it; a session by the
 * member's role. 401 when neither identifies anyone, 403 when the action is not allowed.
 */
export async function resolveCaller(
  req: Request,
  action: Action,
): Promise<Caller | { error: NextResponse }> {
  const apiKey = req.headers.get('x-api-key');
  const org = apiKey ? await getOrganizationByKey(apiKey) : null;
  if (org) {
    if (!keyMayDo(org, action)) return { error: forbidden() };
    return { organizationId: org.id, access: accessForKey(org), org };
  }
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  const access = await loadAccess(session.userId, session.organizationId);
  if (!access) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!access.can(action)) return { error: forbidden() };
  return { organizationId: session.organizationId, access, org: null };
}
