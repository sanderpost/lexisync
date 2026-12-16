import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pkceChallenge } from '@/lib/oidc/pkce';

const discovery = vi.hoisted(() => ({ loadDiscovery: vi.fn() }));
const sessionFns = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('@/lib/oidc/discovery', () => discovery);
vi.mock('@/lib/session', () => sessionFns);

const { GET } = await import('./route');

const issuer = 'https://id.example.com/realms/lexisync';
const secret = 'client-secret-value';
const session = {
  oauthState: undefined as string | undefined,
  oauthProvider: undefined as string | undefined,
  oauthReturnTo: undefined as string | undefined,
  oidcNonce: undefined as string | undefined,
  oidcCodeVerifier: undefined as string | undefined,
  save: vi.fn(),
};

const ENV = [
  'OIDC_ISSUER',
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET',
  'OIDC_DISPLAY_NAME',
  'OIDC_SCOPES',
  'NEXT_PUBLIC_APP_URL',
] as const;

describe('GET /api/auth/oidc (P2-09)', () => {
  const bak: Record<string, string | undefined> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of ENV) {
      bak[key] = process.env[key];
      delete process.env[key];
    }
    session.save.mockReset();
    sessionFns.getSession.mockResolvedValue(session);
    discovery.loadDiscovery.mockResolvedValue({
      doc: {
        tokenIssuer: issuer,
        authorizationEndpoint: `${issuer}/protocol/openid-connect/auth`,
        tokenEndpoint: `${issuer}/protocol/openid-connect/token`,
        jwksUri: `${issuer}/protocol/openid-connect/certs`,
      },
      jwks: { keys: [{ kty: 'RSA' }] },
    });
  });

  afterEach(() => {
    for (const key of ENV) {
      if (bak[key] === undefined) delete process.env[key];
      else process.env[key] = bak[key];
    }
  });

  function ready() {
    process.env.OIDC_ISSUER = `${issuer}/`;
    process.env.OIDC_CLIENT_ID = 'lexisync';
    process.env.OIDC_CLIENT_SECRET = secret;
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example';
  }

  it('redirects when OIDC is off or misconfigured, without calling discovery', async () => {
    const off = await GET(new Request('http://localhost/api/auth/oidc'));
    expect(
      new URL(off.headers.get('location') || '', 'http://localhost').searchParams.get('error'),
    ).toBe('oidc_not_configured');
    process.env.OIDC_ISSUER = issuer;
    const bad = await GET(new Request('http://localhost/api/auth/oidc'));
    expect(
      new URL(bad.headers.get('location') || '', 'http://localhost').searchParams.get('error'),
    ).toBe('oidc_misconfigured');
    expect(discovery.loadDiscovery).not.toHaveBeenCalled();
    expect(session.save).not.toHaveBeenCalled();
  });

  it('stores state, nonce and the verifier, and redirects with PKCE and a safe return path', async () => {
    ready();
    const res = await GET(
      new Request(
        'http://localhost/api/auth/oidc?returnTo=' + encodeURIComponent('//evil.example'),
      ),
    );
    expect(res.status).toBe(307);
    const location = res.headers.get('location') || '';
    const url = new URL(location);
    expect(url.origin).toBe('https://id.example.com');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(session.oauthState);
    expect(url.searchParams.get('nonce')).toBe(session.oidcNonce);
    expect(url.searchParams.get('code_challenge')).toBe(
      pkceChallenge(session.oidcCodeVerifier || ''),
    );
    expect(location).not.toContain(secret);
    expect(location).not.toContain(session.oidcCodeVerifier);
    expect(session.oauthProvider).toBe('oidc');
    expect(session.oauthReturnTo).toBe('/dashboard');
    expect(session.save).toHaveBeenCalledOnce();
  });

  it('sends the user back to login when discovery fails, without saving a verifier', async () => {
    ready();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    discovery.loadDiscovery.mockRejectedValue(new Error(`down ${secret}`));
    const res = await GET(new Request('http://localhost/api/auth/oidc?returnTo=/projects/1'));
    expect(
      new URL(res.headers.get('location') || '', 'http://localhost').searchParams.get('error'),
    ).toBe('oidc_failed');
    expect(session.save).not.toHaveBeenCalled();
    expect(error.mock.calls.join(' ')).not.toContain(secret);
    error.mockRestore();
  });
});
