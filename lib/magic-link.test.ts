import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const tokens: Array<{
    id: string;
    userId: string;
    email: string;
    tokenHash: string;
    expiresAt: Date;
    consumedAt: Date | null;
    createdIp?: string;
  }> = [];
  const users = new Map<
    string,
    {
      id: string;
      email: string;
      name: string | null;
      image: string | null;
      locale: string | null;
      isPlatformAdmin: boolean;
      disabledAt: Date | null;
      totpEnabledAt: Date | null;
    }
  >();
  const orgs = new Map<string, { id: string; requireTwoFactor: boolean }>();
  const memberships = new Map<string, string>(); // userId -> orgId
  const sentMails: Array<{ to: string; subject: string; text: string }> = [];
  const audits: Array<{ action: string; meta?: unknown; actorEmail?: string | null }> = [];
  const sessionStarts: unknown[] = [];
  const totpChallenges: unknown[] = [];
  let smtpConfigured = true;

  return {
    tokens,
    users,
    orgs,
    memberships,
    sentMails,
    audits,
    sessionStarts,
    totpChallenges,
    get smtpConfigured() {
      return smtpConfigured;
    },
    set smtpConfigured(v: boolean) {
      smtpConfigured = v;
    },
  };
});

vi.mock('@/lib/prisma', () => ({
  default: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        for (const u of h.users.values()) {
          if ((where.id && u.id === where.id) || (where.email && u.email === where.email)) return u;
        }
        return null;
      }),
      update: vi.fn(async () => ({})),
    },
    organization: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) => h.orgs.get(where.id) ?? null,
      ),
    },
    membership: {
      findFirst: vi.fn(async ({ where }: { where: { userId: string } }) => {
        const orgId = h.memberships.get(where.userId);
        return orgId ? { organizationId: orgId } : null;
      }),
      create: vi.fn(async ({ data }: { data: { userId: string; organizationId: string } }) => {
        h.memberships.set(data.userId, data.organizationId);
        return data;
      }),
    },
    magicLinkToken: {
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: {
            OR?: Array<{ userId?: string; email?: string }>;
            tokenHash?: string;
            consumedAt?: null;
            expiresAt?: { gt: Date };
          };
          data: { consumedAt: Date };
        }) => {
          let count = 0;
          for (const t of h.tokens) {
            if (where.consumedAt === null && t.consumedAt !== null) continue;
            if (where.tokenHash && t.tokenHash !== where.tokenHash) continue;
            if (where.expiresAt?.gt && !(t.expiresAt > where.expiresAt.gt)) continue;
            if (where.OR) {
              const matched = where.OR.some(
                (cond) =>
                  (cond.userId && t.userId === cond.userId) ||
                  (cond.email && t.email === cond.email),
              );
              if (!matched) continue;
            }
            t.consumedAt = data.consumedAt;
            count++;
          }
          return { count };
        },
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            userId: string;
            email: string;
            tokenHash: string;
            expiresAt: Date;
            createdIp?: string;
          };
        }) => {
          const row = { id: `ml-${h.tokens.length + 1}`, consumedAt: null, ...data };
          h.tokens.push(row);
          return row;
        },
      ),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        const row = h.tokens.find((t) => t.tokenHash === where.tokenHash);
        if (!row) return null;
        return { ...row, user: h.users.get(row.userId) ?? null };
      }),
    },
  },
}));

vi.mock('@/lib/smtp', () => ({
  isSmtpConfigured: () => h.smtpConfigured,
  isSmtpConfiguredAsync: async () => h.smtpConfigured,
  sendMail: vi.fn(async (opts: { to: string; subject: string; text: string }) => {
    h.sentMails.push(opts);
  }),
}));

vi.mock('@/lib/audit-log', () => ({
  writeAuditLog: vi.fn(
    async (opts: { action: string; meta?: unknown; actorEmail?: string | null }) => {
      h.audits.push(opts);
      return null;
    },
  ),
  recordLoginEvent: vi.fn(async () => {}),
}));

vi.mock('@/lib/session', () => ({
  startLoginSession: vi.fn(async (identity: unknown) => {
    h.sessionStarts.push(identity);
  }),
  startTotpChallenge: vi.fn(async (identity: unknown) => {
    h.totpChallenges.push(identity);
  }),
}));

vi.mock('@/lib/auth', () => ({
  createOrganization: vi.fn(async () => ({ id: 'org-new' })),
}));

