import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { getOrganizationByKey, type AuthOrg } from '@/lib/auth';
import { scopeAllows } from '@/lib/api-scopes';
import {
  can,
  isLanguageScoped,
  normalizeRole,
  principalFrom,
  scopesAllowedFor,
  type Action,
  type Principal,
} from '@/lib/permissions';

/** What one signed-in member may do (P2-02). Built from their role and assigned languages. */
export type Access = {
  principal: Principal;
  /** May they do `action` (in `language`, for the language-scoped roles)? */
  can(action: Action, language?: string): boolean;
  /** May they do `action` in every language? False for translators and reviewers. */
  canAll(action: Action): boolean;
};

export function accessFor(principal: Principal): Access {
  return {
    principal,
    can: (action, language) => can(principal, action, language),
    canAll: (action) => can(principal, action) && !isLanguageScoped(principal.role),
  };
}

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

export function forbidden(message = 'Forbidden') {
  return NextResponse.json({ error: message }, { status: 403 });
}

/** The response for a language the member may not work in. */
export const languageForbidden = (lng?: string) =>
  forbidden(lng ? 'Not allowed in language ' + lng : 'Forbidden');

/** The scopes of a new API credential that its creator's role does not allow. */
export function scopesBeyondRole(access: Access, scopes: readonly string[]): string[] {
  const allowed = scopesAllowedFor(access.principal);
  return scopes.filter((s) => !allowed.includes(s));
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

/**
 * An API credential acts as the member who created it (P2-02): that member's role and languages.
 * The organization's legacy key, and credentials without a creator, act as an owner; for them the
 * scopes are the only limit.
 */
export function accessForKey(org: AuthOrg): Access {
  if (!org.creator) return accessFor({ role: 'owner' });
  return accessFor(principalFrom(org.creator.role, org.creator.languages));
}

/** What an API key needs, as a scope, to do an action. Null: keys cannot do it. */
export function scopeFor(
  action: Action,
): 'read' | 'translation:write' | 'source:write' | 'publish' | null {
  switch (action) {
    case 'read':
      return 'read';
    case 'translate':
      return 'translation:write';
    case 'keys.write':
      return 'source:write';
    case 'publish':
      return 'publish';
    default:
      return null;
  }
}

export function keyMayDo(org: AuthOrg, action: Action): boolean {
  const scope = scopeFor(action);
  if (!scope) return false;
  return scopeAllows(scope, org.scopes, org.legacyKey) && accessForKey(org).can(action);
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
