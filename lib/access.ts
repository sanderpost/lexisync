import { NextResponse } from 'next/server';
import { scopeAllows } from '@/lib/api-scopes';
import type { AuthOrg } from '@/lib/auth';
import {
  can,
  isLanguageScoped,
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
    case 'review':
      return 'translation:write';
    case 'keys.write':
    case 'project.manage':
    case 'tasks.manage':
      return 'source:write';
    case 'publish':
      return 'publish';
    default:
      return null;
  }
}

/** May an API key (its scopes) acting as `access` do this, in this language? */
export function mayDo(
  key: { scopes: readonly string[]; legacyKey: boolean; access: Access },
  action: Action,
  language?: string,
): boolean {
  const scope = scopeFor(action);
  if (!scope) return false;
  return (
    scopeAllows(scope, key.scopes as AuthOrg['scopes'], key.legacyKey) &&
    key.access.can(action, language)
  );
}

export function keyMayDo(org: AuthOrg, action: Action, language?: string): boolean {
  return mayDo(
    { scopes: org.scopes, legacyKey: org.legacyKey, access: accessForKey(org) },
    action,
    language,
  );
}
