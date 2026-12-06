import { describe, expect, it } from 'vitest';
import { canDeleteComment, isOrgAdmin } from './roles';

describe('org roles (ED-26)', () => {
  it('treats owner and admin as org admins, nobody else', () => {
    expect(isOrgAdmin('owner')).toBe(true);
    expect(isOrgAdmin('admin')).toBe(true);
    expect(isOrgAdmin('member')).toBe(false);
    expect(isOrgAdmin('')).toBe(false);
    expect(isOrgAdmin(null)).toBe(false);
    expect(isOrgAdmin(undefined)).toBe(false);
    expect(isOrgAdmin('Owner')).toBe(false);
  });

  it('authors can delete their own comment; admins can delete any', () => {
    const own = { actorUserId: 'u1', actorRole: 'member', authorUserId: 'u1' };
    expect(canDeleteComment(own)).toBe(true);
    expect(canDeleteComment({ ...own, actorRole: 'admin' })).toBe(true);
    expect(canDeleteComment({ actorUserId: 'u2', actorRole: 'member', authorUserId: 'u1' })).toBe(
      false,
    );
    expect(canDeleteComment({ actorUserId: 'u2', actorRole: 'admin', authorUserId: 'u1' })).toBe(
      true,
    );
    expect(canDeleteComment({ actorUserId: 'u2', actorRole: 'owner', authorUserId: 'u1' })).toBe(
      true,
    );
    expect(canDeleteComment({ actorUserId: null, actorRole: 'admin', authorUserId: 'u1' })).toBe(
      true,
    );
    expect(canDeleteComment({ actorUserId: 'u1', actorRole: 'member', authorUserId: null })).toBe(
      false,
    );
    expect(canDeleteComment({ actorUserId: null, actorRole: 'member', authorUserId: null })).toBe(
      false,
    );
  });
});
