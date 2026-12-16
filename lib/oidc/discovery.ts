/**
 * P2-09: load the OpenID provider metadata and its JWKS.
 * Endpoints must be on the same origin as the configured issuer, so a discovery
 * document cannot send the client secret somewhere else.
 */
import type { Jwks } from '@/lib/oidc/jwt';

export type OidcDiscovery = {
  /** Exact `issuer` string from the document (compared with id_token.iss). */
  tokenIssuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
};

type CacheEntry = { at: number; doc: OidcDiscovery; jwks: Jwks };

const cache = new Map<string, CacheEntry>();
const TTL_MS = 5 * 60_000;

export function clearOidcCache(): void {
  cache.clear();
}

function sameOrigin(issuer: string, endpoint: string): boolean {
  try {
    const base = new URL(issuer);
    const target = new URL(endpoint);
    return base.origin === target.origin;
  } catch {
    return false;
  }
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text.length > 200_000) throw new Error('oidc_discovery_failed');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('oidc_discovery_failed');
  }
}

/**
 * `issuer` is the normalized OIDC_ISSUER (no trailing slash).
 * Throws `oidc_discovery_failed` when the document or the JWKS cannot be used.
 */
export async function loadDiscovery(
  issuer: string,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<{ doc: OidcDiscovery; jwks: Jwks }> {
  const hit = cache.get(issuer);
  if (hit && now - hit.at < TTL_MS) return { doc: hit.doc, jwks: hit.jwks };

  const wellKnown = `${issuer}/.well-known/openid-configuration`;
  let res: Response;
  try {
    res = await fetchImpl(wellKnown, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('oidc_discovery_failed');
  }
  if (!res.ok) throw new Error('oidc_discovery_failed');
  const body = (await readJson(res)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('oidc_discovery_failed');
  }
  const tokenIssuer = typeof body.issuer === 'string' ? body.issuer.trim() : '';
  const normalized = tokenIssuer.replace(/\/+$/, '');
  if (!tokenIssuer || normalized !== issuer) throw new Error('oidc_discovery_failed');

  const authorizationEndpoint = body.authorization_endpoint;
  const tokenEndpoint = body.token_endpoint;
  const jwksUri = body.jwks_uri;
  if (
    typeof authorizationEndpoint !== 'string' ||
    typeof tokenEndpoint !== 'string' ||
    typeof jwksUri !== 'string'
  ) {
    throw new Error('oidc_discovery_failed');
  }
  if (
    !sameOrigin(issuer, authorizationEndpoint) ||
    !sameOrigin(issuer, tokenEndpoint) ||
    !sameOrigin(issuer, jwksUri)
  ) {
    throw new Error('oidc_discovery_failed');
  }

  let jwksRes: Response;
  try {
    jwksRes = await fetchImpl(jwksUri, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('oidc_discovery_failed');
  }
  if (!jwksRes.ok) throw new Error('oidc_discovery_failed');
  const jwks = (await readJson(jwksRes)) as Jwks;
  if (!jwks || !Array.isArray(jwks.keys) || jwks.keys.length === 0) {
    throw new Error('oidc_discovery_failed');
  }

  const doc: OidcDiscovery = { tokenIssuer, authorizationEndpoint, tokenEndpoint, jwksUri };
  cache.set(issuer, { at: now, doc, jwks });
  return { doc, jwks };
}
