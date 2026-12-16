import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/session', () => ({
  getSession: vi.fn(async () => ({ isLoggedIn: false })),
}));
vi.mock('@/lib/prisma', () => ({
  default: { user: { count: vi.fn(async () => 1) } },
}));

const { GET } = await import('./route');

const ENV = [
  'OIDC_ISSUER',
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET',
  'OIDC_DISPLAY_NAME',
  'OIDC_SCOPES',
  'LOCAL_AUTH',
  'ENABLE_LOCAL_AUTH',
  'LOCAL_AUTH_DISABLED',
  'SELF_HOSTED',
  'LEXISYNC_SELF_HOSTED',
  'DEPLOY_MODE',
  'CDN_STORAGE',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'MICROSOFT_CLIENT_ID',
  'MICROSOFT_CLIENT_SECRET',
] as const;

describe('auth providers and OIDC (P2-09)', () => {
  const bak: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const key of ENV) {
      bak[key] = process.env[key];
      delete process.env[key];
    }
  });
  afterEach(() => {
    for (const key of ENV) {
      if (bak[key] === undefined) delete process.env[key];
      else process.env[key] = bak[key];
    }
  });

  it('hides OIDC when it is not configured and never returns the client secret', async () => {
    const off = await GET();
    const offBody = await off.json();
    expect(offBody.oidc).toBeNull();
    expect(offBody.oidcError).toBeNull();

    process.env.OIDC_ISSUER = 'https://id.example.com';
    process.env.OIDC_CLIENT_ID = 'lexisync';
    process.env.OIDC_CLIENT_SECRET = 'client-secret-value';
    process.env.OIDC_DISPLAY_NAME = 'Acme';
    const on = await GET();
    const body = await on.json();
    expect(body.oidc).toEqual({ displayName: 'Acme' });
    expect(body.oidcError).toBeNull();
    expect(JSON.stringify(body)).not.toContain('client-secret-value');

    delete process.env.OIDC_CLIENT_SECRET;
    const bad = await (await GET()).json();
    expect(bad.oidc).toBeNull();
    expect(bad.oidcError).toBe('oidc_misconfigured');
  });
});
