/**
 * Organisation membership roles (owner | admin | member) and the comment
 * permission checks that use them (ED-26).
 */
export const ORG_ROLES = ['owner', 'admin', 'member'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

/** Owners and admins may moderate (delete any comment). Members may not. */
export function isOrgAdmin(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

/** Authors may delete their own comment; org admins may delete any. */
export function canDeleteComment(opts: {
  actorUserId: string | null | undefined;
  actorRole: string | null | undefined;
  authorUserId: string | null | undefined;
}): boolean {
  if (opts.actorUserId && opts.authorUserId && opts.actorUserId === opts.authorUserId) {
    return true;
  }
  return isOrgAdmin(opts.actorRole);
}
