/**
 * P2-09: authorization-code request and the code exchange.
 * The client secret is sent only to the token endpoint and is never put in an error or a log line.
 */
import type { OidcConfig } from '@/lib/oidc/config';
import type { OidcDiscovery } from '@/lib/oidc/discovery';

export function buildOidcAuthorizeUrl(opts: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const url = new URL(opts.authorizationEndpoint);
  url.searchParams.set('client_id', opts.clientId);
  url.searchParams.set('redirect_uri', opts.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', opts.scopes.join(' '));
  url.searchParams.set('state', opts.state);
  url.searchParams.set('nonce', opts.nonce);
  url.searchParams.set('code_challenge', opts.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

/**
 * Exchange the code. Returns the id_token only; the access token is discarded.
 * Throws `oidc_token_failed` with no response body attached.
 */
export async function exchangeOidcCode(
  opts: {
    tokenEndpoint: string;
    clientId: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ idToken: string }> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: opts.code,
    redirect_uri: opts.redirectUri,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    code_verifier: opts.codeVerifier,
  });
  let res: Response;
  try {
    res = await fetchImpl(opts.tokenEndpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('oidc_token_failed');
  }
  const text = await res.text();
  if (!res.ok || text.length > 200_000) throw new Error('oidc_token_failed');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('oidc_token_failed');
  }
  const idToken =
    data &&
    typeof data === 'object' &&
    typeof (data as { id_token?: unknown }).id_token === 'string'
      ? (data as { id_token: string }).id_token
      : '';
  if (!idToken) throw new Error('oidc_token_failed');
  return { idToken };
}

export function authorizeUrlFor(
  config: OidcConfig,
  doc: OidcDiscovery,
  opts: { state: string; nonce: string; codeChallenge: string },
): string {
  return buildOidcAuthorizeUrl({
    authorizationEndpoint: doc.authorizationEndpoint,
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scopes: config.scopes,
    state: opts.state,
    nonce: opts.nonce,
    codeChallenge: opts.codeChallenge,
  });
}
