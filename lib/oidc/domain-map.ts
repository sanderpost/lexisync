/**
 * P2-09: optional map from a verified email's domain to an organization and a role.
 * OIDC_DOMAIN_MAP=acme.com:acme:translator,example.org:example:viewer
 * Owner and admin are rejected: a domain must not grant those roles.
 */

export const OIDC_DOMAIN_ROLES = [
  'manager',
  'developer',
  'translator',
  'reviewer',
  'viewer',
] as const;

export type OidcDomainRole = (typeof OIDC_DOMAIN_ROLES)[number];

export type OidcDomainEntry = {
  domain: string;
  slug: string;
  role: OidcDomainRole;
};

const ROLE_SET = new Set<string>(OIDC_DOMAIN_ROLES);

function isDomain(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 253 &&
    !value.startsWith('.') &&
    !value.endsWith('.') &&
    !value.includes('..') &&
    /^[a-z0-9.-]+$/.test(value)
  );
}

function isSlug(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

/**
 * Empty or unset is a valid map with no entries.
 * A forbidden role fails the whole map (`oidc_domain_role`). Any other bad entry
 * fails it as `oidc_misconfigured`. Nothing is applied unless the whole map is valid.
 */
export function parseOidcDomainMap(
  raw: string | undefined,
):
  | { ok: true; entries: OidcDomainEntry[] }
  | { ok: false; error: 'oidc_misconfigured' | 'oidc_domain_role' } {
  const text = (raw ?? '').trim();
  if (!text) return { ok: true, entries: [] };
  const entries: OidcDomainEntry[] = [];
  const seen = new Set<string>();
  for (const part of text.split(',')) {
    const piece = part.trim();
    if (!piece) continue;
    const bits = piece.split(':');
    if (bits.length !== 3) return { ok: false, error: 'oidc_misconfigured' };
    const domain = bits[0].trim().toLowerCase();
    const slug = bits[1].trim().toLowerCase();
    const role = bits[2].trim().toLowerCase();
    if (!isDomain(domain) || !isSlug(slug) || seen.has(domain)) {
      return { ok: false, error: 'oidc_misconfigured' };
    }
    if (role === 'owner' || role === 'admin') {
      return { ok: false, error: 'oidc_domain_role' };
    }
    if (!ROLE_SET.has(role)) return { ok: false, error: 'oidc_misconfigured' };
    seen.add(domain);
    entries.push({ domain, slug, role: role as OidcDomainRole });
  }
  if (!entries.length) return { ok: false, error: 'oidc_misconfigured' };
  return { ok: true, entries };
}

/** Domain of an email address, or null. */
export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  const domain = email
    .slice(at + 1)
    .trim()
    .toLowerCase();
  return isDomain(domain) ? domain : null;
}
