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
    findUnique.mockResolvedValue({ sessionsValidAfter: new Date(500) });
    expect((await getSession()).isLoggedIn).toBe(true);
    findUnique.mockResolvedValue({ sessionsValidAfter: null });
    cookieSession.issuedAt = undefined;
    expect(await requireUserSession()).not.toBeNull();
  });

  it('logs out sessions issued before the reset, old cookies without issuedAt, and deleted users', async () => {
    findUnique.mockResolvedValue({ sessionsValidAfter: new Date(2000) });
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
