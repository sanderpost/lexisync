/**
 * P1-09 auth hardening: one test per acceptance criterion.
 * Route handlers run against mocked Prisma / next/headers; the session
 * cookie itself is a real iron-session seal so its attributes and contents
 * can be inspected.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unsealData } from 'iron-session';

type Cookie = { name: string; value: string; options: Record<string, unknown> };

const h = vi.hoisted(() => {
  const jar = new Map<string, string>();
  const sets: Cookie[] = [];
  const store = {
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    has: (name: string) => jar.has(name),
    set: (a: string | Cookie, b?: string, c?: Record<string, unknown>) => {
      const ck: Cookie =
        typeof a === 'string'
          ? { name: a, value: b as string, options: c ?? {} }
          : { name: a.name, value: a.value, options: a };
      sets.push(ck);
      if (ck.value === '' || (ck.options as { maxAge?: number }).maxAge === 0) jar.delete(ck.name);
      else jar.set(ck.name, ck.value);
    },
    delete: (name: string) => jar.delete(name),
  };
  return { jar, sets, store };
});

vi.mock('next/headers', () => ({
  cookies: async () => h.store,
  headers: async () => new Headers(),
}));

const db = vi.hoisted(() => ({
  user: { count: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  membership: { findFirst: vi.fn() },
  organization: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  apiCredential: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/audit-log', () => ({
  recordLoginEvent: vi.fn(async () => {}),
  writeAuditLog: vi.fn(async () => {}),
}));

import { POST as login } from '@/app/api/auth/local/login/route';
import { POST as register } from '@/app/api/auth/local/register/route';
import { __resetRateLimitForTests } from '@/lib/rate-limit';
import { sessionOptions } from '@/lib/session';
import { hashPassword } from '@/lib/password';
import { hashApiKey, isHashedApiKey } from '@/lib/api-key-hash';
import { createOrganization, createScopedCredential, getOrganizationByKey } from '@/lib/auth';
import { isPublicSignupEnabled } from '@/lib/deploy-mode';

const SECRET = sessionOptions.password as string;

function post(path: string, body: unknown, ip = '203.0.113.7') {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

const envBak: Record<string, string | undefined> = {};
const ENV = [
  'ALLOW_PUBLIC_SIGNUP',
  'PUBLIC_SIGNUP',
  'LOCAL_AUTH',
  'LOCAL_AUTH_DISABLED',
  'PASSWORD_LOGIN_DISABLED',
];

beforeEach(() => {
  vi.clearAllMocks();
  __resetRateLimitForTests();
  h.jar.clear();
  h.sets.length = 0;
  for (const k of ENV) {
    envBak[k] = process.env[k];
    delete process.env[k];
  }
  process.env.LOCAL_AUTH = 'true';
});
afterEach(() => {
  for (const k of ENV) {
    if (envBak[k] === undefined) delete process.env[k];
    else process.env[k] = envBak[k];
  }
});

describe('P1-09 / AUTH-01 login & registration rate limits', () => {
  it('login: 5 failures per 15 min per email+IP triggers 429 with Retry-After, other emails/IPs unaffected', async () => {
    db.user.findUnique.mockResolvedValue(null);
    const body = { email: 'a@example.test', password: 'wrong-password' };
    for (let i = 0; i < 5; i++) {
      expect((await login(post('/api/auth/local/login', body))).status).toBe(401);
    }
    const blocked = await login(post('/api/auth/local/login', body));
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: 'rate_limited' });
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    // Case-insensitive match counts as same email.
    expect(
      (await login(post('/api/auth/local/login', { ...body, email: ' A@example.test ' }))).status,
    ).toBe(429);
    expect(
      (await login(post('/api/auth/local/login', { ...body, email: 'b@example.test' }))).status,
    ).toBe(401);
    expect((await login(post('/api/auth/local/login', body, '198.51.100.9'))).status).toBe(401);
  });

  it('login: broader per-IP cap blocks after 25 failures across distinct emails', async () => {
    db.user.findUnique.mockResolvedValue(null);
    const ip = '198.51.100.77';
    for (let i = 0; i < 25; i++) {
      expect(
        (
          await login(
            post('/api/auth/local/login', { email: `u${i}@example.test`, password: 'wrong' }, ip),
          )
        ).status,
      ).toBe(401);
    }
    const blocked = await login(
      post('/api/auth/local/login', { email: 'fresh@example.test', password: 'wrong' }, ip),
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('login: successful logins do not consume failure quota (E2E safety)', async () => {
    const hash = hashPassword('correct-password-123');
    db.user.findUnique.mockResolvedValue({
      id: 'u-ok',
      email: 'e2e@example.test',
      name: 'E2E',
      image: null,
      isPlatformAdmin: false,
      passwordHash: hash,
      disabledAt: null,
      totpEnabledAt: null,
      memberships: [{ organizationId: 'org-1' }],
    });
    db.membership.findFirst.mockResolvedValue({ organizationId: 'org-1' });
    db.user.update.mockResolvedValue({});
    for (let i = 0; i < 30; i++) {
      const r = await login(
        post(
          '/api/auth/local/login',
          { email: 'e2e@example.test', password: 'correct-password-123' },
          '127.0.0.1',
        ),
      );
      expect(r.status).toBe(200);
    }
  });

  it('login: the window resets after 15 minutes', async () => {
    vi.useFakeTimers();
    try {
      db.user.findUnique.mockResolvedValue(null);
      const body = { email: 'a@example.test', password: 'wrong-password' };
      for (let i = 0; i < 6; i++) await login(post('/api/auth/local/login', body));
      expect((await login(post('/api/auth/local/login', body))).status).toBe(429);
      vi.advanceTimersByTime(15 * 60_000 + 1);
      expect((await login(post('/api/auth/local/login', body))).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });

  it('registration: the 11th attempt for the same IP + email gets 429', async () => {
    db.user.count.mockResolvedValue(1); // not bootstrap
    const body = { email: 'new@example.test', password: 'long-enough-password' };
    for (let i = 0; i < 10; i++) {
      expect((await register(post('/api/auth/local/register', body))).status).toBe(403);
    }
    const blocked = await register(post('/api/auth/local/register', body));
    expect(blocked.status).toBe(429);
    expect(db.user.create).not.toHaveBeenCalled();
    expect(
      (await register(post('/api/auth/local/register', { ...body, email: 'x@example.test' })))
        .status,
    ).toBe(403);
  });
});

describe('P1-09 registration closed by default after the first admin', () => {
  const body = { email: 'new@example.test', password: 'long-enough-password' };

  it('defaults to closed when ALLOW_PUBLIC_SIGNUP is unset', () => {
    expect(isPublicSignupEnabled()).toBe(false);
  });

  it('first user (bootstrap) can register and becomes platform admin', async () => {
    db.user.count.mockResolvedValue(0);
    db.user.findUnique.mockResolvedValue(null);
    db.user.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'u1',
      email: data.email,
      name: data.name,
      image: null,
      isPlatformAdmin: data.isPlatformAdmin,
    }));
    db.membership.findFirst.mockResolvedValue({ organizationId: 'o1' });
    const res = await register(post('/api/auth/local/register', body));
    expect(res.status).toBe(200);
    expect((await res.json()).bootstrap).toBe(true);
    expect(db.user.create.mock.calls[0][0].data.isPlatformAdmin).toBe(true);
  });

  it('after the first admin, registration is refused (403 signup_closed) by default', async () => {
    db.user.count.mockResolvedValue(1);
    const res = await register(post('/api/auth/local/register', body));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('signup_closed');
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('ALLOW_PUBLIC_SIGNUP=true opens registration again', async () => {
    process.env.ALLOW_PUBLIC_SIGNUP = 'true';
    expect(isPublicSignupEnabled()).toBe(true);
    db.user.count.mockResolvedValue(1);
    db.user.findUnique.mockResolvedValue(null);
    db.user.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'u2',
      email: data.email,
      name: data.name,
      image: null,
      isPlatformAdmin: false,
    }));
    db.membership.findFirst.mockResolvedValue({ organizationId: 'o1' });
    const res = await register(post('/api/auth/local/register', body));
    expect(res.status).toBe(200);
  });
});

describe('P1-09 session cookie and session id', () => {
  it('cookie is HttpOnly, SameSite=Lax and Secure in production (not Secure only for local http dev)', async () => {
    expect(sessionOptions.cookieOptions).toMatchObject({ httpOnly: true, sameSite: 'lax' });
    vi.stubEnv('NODE_ENV', 'production');
    try {
      vi.resetModules();
      const prod = await import('@/lib/session');
      expect(prod.sessionOptions.cookieOptions).toMatchObject({
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
      });
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('login issues a new session id every time and drops the previous session contents', async () => {
    const passwordHash = hashPassword('correct-horse-battery');
    db.user.findUnique.mockResolvedValue({
      id: 'u1',
      email: 'a@example.test',
      name: 'A',
      image: null,
      isPlatformAdmin: false,
      passwordHash,
      disabledAt: null,
    });
    db.user.update.mockResolvedValue({});
    db.membership.findFirst.mockResolvedValue({ organizationId: 'o1' });

    const body = { email: 'a@example.test', password: 'correct-horse-battery' };
    expect((await login(post('/api/auth/local/login', body))).status).toBe(200);
    const first = h.sets.at(-1)!;
    expect(first.name).toBe('lexisync_session');
    expect(first.options).toMatchObject({ httpOnly: true, sameSite: 'lax' });
    const s1 = await unsealData<{ sessionId?: string; userId?: string; oauthState?: string }>(
      first.value,
      { password: SECRET },
    );
    expect(s1.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(s1.userId).toBe('u1');

    // Simulate a pre-login cookie carrying OAuth round-trip state and the old id.
    const { sealData } = await import('iron-session');
    h.jar.set(
      'lexisync_session',
      await sealData(
        { sessionId: s1.sessionId, oauthState: 'pre-login', userId: 'other' },
        { password: SECRET },
      ),
    );
    expect((await login(post('/api/auth/local/login', body))).status).toBe(200);
    const s2 = await unsealData<{ sessionId?: string; userId?: string; oauthState?: string }>(
      h.jar.get('lexisync_session')!,
      { password: SECRET },
    );
    expect(s2.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(s2.sessionId).not.toBe(s1.sessionId);
    expect(s2.oauthState).toBeUndefined();
    expect(s2.userId).toBe('u1');
    // Exactly one Set-Cookie for the session on login (no deletion cookie first).
    expect(h.sets.filter((c) => c.name === 'lexisync_session' && c.value === '')).toHaveLength(0);
  });
});

describe('P1-09 session rotation builds on P1-06 (sessionsValidAfter)', () => {
  it('a new login is stamped with issuedAt, so it stays valid after an earlier password reset', async () => {
    const passwordHash = hashPassword('correct-horse-battery');
    const resetAt = new Date(Date.now() - 60_000);
    db.user.findUnique.mockImplementation(async (args: { select?: Record<string, boolean> }) =>
      args?.select?.sessionsValidAfter
        ? { sessionsValidAfter: resetAt, memberships: [{ organizationId: 'o1' }] }
        : {
            id: 'u1',
            email: 'a@example.test',
            name: 'A',
            image: null,
            isPlatformAdmin: false,
            passwordHash,
            disabledAt: null,
          },
    );
    db.user.update.mockResolvedValue({});
    db.membership.findFirst.mockResolvedValue({ organizationId: 'o1' });
    const res = await login(
      post('/api/auth/local/login', { email: 'a@example.test', password: 'correct-horse-battery' }),
    );
    expect(res.status).toBe(200);
    const s = await unsealData<{ issuedAt?: number; sessionId?: string; isLoggedIn?: boolean }>(
      h.jar.get('lexisync_session')!,
      { password: SECRET },
    );
    expect(s.issuedAt).toBeGreaterThan(resetAt.getTime());
    expect(s.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    const { getSession } = await import('@/lib/session');
    expect((await getSession()).isLoggedIn).toBe(true);
  });
});

describe('P1-09 API keys stored hashed only', () => {
  it('new organization keys are stored as sha256$ hashes, plaintext returned once', async () => {
    db.organization.findUnique.mockResolvedValue(null);
    db.organization.create.mockImplementation(async ({ data }: { data: object }) => ({
      id: 'o1',
      ...data,
    }));
    const org = await createOrganization('Acme');
    const stored = db.organization.create.mock.calls[0][0].data;
    expect(isHashedApiKey(stored.apiKey)).toBe(true);
    expect(isHashedApiKey(stored.publicApiKey)).toBe(true);
    expect(stored.apiKey).toBe(hashApiKey(org.apiKey!));
    expect(org.apiKey).toMatch(/^sk_/);
    expect(stored.apiKey).not.toContain(org.apiKey);
    expect(stored.apiKeyPreview).toBe(`${org.apiKey!.slice(0, 6)}…${org.apiKey!.slice(-4)}`);
  });

  it('new scoped credentials are stored hashed with a preview', async () => {
    db.apiCredential.create.mockImplementation(async ({ data }: { data: object }) => ({
      id: 'c1',
      ...data,
    }));
    const row = await createScopedCredential({
      organizationId: 'o1',
      name: 'ci',
      scopes: ['read'],
    });
    const stored = db.apiCredential.create.mock.calls[0][0].data;
    expect(stored.key).toBe(hashApiKey(row.key));
    expect(isHashedApiKey(stored.key)).toBe(true);
    expect(row.key).toMatch(/^sk_/);
    expect(stored.keyPreview).toBe(`${row.key.slice(0, 6)}…${row.key.slice(-4)}`);
  });

  it('lookup hashes the presented key before querying', async () => {
    db.apiCredential.findFirst.mockResolvedValue(null);
    db.organization.findFirst.mockResolvedValue(null);
    await getOrganizationByKey('sk_presented');
    expect(db.apiCredential.findFirst.mock.calls[0][0].where).toEqual({
      key: hashApiKey('sk_presented'),
      revokedAt: null,
    });
    expect(db.organization.findFirst.mock.calls[0][0].where).toEqual({
      apiKey: hashApiKey('sk_presented'),
    });
  });
});
