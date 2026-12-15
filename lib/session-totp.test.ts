import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.hoisted(() => vi.fn());
let cookieSession: Record<string, unknown>;
let save: ReturnType<typeof vi.fn>;
vi.mock('next/headers', () => ({ cookies: async () => ({}) }));
vi.mock('iron-session', () => ({ getIronSession: async () => cookieSession }));
vi.mock('@/lib/prisma', () => ({ default: { user: { findUnique } } }));

function session(fields: Record<string, unknown>) {
  save = vi.fn(async () => undefined);
  const s: Record<string, unknown> = { ...fields };
  Object.defineProperty(s, 'save', { value: save });
  return s;
}

const { startTotpChallenge, readTotpChallenge } = await import('./session');

beforeEach(() => {
  vi.clearAllMocks();
  findUnique.mockResolvedValue({
    sessionsValidAfter: null,
    memberships: [{ organizationId: 'o1' }],
  });
  cookieSession = session({
    isLoggedIn: true,
    userId: 'old',
    organizationId: 'o1',
    issuedAt: Date.now(),
    oauthState: 'state',
    oauthReturnTo: '/keep',
  });
});

describe('TOTP challenge session (P2-08)', () => {
  it('stays logged out and keeps only a safe return path', async () => {
    await startTotpChallenge({
      userId: 'u1',
      email: 'a@b.nl',
      name: 'A',
      organizationId: 'o1',
      returnTo: '//evil.example/phish',
      provider: 'google',
    });
    expect(cookieSession.isLoggedIn).toBe(false);
    expect(cookieSession.userId).toBeUndefined();
    expect(cookieSession.oauthState).toBeUndefined();
    expect(cookieSession.totpUserId).toBe('u1');
    expect(cookieSession.totpReturnTo).toBe('/dashboard');
    expect(cookieSession.totpProvider).toBe('google');
    expect(save).toHaveBeenCalledOnce();

    const pending = await readTotpChallenge();
    expect(pending).toMatchObject({
      userId: 'u1',
      email: 'a@b.nl',
      returnTo: '/dashboard',
      provider: 'google',
    });
  });

  it('rejects a missing, expired or already-logged-in challenge', async () => {
    cookieSession = session({ isLoggedIn: false });
    expect(await readTotpChallenge()).toBeNull();

    cookieSession.totpUserId = 'u1';
    cookieSession.totpExp = Date.now() - 1;
    cookieSession.totpReturnTo = '/projects/1';
    expect(await readTotpChallenge()).toBeNull();

    cookieSession.totpExp = Date.now() + 60_000;
    cookieSession.totpProvider = undefined;
    expect((await readTotpChallenge())?.provider).toBe('local');
    expect((await readTotpChallenge())?.returnTo).toBe('/projects/1');

    cookieSession.isLoggedIn = true;
    cookieSession.userId = 'u1';
    expect(await readTotpChallenge()).toBeNull();
  });
});
