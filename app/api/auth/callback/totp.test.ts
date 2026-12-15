import { beforeEach, describe, expect, it, vi } from 'vitest';

const oauth = vi.hoisted(() => ({
  fetchProviderProfile: vi.fn(),
  upsertUserFromOAuth: vi.fn(),
}));
const sessionFns = vi.hoisted(() => ({
  getSession: vi.fn(),
  startLoginSession: vi.fn(),
  startTotpChallenge: vi.fn(),
}));
const audit = vi.hoisted(() => ({ recordLoginEvent: vi.fn() }));
const db = vi.hoisted(() => ({ organization: { findUnique: vi.fn() } }));
vi.mock('@/lib/oauth', () => oauth);
vi.mock('@/lib/session', () => sessionFns);
vi.mock('@/lib/audit-log', () => audit);
vi.mock('@/lib/prisma', () => ({ default: db }));

const { GET } = await import('./[provider]/route');

const session = {
  oauthState: 'state',
  oauthProvider: 'google',
  oauthReturnTo: '/projects/1',
  save: vi.fn(),
};

function call(returnTo = '/projects/1') {
  session.oauthReturnTo = returnTo;
  return GET(new Request('http://localhost/api/auth/callback/google?code=oauth-code&state=state'), {
    params: Promise.resolve({ provider: 'google' }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  session.oauthState = 'state';
  session.oauthProvider = 'google';
  sessionFns.getSession.mockResolvedValue(session);
  oauth.fetchProviderProfile.mockResolvedValue({ name: 'A', image: null });
  oauth.upsertUserFromOAuth.mockResolvedValue({
    user: { id: 'u1', email: 'a@b.nl', name: 'A', image: null, totpEnabledAt: new Date() },
    organizationId: 'o1',
  });
  db.organization.findUnique.mockResolvedValue({ onboardingComplete: true, onboardingStep: 1 });
});

describe('OAuth callback and two-factor (P2-08)', () => {
  it('does not start a session when two-factor is on, and keeps a safe return path', async () => {
    const res = await call('//evil.example');
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location') || '', 'http://localhost').pathname).toBe(
      '/login/two-factor',
    );
    expect(sessionFns.startTotpChallenge).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        returnTo: '/dashboard',
        provider: 'google',
        organizationId: 'o1',
      }),
    );
    expect(sessionFns.startLoginSession).not.toHaveBeenCalled();
    expect(audit.recordLoginEvent).not.toHaveBeenCalled();
  });

  it('sends an unfinished organization to onboarding after the code, and signs in when 2FA is off', async () => {
    db.organization.findUnique.mockResolvedValue({ onboardingComplete: false, onboardingStep: 2 });
    await call('/settings');
    expect(sessionFns.startTotpChallenge).toHaveBeenCalledWith(
      expect.objectContaining({ returnTo: '/onboarding/2' }),
    );

    oauth.upsertUserFromOAuth.mockResolvedValue({
      user: { id: 'u1', email: 'a@b.nl', name: 'A', image: null, totpEnabledAt: null },
      organizationId: 'o1',
    });
    db.organization.findUnique.mockResolvedValue({ onboardingComplete: true, onboardingStep: 1 });
    const res = await call('/projects/1');
    expect(sessionFns.startLoginSession).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', organizationId: 'o1' }),
    );
    expect(audit.recordLoginEvent).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, provider: 'google' }),
    );
    expect(new URL(res.headers.get('location') || '', 'http://localhost').pathname).toBe(
      '/projects/1',
    );
  });
});
