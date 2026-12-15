import { beforeEach, describe, expect, it, vi } from 'vitest';

let cookieSession: any;
const findUnique = vi.fn();
vi.mock('next/headers', () => ({ cookies: async () => ({}) }));
vi.mock('iron-session', () => ({ getIronSession: async () => cookieSession }));
vi.mock('@/lib/prisma', () => ({
  default: { user: { findUnique: (...a: unknown[]) => findUnique(...a) } },
}));

const { getSession, requireUserSession, stampSessionIssued } = await import('./session');

beforeEach(() => {
  vi.clearAllMocks();
  cookieSession = { isLoggedIn: true, userId: 'u1', organizationId: 'o1', issuedAt: 1000 };
});

describe('session invalidation after password reset (P1-06)', () => {
  it('keeps sessions issued after the reset, and sessions of users without a reset', async () => {
    findUnique.mockResolvedValue({
      sessionsValidAfter: new Date(500),
      memberships: [{ organizationId: 'o1' }],
    });
    expect((await getSession()).isLoggedIn).toBe(true);
    findUnique.mockResolvedValue({
      sessionsValidAfter: null,
      memberships: [{ organizationId: 'o1' }],
    });
    cookieSession.issuedAt = undefined;
    expect(await requireUserSession()).not.toBeNull();
  });

  it('logs out sessions issued before the reset, old cookies without issuedAt, and deleted users', async () => {
    findUnique.mockResolvedValue({ sessionsValidAfter: new Date(2000), memberships: [] });
    const s = await getSession();
    expect(s.isLoggedIn).toBe(false);
    expect(s.userId).toBeUndefined();
    expect(s.organizationId).toBeUndefined();
    cookieSession = { isLoggedIn: true, userId: 'u1' };
    expect(await requireUserSession()).toBeNull();
    cookieSession = { isLoggedIn: true, userId: 'gone', issuedAt: 5000 };
    findUnique.mockResolvedValue(null);
    expect(await requireUserSession()).toBeNull();
  });

  it('does not query the database for anonymous sessions; stamps issue time', async () => {
    cookieSession = { isLoggedIn: false };
    await getSession();
    expect(findUnique).not.toHaveBeenCalled();
    const s: { issuedAt?: number } = {};
    stampSessionIssued(s, 42);
    expect(s.issuedAt).toBe(42);
    stampSessionIssued(s);
    expect(s.issuedAt).toBeGreaterThan(42);
  });
});

describe('session after removal from an organization (P2-01)', () => {
  it('moves to another organization of the user, or logs out when there is none', async () => {
    findUnique.mockResolvedValue({
      sessionsValidAfter: null,
      memberships: [{ organizationId: 'o2' }, { organizationId: 'o3' }],
    });
    const s = await getSession();
    expect(s.isLoggedIn).toBe(true);
    expect(s.organizationId).toBe('o2');

    cookieSession = { isLoggedIn: true, userId: 'u1', organizationId: 'o1', issuedAt: 1000 };
    findUnique.mockResolvedValue({ sessionsValidAfter: null, memberships: [] });
    const out = await getSession();
    expect(out.isLoggedIn).toBe(false);
    expect(out.userId).toBeUndefined();
    expect(out.organizationId).toBeUndefined();
  });

  it('leaves a session without an active organization alone', async () => {
    cookieSession = { isLoggedIn: true, userId: 'u1', issuedAt: 1000 };
    findUnique.mockResolvedValue({ sessionsValidAfter: null, memberships: [] });
    expect((await getSession()).isLoggedIn).toBe(true);
  });
});
