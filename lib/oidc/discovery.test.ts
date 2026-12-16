import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearOidcCache, loadDiscovery } from './discovery';

const issuer = 'https://id.example.com/realms/lexisync';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const doc = {
  issuer,
  authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
  token_endpoint: `${issuer}/protocol/openid-connect/token`,
  jwks_uri: `${issuer}/protocol/openid-connect/certs`,
};

afterEach(() => {
  clearOidcCache();
  vi.restoreAllMocks();
});

describe('OIDC discovery (P2-09)', () => {
  it('loads metadata and JWKS from the issuer and caches them', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).endsWith('/.well-known/openid-configuration')) return json(doc);
      return json({ keys: [{ kty: 'RSA', kid: 'a' }] });
    });
    const first = await loadDiscovery(issuer, fetchImpl as unknown as typeof fetch, 1_000);
    const second = await loadDiscovery(
      issuer,
      fetchImpl as unknown as typeof fetch,
      1_000 + 60_000,
    );
    expect(first.doc.tokenIssuer).toBe(issuer);
    expect(first.doc.authorizationEndpoint).toBe(doc.authorization_endpoint);
    expect(first.jwks.keys).toHaveLength(1);
    expect(second.doc).toEqual(first.doc);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    clearOidcCache();
    await loadDiscovery(issuer, fetchImpl as unknown as typeof fetch, 1_000);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('accepts an issuer claim with a trailing slash when it is the same issuer', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes('openid-configuration'))
        return json({ ...doc, issuer: `${issuer}/` });
      return json({ keys: [{ kty: 'RSA' }] });
    });
    const loaded = await loadDiscovery(issuer, fetchImpl as unknown as typeof fetch);
    expect(loaded.doc.tokenIssuer).toBe(`${issuer}/`);
  });

  it('refuses a mismatched issuer, another origin, a failed fetch and an empty JWKS', async () => {
    const mismatch = vi.fn(async () => json({ ...doc, issuer: 'https://evil.example' }));
    await expect(loadDiscovery(issuer, mismatch as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );

    const foreign = vi.fn(async () => json({ ...doc, jwks_uri: 'https://evil.example/jwks' }));
    await expect(loadDiscovery(issuer, foreign as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );

    const down = vi.fn(async () => json({ error: 'nope' }, 500));
    await expect(loadDiscovery(issuer, down as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );

    const thrown = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED with secret in the message');
    });
    await expect(loadDiscovery(issuer, thrown as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );

    const empty = vi.fn(async (url: string) => {
      if (String(url).includes('openid-configuration')) return json(doc);
      return json({ keys: [] });
    });
    await expect(loadDiscovery(issuer, empty as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );

    const badJson = vi.fn(async () => new Response('not-json', { status: 200 }));
    await expect(loadDiscovery(issuer, badJson as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );

    const missing = vi.fn(async () => json({ issuer }));
    await expect(loadDiscovery(issuer, missing as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );

    const jwksDown = vi.fn(async (url: string) => {
      if (String(url).includes('openid-configuration')) return json(doc);
      return json({}, 404);
    });
    await expect(loadDiscovery(issuer, jwksDown as unknown as typeof fetch)).rejects.toThrow(
      'oidc_discovery_failed',
    );
  });
});
