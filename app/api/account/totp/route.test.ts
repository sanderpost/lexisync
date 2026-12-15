import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

let session: { isLoggedIn: boolean; userId?: string; email?: string } = {
  isLoggedIn: true,
  userId: 'u1',
  email: 'a@b.nl',
};
const svc = vi.hoisted(() => ({
  totpStatus: vi.fn(),
  beginTotpSetup: vi.fn(),
  confirmTotpSetup: vi.fn(),
  disableTotp: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/session', () => ({ getSession: async () => session }));
vi.mock('@/lib/totp-account', () => svc);

const { GET, POST } = await import('./route');

const post = (body: unknown, userId = 'u1') => {
  session = { ...session, userId };
  return POST(
    new Request('http://x/api/account/totp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetRateLimitForTests();
  session = { isLoggedIn: true, userId: 'u1', email: 'a@b.nl' };
  svc.totpStatus.mockResolvedValue({ enabled: false });
  svc.beginTotpSetup.mockResolvedValue({
    secret: 'SECRETVALUE',
    otpauth: 'otpauth://x',
    qrSvg: '<svg>',
  });
  svc.confirmTotpSetup.mockResolvedValue({ recoveryCodes: ['AAAAA-BBBBB'] });
  svc.disableTotp.mockResolvedValue({ ok: true });
});

describe('GET/POST /api/account/totp', () => {
  it('tells a signed-in user whether 2FA is on, and nothing else', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ enabled: false });
    session = { isLoggedIn: false };
    expect((await GET()).status).toBe(401);
  });

  it('starts setup and confirms, without logging the secret or the code', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const setup = await post({ action: 'setup' });
    expect(setup.status).toBe(200);
    expect(await setup.json()).toMatchObject({ secret: 'SECRETVALUE' });
    expect(svc.beginTotpSetup).toHaveBeenCalledWith('u1', 'a@b.nl');

    session = { isLoggedIn: true, userId: 'u1' };
    const again = await post({ action: 'setup' });
    expect(svc.beginTotpSetup).toHaveBeenLastCalledWith('u1', 'user');

    const confirmed = await post({ action: 'confirm', code: '123456' });
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({ recoveryCodes: ['AAAAA-BBBBB'] });
    expect(svc.confirmTotpSetup).toHaveBeenCalledWith('u1', '123456');

    const dumped = [...error.mock.calls, ...log.mock.calls].flat().join(' ');
    expect(dumped).not.toContain('SECRETVALUE');
    expect(dumped).not.toContain('123456');
    error.mockRestore();
    log.mockRestore();
    expect(again.status).toBe(200);
  });

  it('refuses anonymous, broken and unknown requests, and a bad code', async () => {
    session = { isLoggedIn: false };
    expect((await post({ action: 'setup' })).status).toBe(401);
    session = { isLoggedIn: true, userId: 'u1', email: 'a@b.nl' };
    expect((await post('not json')).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect((await post({ action: 'nope' })).status).toBe(400);
    expect((await post({ action: 'confirm' })).status).toBe(400);
    expect((await post({ action: 'confirm', code: '   ' })).status).toBe(400);
    expect(svc.confirmTotpSetup).not.toHaveBeenCalled();

    svc.beginTotpSetup.mockResolvedValueOnce({ error: 'already_enabled' });
    expect((await post({ action: 'setup' })).status).toBe(409);
    svc.beginTotpSetup.mockResolvedValueOnce({ error: 'unauthorized' });
    expect((await post({ action: 'setup' })).status).toBe(401);

    svc.confirmTotpSetup.mockResolvedValueOnce({ error: 'invalid_code' });
    expect((await post({ action: 'confirm', code: '000000' })).status).toBe(400);
    svc.disableTotp.mockResolvedValueOnce({ error: 'invalid_code' });
    const off = await post({ action: 'disable', code: '000000' });
    expect(off.status).toBe(400);
    svc.disableTotp.mockResolvedValueOnce({ ok: true });
    expect((await post({ action: 'disable', code: '123456' })).status).toBe(200);
  });

  it('rate-limits code attempts and leaves a different user alone', async () => {
    svc.confirmTotpSetup.mockResolvedValue({ error: 'invalid_code' });
    for (let i = 0; i < 5; i++) {
      expect((await post({ action: 'confirm', code: '00000' + i })).status).toBe(400);
    }
    const blocked = await post({ action: 'confirm', code: '999999' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toMatch(/^\d+$/);
    expect(await blocked.json()).toEqual({ error: 'rate_limited' });
    expect(svc.confirmTotpSetup).toHaveBeenCalledTimes(5);

    const other = await post({ action: 'confirm', code: '111111' }, 'u2');
    expect(other.status).toBe(400);
    expect(svc.confirmTotpSetup).toHaveBeenCalledTimes(6);
  });
});
