import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const account = vi.hoisted(() => ({ completeOidcLogin: vi.fn() }));
const client = vi.hoisted(() => ({ exchangeOidcCode: vi.fn() }));
const discovery = vi.hoisted(() => ({ loadDiscovery: vi.fn() }));
const jwt = vi.hoisted(() => ({ verifyOidcIdToken: vi.fn() }));
const sessionFns = vi.hoisted(() => ({
  getSession: vi.fn(),
  startLoginSession: vi.fn(),
  startTotpChallenge: vi.fn(),
}));
const audit = vi.hoisted(() => ({ recordLoginEvent: vi.fn() }));
const db = vi.hoisted(() => ({ organization: { findUnique: vi.fn() } }));
vi.mock('@/lib/oidc/account', () => account);
vi.mock('@/lib/oidc/client', () => client);
vi.mock('@/lib/oidc/discovery', () => discovery);
vi.mock('@/lib/oidc/jwt', () => jwt);
vi.mock('@/lib/session', () => sessionFns);
vi.mock('@/lib/audit-log', () => audit);
vi.mock('@/lib/prisma', () => ({ default: db }));

const { GET } = await import('./route');

const secret = 'client-secret-value';
const issuer = 'https://id.example.com/realms/lexisync';

const session = {
  oauthState: 'state-1',
  oauthProvider: 'oidc',
  oauthReturnTo: '/projects/1',
  oidcNonce: 'nonce-1',
  oidcCodeVerifier: 'verifier-1',
  save: vi.fn(),
};

const ENV = ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_APP_URL'] as const;

function call(query: string) {
  return GET(new Request(`http://localhost/api/auth/callback/oidc?${query}`));
}

function errorOf(res: Response) {
  return new URL(res.headers.get('location') || '', 'http://localhost').searchParams.get('error');
}

