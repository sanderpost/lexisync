import { describe, expect, it, vi } from 'vitest';
import { authorizeUrlFor, buildOidcAuthorizeUrl, exchangeOidcCode } from './client';

const secret = 'client-secret-value';

describe('OIDC client (P2-09)', () => {
  it('builds an authorization-code URL with PKCE, state and nonce, and no secret', () => {
    const url = buildOidcAuthorizeUrl({
      authorizationEndpoint: 'https://id.example.com/realms/lexisync/protocol/openid-connect/auth',
      clientId: 'lexisync',
      redirectUri: 'https://app.example/api/auth/callback/oidc',
      scopes: ['openid', 'email'],
      state: 'state-1',
      nonce: 'nonce-1',
      codeChallenge: 'challenge-1',
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('state')).toBe('state-1');
    expect(parsed.searchParams.get('nonce')).toBe('nonce-1');
    expect(parsed.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(url).not.toContain(secret);

    const via = authorizeUrlFor(
      {
        issuer: 'https://id.example.com/realms/lexisync',
        clientId: 'lexisync',
        clientSecret: secret,
        displayName: null,
        scopes: ['openid', 'email'],
        redirectUri: 'https://app.example/api/auth/callback/oidc',
      },
      {
        tokenIssuer: 'https://id.example.com/realms/lexisync',
        authorizationEndpoint:
          'https://id.example.com/realms/lexisync/protocol/openid-connect/auth',
        tokenEndpoint: 'https://id.example.com/realms/lexisync/protocol/openid-connect/token',
        jwksUri: 'https://id.example.com/realms/lexisync/protocol/openid-connect/certs',
      },
      { state: 'state-1', nonce: 'nonce-1', codeChallenge: 'challenge-1' },
    );
    expect(via).toBe(url);
  });

  it('returns only the id_token and never puts the token endpoint body on the error', async () => {
    const ok = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ access_token: 'access-token-value', id_token: 'id-token-value' }),
    );
    const result = await exchangeOidcCode(
      {
        tokenEndpoint: 'https://id.example.com/token',
        clientId: 'lexisync',
        clientSecret: secret,
        code: 'auth-code',
        redirectUri: 'https://app.example/api/auth/callback/oidc',
        codeVerifier: 'verifier-1',
      },
      ok as unknown as typeof fetch,
    );
    expect(result).toEqual({ idToken: 'id-token-value' });
    const sent = String(ok.mock.calls[0]?.[1]?.body ?? '');
    expect(sent).toContain('code_verifier=verifier-1');
    expect(sent).toContain(secret);

    const fail = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: 'invalid_grant',
            access_token: 'leaked-token',
            client_secret: secret,
          }),
          { status: 400 },
        ),
    );
    await expect(
      exchangeOidcCode(
        {
          tokenEndpoint: 'https://id.example.com/token',
          clientId: 'lexisync',
          clientSecret: secret,
          code: 'auth-code',
          redirectUri: 'https://app.example/cb',
          codeVerifier: 'verifier-1',
        },
        fail as unknown as typeof fetch,
      ),
    ).rejects.toThrow('oidc_token_failed');

    const thrown = vi.fn(async () => {
      throw new Error(`boom ${secret}`);
    });
    await expect(
      exchangeOidcCode(
        {
          tokenEndpoint: 'https://id.example.com/token',
          clientId: 'lexisync',
          clientSecret: secret,
          code: 'auth-code',
          redirectUri: 'https://app.example/cb',
          codeVerifier: 'verifier-1',
        },
        thrown as unknown as typeof fetch,
      ),
    ).rejects.toThrow('oidc_token_failed');

    const noToken = vi.fn(async () => Response.json({ token_type: 'Bearer' }));
    await expect(
      exchangeOidcCode(
        {
          tokenEndpoint: 'https://id.example.com/token',
          clientId: 'lexisync',
          clientSecret: secret,
          code: 'auth-code',
          redirectUri: 'https://app.example/cb',
          codeVerifier: 'verifier-1',
        },
        noToken as unknown as typeof fetch,
      ),
    ).rejects.toThrow('oidc_token_failed');
  });
});