import {
  MAGIC_LINK_TTL_MS,
  createMagicLinkToken,
  hashMagicLinkToken,
  verifyMagicLinkToken,
} from '@/lib/magic-link';
import { POST as requestRoute } from '@/app/api/auth/magic-link/request/route';
import { POST as verifyRoute } from '@/app/api/auth/magic-link/verify/route';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

function postJson(path: string, body: unknown, ip = '203.0.113.10') {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  });
}

let prevLocalAuth: string | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  __resetRateLimitForTests();
  h.tokens.length = 0;
  h.users.clear();
  h.orgs.clear();
  h.memberships.clear();
  h.sentMails.length = 0;
  h.audits.length = 0;
  h.sessionStarts.length = 0;
  h.totpChallenges.length = 0;
  h.smtpConfigured = true;
  prevLocalAuth = process.env.LOCAL_AUTH;
  process.env.LOCAL_AUTH = 'true';

  h.orgs.set('org-1', { id: 'org-1', requireTwoFactor: false });
  h.users.set('u-1', {
    id: 'u-1',
    email: 'alice@example.com',
    name: 'Alice',
    image: null,
    locale: 'en',
    isPlatformAdmin: false,
    disabledAt: null,
    totpEnabledAt: null,
  });
  h.memberships.set('u-1', 'org-1');
});

afterEach(() => {
  vi.useRealTimers();
  if (prevLocalAuth === undefined) delete process.env.LOCAL_AUTH;
  else process.env.LOCAL_AUTH = prevLocalAuth;
});