describe('OIDC callback (P2-09)', () => {
  const bak: Record<string, string | undefined> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of ENV) {
      bak[key] = process.env[key];
      delete process.env[key];
    }
    process.env.OIDC_ISSUER = issuer;
    process.env.OIDC_CLIENT_ID = 'lexisync';
    process.env.OIDC_CLIENT_SECRET = secret;
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example';
    session.oauthState = 'state-1';
    session.oauthProvider = 'oidc';
    session.oauthReturnTo = '/projects/1';
    session.oidcNonce = 'nonce-1';
    session.oidcCodeVerifier = 'verifier-1';
    sessionFns.getSession.mockResolvedValue(session);
    discovery.loadDiscovery.mockResolvedValue({
      doc: {
        tokenIssuer: issuer,
        authorizationEndpoint: `${issuer}/auth`,
        tokenEndpoint: `${issuer}/token`,
        jwksUri: `${issuer}/certs`,
      },
      jwks: { keys: [{ kid: 'a' }] },
    });
    client.exchangeOidcCode.mockResolvedValue({ idToken: 'id-token-value' });
    jwt.verifyOidcIdToken.mockReturnValue({
      sub: 'sub-1',
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada',
    });
    account.completeOidcLogin.mockResolvedValue({
      user: { id: 'u1', email: 'ada@example.com', name: 'Ada', image: null, totpEnabledAt: null },
      organizationId: 'o1',
    });
    db.organization.findUnique.mockResolvedValue({ onboardingComplete: true, onboardingStep: 1 });
  });

  afterEach(() => {
    for (const key of ENV) {
      if (bak[key] === undefined) delete process.env[key];
      else process.env[key] = bak[key];
    }
  });

  it('rejects a missing or mismatched state and does not exchange the code', async () => {
    expect(errorOf(await call(''))).toBe('missing_code');
    expect(errorOf(await call('code=c'))).toBe('missing_code');
    expect(errorOf(await call('code=c&state=other'))).toBe('invalid_state');
    expect(client.exchangeOidcCode).not.toHaveBeenCalled();
    expect(session.oauthState).toBe('state-1');
  });

  it('turns an identity-provider error with a matching state into oidc_failed and forgets the attempt', async () => {
    const res = await call('error=access_denied&state=state-1');
    expect(errorOf(res)).toBe('oidc_failed');
    expect(session.oauthState).toBeUndefined();
    expect(session.oidcCodeVerifier).toBeUndefined();
    expect(session.save).toHaveBeenCalled();
    expect(client.exchangeOidcCode).not.toHaveBeenCalled();
  });

  it('does not start a session when two-factor is on, and keeps a safe return path', async () => {
    account.completeOidcLogin.mockResolvedValue({
      user: {
        id: 'u1',
        email: 'ada@example.com',
        name: 'Ada',
        image: null,
        totpEnabledAt: new Date(),
      },
      organizationId: 'o1',
    });
    session.oauthReturnTo = '//evil.example';
    const res = await call('code=auth-code&state=state-1');
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location') || '', 'http://localhost').pathname).toBe(
      '/login/two-factor',
    );
    expect(sessionFns.startTotpChallenge).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        returnTo: '/dashboard',
        provider: 'oidc',
        organizationId: 'o1',
      }),
    );
    expect(sessionFns.startLoginSession).not.toHaveBeenCalled();
    expect(audit.recordLoginEvent).not.toHaveBeenCalled();
    expect(client.exchangeOidcCode).toHaveBeenCalledWith(
      expect.objectContaining({ codeVerifier: 'verifier-1', clientSecret: secret }),
    );
    expect(jwt.verifyOidcIdToken).toHaveBeenCalledWith(
      'id-token-value',
      expect.objectContaining({ issuer: issuer, audience: 'lexisync', nonce: 'nonce-1' }),
    );
  });

  it('sends an unfinished organization to onboarding, and signs in when two-factor is off', async () => {
    db.organization.findUnique.mockResolvedValue({ onboardingComplete: false, onboardingStep: 2 });
    account.completeOidcLogin.mockResolvedValueOnce({
      user: {
        id: 'u1',
        email: 'ada@example.com',
        name: 'Ada',
        image: null,
        totpEnabledAt: new Date(),
      },
      organizationId: 'o1',
    });
    await call('code=auth-code&state=state-1');
    expect(sessionFns.startTotpChallenge).toHaveBeenCalledWith(
      expect.objectContaining({ returnTo: '/onboarding/2' }),
    );

    account.completeOidcLogin.mockResolvedValue({
      user: { id: 'u1', email: 'ada@example.com', name: 'Ada', image: null, totpEnabledAt: null },
      organizationId: 'o1',
    });
    db.organization.findUnique.mockResolvedValue({ onboardingComplete: true, onboardingStep: 1 });
    session.oauthState = 'state-1';
    session.oauthProvider = 'oidc';
    session.oauthReturnTo = '/projects/1';
    session.oidcNonce = 'nonce-1';
    session.oidcCodeVerifier = 'verifier-1';
    const res = await call('code=auth-code&state=state-1');
    expect(sessionFns.startLoginSession).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', organizationId: 'o1' }),
    );
    expect(audit.recordLoginEvent).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, provider: 'oidc', userId: 'u1' }),
    );
    expect(new URL(res.headers.get('location') || '', 'http://localhost').pathname).toBe(
      '/projects/1',
    );
  });

  it('shows a clear message when the email is not verified, and hides token failures', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    account.completeOidcLogin.mockRejectedValue(new Error('email_not_verified'));
    expect(errorOf(await call('code=auth-code&state=state-1'))).toBe('email_not_verified');
    expect(audit.recordLoginEvent).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, provider: 'oidc' }),
    );
    expect(JSON.stringify(audit.recordLoginEvent.mock.calls)).not.toContain('id-token-value');

    session.oauthState = 'state-1';
    session.oauthProvider = 'oidc';
    session.oidcNonce = 'nonce-1';
    session.oidcCodeVerifier = 'verifier-1';
    jwt.verifyOidcIdToken.mockImplementation(() => {
      throw new Error('oidc_token_invalid');
    });
    expect(errorOf(await call('code=auth-code&state=state-1'))).toBe('oidc_failed');
    expect(error.mock.calls.join(' ')).not.toContain('id-token-value');
    expect(error.mock.calls.join(' ')).not.toContain(secret);
    error.mockRestore();
  });
});
