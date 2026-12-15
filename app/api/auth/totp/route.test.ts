import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

const challenge = {
  userId: 'u1',
  email: 'a@b.nl',
  name: 'A',
  image: undefined as string | undefined,
  organizationId: 'o1',
  returnTo: '/projects/9',
  provider: 'google',
};
let pending: typeof challenge | null = challenge;

const session = vi.hoisted(() => ({
  readTotpChallenge: vi.fn(),
  startLoginSession: vi.fn(),
}));
const factor = vi.hoisted(() => ({ consumeTotpFactor: vi.fn() }));
const audit = vi.hoisted(() => ({ recordLoginEvent: vi.fn() }));
const db = vi.hoisted(() => ({ user: { update: vi.fn() } }));
vi.mock('@/lib/session', () => session);
vi.mock('@/lib/totp-account', () => factor);
vi.mock('@/lib/audit-log', () => audit);
vi.mock('@/lib/prisma', () => ({ default: db }));

const { POST } = await import('./route');

function post(code: unknown, raw = false) {
  return POST(
    new Request('http://localhost/api/auth/totp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: raw ? String(code) : JSON.stringify({ code }),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  __resetRateLimitForTests();
  pending = { ...challenge };
  session.readTotpChallenge.mockImplementation(async () => pending);
  factor.consumeTotpFactor.mockResolvedValue('totp');
  db.user.update.mockResolvedValue({});
});

describe('POST /api/auth/totp', () => {
  it('opens the session only after a valid code and returns the stored path', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await post('123456');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, returnTo: '/projects/9' });
    expect(session.startLoginSession).toHaveBeenCalledWith({
      userId: 'u1',
      email: 'a@b.nl',
      name: 'A',
      image: undefined,
      organizationId: 'o1',
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { lastLoginAt: expect.any(Date) },
    });
    expect(audit.recordLoginEvent).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, provider: 'google', userId: 'u1' }),
    );
    const dumped =
      JSON.stringify(audit.recordLoginEvent.mock.calls) + log.mock.calls + error.mock.calls;
    expect(dumped).not.toContain('123456');
    log.mockRestore();
    error.mockRestore();
  });

  it('rejects a missing challenge, an empty code and a wrong code without logging it', async () => {
    pending = null;
    expect((await post('123456')).status).toBe(401);
    expect(factor.consumeTotpFactor).not.toHaveBeenCalled();

    pending = { ...challenge };
    expect((await post('   ')).status).toBe(400);
    expect((await post('not json', true)).status).toBe(400);
    expect(factor.consumeTotpFactor).not.toHaveBeenCalled();

    factor.consumeTotpFactor.mockResolvedValue(null);
    const bad = await post('000000');
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ error: 'invalid_code' });
    expect(session.startLoginSession).not.toHaveBeenCalled();
    expect(audit.recordLoginEvent).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, provider: 'google' }),
    );
    expect(JSON.stringify(audit.recordLoginEvent.mock.calls)).not.toContain('000000');
  });

  it('rate-limits code attempts', async () => {
    factor.consumeTotpFactor.mockResolvedValue(null);
    for (let i = 0; i < 5; i++) expect((await post('11111' + i)).status).toBe(401);
    const blocked = await post('999999');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toMatch(/^\d+$/);
    expect(factor.consumeTotpFactor).toHaveBeenCalledTimes(5);
  });
});
