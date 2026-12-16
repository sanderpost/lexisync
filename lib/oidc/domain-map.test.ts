import { describe, expect, it } from 'vitest';
import { ROLES } from '@/lib/permissions';
import { emailDomain, OIDC_DOMAIN_ROLES, parseOidcDomainMap } from './domain-map';

describe('OIDC domain map (P2-09)', () => {
  it('allows every role except owner and admin', () => {
    expect([...OIDC_DOMAIN_ROLES].sort()).toEqual(
      [...ROLES].filter((role) => role !== 'owner' && role !== 'admin').sort(),
    );
  });

  it('parses a map and refuses owner, admin and a broken entry', () => {
    expect(parseOidcDomainMap(undefined)).toEqual({ ok: true, entries: [] });
    expect(parseOidcDomainMap('  ')).toEqual({ ok: true, entries: [] });
    expect(parseOidcDomainMap('Acme.com:Acme:Translator, example.org:example:viewer')).toEqual({
      ok: true,
      entries: [
        { domain: 'acme.com', slug: 'acme', role: 'translator' },
        { domain: 'example.org', slug: 'example', role: 'viewer' },
      ],
    });
    expect(parseOidcDomainMap('acme.com:acme:admin')).toEqual({
      ok: false,
      error: 'oidc_domain_role',
    });
    expect(parseOidcDomainMap('acme.com:acme:OWNER')).toEqual({
      ok: false,
      error: 'oidc_domain_role',
    });
    expect(parseOidcDomainMap('acme.com:acme:translator,other.com:other:admin')).toEqual({
      ok: false,
      error: 'oidc_domain_role',
    });
    expect(parseOidcDomainMap('acme.com:acme')).toEqual({ ok: false, error: 'oidc_misconfigured' });
    expect(parseOidcDomainMap('acme.com:acme:member')).toEqual({
      ok: false,
      error: 'oidc_misconfigured',
    });
    expect(parseOidcDomainMap('acme.com:acme:translator,acme.com:other:viewer')).toEqual({
      ok: false,
      error: 'oidc_misconfigured',
    });
    expect(parseOidcDomainMap('*.com:acme:translator')).toEqual({
      ok: false,
      error: 'oidc_misconfigured',
    });
    expect(emailDomain('Ada@Example.com')).toBe('example.com');
    expect(emailDomain('nope')).toBeNull();
  });
});
