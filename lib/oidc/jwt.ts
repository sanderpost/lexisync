/**
 * P2-09: validate an OIDC id_token.
 * Signature via the JWKS from discovery. `none` and symmetric algorithms are rejected.
 * The token value is never logged.
 */
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'crypto';
import { safeEqual } from '@/lib/oidc/pkce';

export type Jwk = JsonWebKey & { kid?: string; use?: string; alg?: string };
export type Jwks = { keys: Jwk[] };

export type OidcIdToken = {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
};

const ASYMMETRIC: Record<string, { node: string; ecdsa: boolean }> = {
  RS256: { node: 'RSA-SHA256', ecdsa: false },
  RS384: { node: 'RSA-SHA384', ecdsa: false },
  RS512: { node: 'RSA-SHA512', ecdsa: false },
  ES256: { node: 'sha256', ecdsa: true },
  ES384: { node: 'sha384', ecdsa: true },
  ES512: { node: 'sha512', ecdsa: true },
};

const MAX_TOKEN_CHARS = 16_000;

function decodeJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function emailVerifiedClaim(value: unknown): boolean {
  return value === true || value === 'true';
}

function nameFrom(payload: Record<string, unknown>): string | null {
  if (typeof payload.name === 'string' && payload.name.trim()) return payload.name.trim();
  const given = typeof payload.given_name === 'string' ? payload.given_name.trim() : '';
  const family = typeof payload.family_name === 'string' ? payload.family_name.trim() : '';
  const joined = `${given} ${family}`.trim();
  return joined || null;
}

function audienceOk(payload: Record<string, unknown>, clientId: string): boolean {
  const aud = payload.aud;
  const list = Array.isArray(aud) ? aud : [aud];
  if (!list.some((entry) => entry === clientId)) return false;
  if (typeof payload.azp === 'string' && payload.azp !== clientId) return false;
  if (Array.isArray(aud) && aud.length > 1 && payload.azp !== clientId) return false;
  return true;
}

function selectKey(jwks: Jwks, alg: string, kid: string | undefined): Jwk | null {
  const keys = jwks.keys.filter((key) => {
    if (!key || typeof key !== 'object') return false;
    if (key.use && key.use !== 'sig') return false;
    if (key.alg && key.alg !== alg) return false;
    if (kid) return key.kid === kid;
    return true;
  });
  if (kid) return keys[0] ?? null;
  return keys.length === 1 ? keys[0] : null;
}

function signatureOk(alg: string, signingInput: string, signature: Buffer, jwk: Jwk): boolean {
  const spec = ASYMMETRIC[alg];
  if (!spec) return false;
  let key: KeyObject;
  try {
    key = createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    return false;
  }
  try {
    const data = Buffer.from(signingInput);
    if (spec.ecdsa) {
      return verify(spec.node, data, { key, dsaEncoding: 'ieee-p1363' }, signature);
    }
    return verify(spec.node, data, key, signature);
  } catch {
    return false;
  }
}

/**
 * Validate issuer, audience, exp, nonce and the signature.
 * Throws `oidc_token_invalid` for every failure (the message is a code, not the token).
 */
export function verifyOidcIdToken(
  token: string,
  opts: {
    jwks: Jwks;
    issuer: string;
    audience: string;
    nonce: string;
    now?: number;
    clockSkewSec?: number;
  },
): OidcIdToken {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_CHARS) {
    throw new Error('oidc_token_invalid');
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new Error('oidc_token_invalid');
  }
  const header = asRecord(decodeJson(parts[0]));
  const payload = asRecord(decodeJson(parts[1]));
  if (!header || !payload) throw new Error('oidc_token_invalid');
  if (header.crit) throw new Error('oidc_token_invalid');
  const alg = typeof header.alg === 'string' ? header.alg : '';
  if (!ASYMMETRIC[alg]) throw new Error('oidc_token_invalid');
  const kid = typeof header.kid === 'string' && header.kid ? header.kid : undefined;
  const jwk = selectKey(opts.jwks, alg, kid);
  if (!jwk) throw new Error('oidc_token_invalid');
  let signature: Buffer;
  try {
    signature = Buffer.from(parts[2], 'base64url');
  } catch {
    throw new Error('oidc_token_invalid');
  }
  if (signature.length === 0) throw new Error('oidc_token_invalid');
  if (!signatureOk(alg, `${parts[0]}.${parts[1]}`, signature, jwk)) {
    throw new Error('oidc_token_invalid');
  }

  const skew = opts.clockSkewSec ?? 60;
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (payload.iss !== opts.issuer) throw new Error('oidc_token_invalid');
  if (!audienceOk(payload, opts.audience)) throw new Error('oidc_token_invalid');
  if (typeof payload.exp !== 'number' || payload.exp <= now - skew) {
    throw new Error('oidc_token_invalid');
  }
  if (typeof payload.nbf === 'number' && payload.nbf > now + skew) {
    throw new Error('oidc_token_invalid');
  }
  if (typeof payload.iat === 'number' && payload.iat > now + skew) {
    throw new Error('oidc_token_invalid');
  }
  if (typeof payload.nonce !== 'string' || !safeEqual(payload.nonce, opts.nonce)) {
    throw new Error('oidc_token_invalid');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
    throw new Error('oidc_token_invalid');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : null;
  return {
    sub: payload.sub,
    email: email || null,
    emailVerified: emailVerifiedClaim(payload.email_verified),
    name: nameFrom(payload),
  };
}
