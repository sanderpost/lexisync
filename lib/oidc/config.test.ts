import { afterEach, describe, expect, it } from 'vitest';
import { normalizeIssuer, oidcLoginButton, parseOidcScopes, readOidcConfig } from './config';

const KEYS = [
  'OIDC_ISSUER',
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET',
  'OIDC_DISPLAY_NAME',
  'OIDC_SCOPES',
  'OIDC_DOMAIN_MAP',
  'NEXT_PUBLIC_APP_URL',
  'APP_URL',
  'VERCEL_URL',
  'VERCEL_PROJECT_PRODUCTION_URL',
] as const;

describe('OIDC config (P2-09)', () => {
  const bak: Record<string, string | undefined> = {};
  afterEach(() => {
    for (const key of KEYS) {
      if (bak[key] === undefined) delete process.env[key];
      else process.env[key] = bak[key];
    }
  });

  function saveEnv() {
    for (const key of KEYS) bak[key] = process.env[key];
    for (const key of KEYS) delete process.env[key];
  }

  it('stays off when no OIDC variable is set, and hides the button', () => {
    saveEnv();
    expect(readOidcConfig()).toEqual({ ok: false, error: 'oidc_not_configured' });
    expect(oidcLoginButton()).toBeNull();
  });

  function expectMisconfigured() {
    expect(readOidcConfig()).toEqual({ ok: false, error: 'oidc_misconfigured' });
  }

  it('rejects a partial config and a bad issuer, scope or client id', () => {
    saveEnv();
    process.env.OIDC_ISSUER = 'https://id.example.com';
    expectMisconfigured();
    expect(oidcLoginButton()).toBeNull();

    process.env.OIDC_CLIENT_ID = 'lexisync';
    process.env.OIDC_CLIENT_SECRET = 'client-secret-value';
    process.env.OIDC_ISSUER = 'not a url';
    expectMisconfigured();
    process.env.OIDC_ISSUER = 'https://user:pass@id.example.com/realms/a';
    expect(normalizeIssuer(process.env.OIDC_ISSUER)).toBeNull();
    process.env.OIDC_ISSUER = 'https://id.example.com/realms/a?x=1';
    expectMisconfigured();
    process.env.OIDC_ISSUER = 'https://id.example.com/realms/a/';
    process.env.OIDC_SCOPES = 'profile';
    expect(parseOidcScopes('profile')).toBeNull();
    expectMisconfigured();
    process.env.OIDC_SCOPES = 'openid email *';
    expectMisconfigured();
    process.env.OIDC_SCOPES = 'openid email';
    process.env.OIDC_CLIENT_ID = 'x'.repeat(201);
    expectMisconfigured();
  });

  it('reads a ready config and never puts the secret on the login button', () => {
    saveEnv();
    process.env.NEXT_PUBLIC_APP_URL = 'https://lexisync.example/';
    process.env.OIDC_ISSUER = 'https://id.example.com/realms/lexisync/';
    process.env.OIDC_CLIENT_ID = 'lexisync';
    process.env.OIDC_CLIENT_SECRET = 'client-secret-value';
    process.env.OIDC_DISPLAY_NAME = 'Acme';
    process.env.OIDC_SCOPES = 'openid, email, profile, openid';
    const cfg = readOidcConfig();
    expect(cfg.ok).toBe(true);
    if (!cfg.ok) return;
    expect(cfg.config.issuer).toBe('https://id.example.com/realms/lexisync');
    expect(cfg.config.scopes).toEqual(['openid', 'email', 'profile']);
    expect(cfg.config.redirectUri).toBe('https://lexisync.example/api/auth/callback/oidc');
    expect(cfg.config.displayName).toBe('Acme');
    const button = JSON.stringify(oidcLoginButton());
    expect(button).toBe(JSON.stringify({ displayName: 'Acme' }));
    expect(button).not.toContain('client-secret-value');
    expect(button).not.toContain('lexisync');
  });

  it('defaults scopes and the public URL, and allows an empty display name', () => {
    saveEnv();
    process.env.VERCEL_URL = 'preview.example';
    process.env.OIDC_ISSUER = 'http://127.0.0.1:8080/realms/lexisync';
    process.env.OIDC_CLIENT_ID = 'lexisync';
    process.env.OIDC_CLIENT_SECRET = 'client-secret-value';
    const cfg = readOidcConfig();
    expect(cfg.ok).toBe(true);
    if (!cfg.ok) return;
    expect(cfg.config.scopes).toEqual(['openid', 'email', 'profile']);
    expect(cfg.config.displayName).toBeNull();
    expect(cfg.config.redirectUri).toBe('https://preview.example/api/auth/callback/oidc');
    expect(oidcLoginButton()).toEqual({ displayName: null });
  });

  it('rejects a domain map that would grant owner or admin, and accepts a non-admin role', () => {
    saveEnv();
    process.env.OIDC_ISSUER = 'https://id.example.com';
    process.env.OIDC_CLIENT_ID = 'lexisync';
    process.env.OIDC_CLIENT_SECRET = 'client-secret-value';
    process.env.OIDC_DOMAIN_MAP = 'acme.com:acme:admin';
    expect(readOidcConfig()).toEqual({ ok: false, error: 'oidc_domain_role' });
    process.env.OIDC_DOMAIN_MAP = 'acme.com:acme:Owner';
    expect(readOidcConfig()).toEqual({ ok: false, error: 'oidc_domain_role' });
    expect(oidcLoginButton()).toBeNull();
    process.env.OIDC_DOMAIN_MAP = 'not a domain:acme:translator';
    expect(readOidcConfig()).toEqual({ ok: false, error: 'oidc_misconfigured' });
    process.env.OIDC_DOMAIN_MAP = 'acme.com:acme:translator';
    expect(readOidcConfig().ok).toBe(true);
  });
});