describe('AUTH-01 hardened magic-link login', () => {
  it('stores only SHA-256 hash, enforces 5m TTL, and invalidates earlier unused tokens', async () => {
    const t0 = new Date('2026-12-21T10:00:00Z');
    const first = await createMagicLinkToken({
      userId: 'u-1',
      email: 'alice@example.com',
      now: t0,
    });
    expect(first.token.length).toBeGreaterThanOrEqual(40);
    expect(first.expiresAt.getTime() - t0.getTime()).toBe(MAGIC_LINK_TTL_MS);
    expect(MAGIC_LINK_TTL_MS).toBe(5 * 60 * 1000);
    expect(h.tokens[0].tokenHash).toBe(hashMagicLinkToken(first.token));
    expect(h.tokens[0].tokenHash).not.toBe(first.token);

    // Creating a second token invalidates the first.
    const t1 = new Date('2026-12-21T10:01:00Z');
    const second = await createMagicLinkToken({
      userId: 'u-1',
      email: 'alice@example.com',
      now: t1,
    });
    expect(h.tokens[0].consumedAt).toEqual(t1);
    expect(h.tokens[1].consumedAt).toBeNull();

    // First token is rejected, second succeeds once and then fails on replay.
    const bad = await verifyMagicLinkToken({
      token: first.token,
      now: new Date('2026-12-21T10:02:00Z'),
    });
    expect(bad.ok).toBe(false);

    const ok = await verifyMagicLinkToken({
      token: second.token,
      now: new Date('2026-12-21T10:02:00Z'),
    });
    expect(ok.ok).toBe(true);

    const replay = await verifyMagicLinkToken({
      token: second.token,
      now: new Date('2026-12-21T10:02:30Z'),
    });
    expect(replay.ok).toBe(false);
  });

  it('rejects expired tokens (> 5 minutes)', async () => {
    const t0 = new Date('2026-12-21T10:00:00Z');
    const { token } = await createMagicLinkToken({
      userId: 'u-1',
      email: 'alice@example.com',
      now: t0,
    });
    const expired = await verifyMagicLinkToken({
      token,
      now: new Date(t0.getTime() + MAGIC_LINK_TTL_MS + 1),
    });
    expect(expired.ok).toBe(false);
    expect(h.audits.some((a) => a.action === 'auth.magic_link.failure')).toBe(true);
  });

  it('returns uniform response for known and unknown emails (no user enumeration) and logs audit events', async () => {
    const r1 = await requestRoute(
      postJson('/api/auth/magic-link/request', { email: 'alice@example.com' }, '198.51.100.1'),
    );
    const r2 = await requestRoute(
      postJson('/api/auth/magic-link/request', { email: 'ghost@example.com' }, '198.51.100.2'),
    );

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(await r1.json()).toEqual(await r2.json());
    expect(h.sentMails).toHaveLength(1);
    expect(h.sentMails[0].to).toBe('alice@example.com');
    expect(h.sentMails[0].text).toContain('/login/magic?token=');
    expect(h.audits.filter((a) => a.action === 'auth.magic_link.requested')).toHaveLength(2);
  });

  it('is 2FA-aware: users with TOTP enabled transition into TOTP challenge instead of starting session', async () => {
    h.users.set('u-2fa', {
      id: 'u-2fa',
      email: 'totp@example.com',
      name: 'Bob',
      image: null,
      locale: 'en',
      isPlatformAdmin: false,
      disabledAt: null,
      totpEnabledAt: new Date('2026-12-01T00:00:00Z'),
    });
    h.memberships.set('u-2fa', 'org-1');

    const { token } = await createMagicLinkToken({ userId: 'u-2fa', email: 'totp@example.com' });
    const res = await verifyRoute(postJson('/api/auth/magic-link/verify', { token }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, totpRequired: true });
    expect(h.sessionStarts).toHaveLength(0);
    expect(h.totpChallenges).toHaveLength(1);
    expect(h.totpChallenges[0]).toEqual(
      expect.objectContaining({ userId: 'u-2fa', provider: 'magic_link' }),
    );
  });

  it('redirects to 2FA setup when org requires 2FA and user has not enabled TOTP yet', async () => {
    h.orgs.set('org-1', { id: 'org-1', requireTwoFactor: true });
    const { token } = await createMagicLinkToken({ userId: 'u-1', email: 'alice@example.com' });
    const res = await verifyRoute(postJson('/api/auth/magic-link/verify', { token }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, returnTo: '/settings#two-factor' });
    expect(h.sessionStarts).toHaveLength(1);
    expect(h.audits.some((a) => a.action === 'auth.magic_link.success')).toBe(true);
  });

  it('enforces magic-link request rate limits: 60s cooldown, 3/15m per email, and 15/15m per IP', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T10:00:00Z'));

    // 1st succeeds, immediate 2nd hits 60s cooldown (even for unknown email -> no enumeration).
    const r1 = await requestRoute(
      postJson('/api/auth/magic-link/request', { email: 'unknown@example.com' }, '198.51.100.5'),
    );
    expect(r1.status).toBe(200);
    const r2 = await requestRoute(
      postJson('/api/auth/magic-link/request', { email: 'UNKNOWN@example.com' }, '198.51.100.6'),
    );
    expect(r2.status).toBe(429);
    expect(Number(r2.headers.get('Retry-After'))).toBeGreaterThan(0);

    // Advance past 60s cooldown twice more -> 2nd and 3rd succeed; 4th hits 3/15m per email cap.
    vi.advanceTimersByTime(61_000);
    expect(
      (
        await requestRoute(
          postJson(
            '/api/auth/magic-link/request',
            { email: 'unknown@example.com' },
            '198.51.100.7',
          ),
        )
      ).status,
    ).toBe(200);

    vi.advanceTimersByTime(61_000);
    expect(
      (
        await requestRoute(
          postJson(
            '/api/auth/magic-link/request',
            { email: 'unknown@example.com' },
            '198.51.100.8',
          ),
        )
      ).status,
    ).toBe(200);

    vi.advanceTimersByTime(61_000);
    const r4 = await requestRoute(
      postJson('/api/auth/magic-link/request', { email: 'unknown@example.com' }, '198.51.100.9'),
    );
    expect(r4.status).toBe(429);
    expect(Number(r4.headers.get('Retry-After'))).toBeGreaterThan(0);

    // Per-IP cap: 15 distinct emails from same IP succeed, 16th gets 429.
    for (let i = 0; i < 15; i++) {
      const r = await requestRoute(
        postJson(
          '/api/auth/magic-link/request',
          { email: `user${i}@example.com` },
          '198.51.100.50',
        ),
      );
      expect(r.status).toBe(200);
    }
    const r16 = await requestRoute(
      postJson('/api/auth/magic-link/request', { email: 'user15@example.com' }, '198.51.100.50'),
    );
    expect(r16.status).toBe(429);
  });

  it('enforces per-IP rate limit on magic-link verify (20/15m)', async () => {
    for (let i = 0; i < 20; i++) {
      const r = await verifyRoute(
        postJson('/api/auth/magic-link/verify', { token: `bad-token-${i}` }, '198.51.100.99'),
      );
      expect(r.status).toBe(401);
    }
    const r21 = await verifyRoute(
      postJson('/api/auth/magic-link/verify', { token: 'bad-token-20' }, '198.51.100.99'),
    );
    expect(r21.status).toBe(429);
    expect(Number(r21.headers.get('Retry-After'))).toBeGreaterThan(0);
  });
});
