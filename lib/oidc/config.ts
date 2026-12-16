/**
 * P2-09: generic OIDC, configured only from the environment.
 * The client secret is read here and is never logged or returned to the browser.
 */
import { parseOidcDomainMap } from '@/lib/oidc/domain-map';

export type OidcConfig = {
  /** Issuer with no trailing slash. */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Operator-chosen button label. Null → the login page uses its own translation. */
  displayName: string | null;
  scopes: string[];
  redirectUri: string;
};

export type OidcConfigResult =
  | { ok: true; config: OidcConfig }
  | { ok: false; error: 'oidc_not_configured' | 'oidc_misconfigured' | 'oidc_domain_role' };

const DEFAULT_SCOPES = ['openid', 'email', 'profile'];

export function appPublicUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    'http://localhost:3000';
  return raw.replace(/\/$/, '');
}

export function oidcRedirectUri(): string {
  return `${appPublicUrl()}/api/auth/callback/oidc`;
}

/** Absolute http(s) issuer with no userinfo, query, hash or trailing slash. */
export function normalizeIssuer(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.search || url.hash) return null;
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/** Scopes for the authorize request. `openid` and `email` are required. */
export function parseOidcScopes(raw: string | undefined): string[] | null {
  const text = (raw ?? '').trim();
  const scopes = (text ? text.split(/[\s,]+/) : DEFAULT_SCOPES).filter(Boolean);
  if (!scopes.includes('openid') || !scopes.includes('email')) return null;
  if (scopes.some((s) => !/^[A-Za-z0-9._:-]+$/.test(s))) return null;
  return [...new Set(scopes)];
}

/**
 * Server-only config.
 * All three of issuer, client id and client secret empty → not configured (the button stays hidden).
 * Any of them set, but the set is incomplete or invalid → misconfigured.
 */
export function readOidcConfig(): OidcConfigResult {
  const issuerRaw = (process.env.OIDC_ISSUER || '').trim();
  const clientId = (process.env.OIDC_CLIENT_ID || '').trim();
  const clientSecret = (process.env.OIDC_CLIENT_SECRET || '').trim();
  if (!issuerRaw && !clientId && !clientSecret) {
    return { ok: false, error: 'oidc_not_configured' };
  }
  const issuer = normalizeIssuer(issuerRaw);
  const scopes = parseOidcScopes(process.env.OIDC_SCOPES);
  const displayName = (process.env.OIDC_DISPLAY_NAME || '').trim();
  if (!issuer || !clientId || !clientSecret || !scopes || clientId.length > 200) {
    return { ok: false, error: 'oidc_misconfigured' };
  }
  const domainMap = parseOidcDomainMap(process.env.OIDC_DOMAIN_MAP);
  if (!domainMap.ok) return { ok: false, error: domainMap.error };
  return {
    ok: true,
    config: {
      issuer,
      clientId,
      clientSecret,
      displayName: displayName || null,
      scopes,
      redirectUri: oidcRedirectUri(),
    },
  };
}

/** What /login may render. Never includes the secret, the issuer or the client id. */
export function oidcLoginButton(): { displayName: string | null } | null {
  const cfg = readOidcConfig();
  if (!cfg.ok) return null;
  return { displayName: cfg.config.displayName };
}
