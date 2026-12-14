import { beforeEach, describe, expect, it, vi } from 'vitest';

const requestPasswordReset = vi.fn();
const resetPassword = vi.fn();
const adminCreateResetLink = vi.fn();
const requirePlatformAdmin = vi.fn();
vi.mock('@/lib/password-reset', () => ({
  requestPasswordReset: (...a: unknown[]) => requestPasswordReset(...a),
  resetPassword: (...a: unknown[]) => resetPassword(...a),
  adminCreateResetLink: (...a: unknown[]) => adminCreateResetLink(...a),
  appBaseUrl: () => 'https://ls.example',
}));
vi.mock('@/lib/platform-admin', () => ({ requirePlatformAdmin: () => requirePlatformAdmin() }));

const reqRoute = await import('./request/route');
const confirmRoute = await import('./confirm/route');
const adminRoute = await import('../../admin/password-reset/route');

const post = (b: unknown) =>
  new Request('http://x/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9' },
    body: typeof b === 'string' ? b : JSON.stringify(b),
  });

beforeEach(() => vi.clearAllMocks());

describe('password reset routes (P1-06)', () => {
  it('request: identical response for success, unknown email and internal failure', async () => {
    requestPasswordReset.mockResolvedValue(undefined);
    const a = await reqRoute.POST(post({ email: 'a@x.nl' }));
    const bodyA = await a.json();
    requestPasswordReset.mockRejectedValue(new Error('db down'));
    const b = await reqRoute.POST(post('not json'));
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(await b.json()).toEqual(bodyA);
    expect(requestPasswordReset.mock.calls[0][0]).toMatchObject({
      email: 'a@x.nl',
      ip: '9.9.9.9',
      baseUrl: 'https://ls.example',
    });
  });

  it('confirm: maps results to status codes', async () => {
    expect((await confirmRoute.POST(post('nope'))).status).toBe(400);
    resetPassword.mockResolvedValueOnce({ ok: false, error: 'invalid_token', status: 400 });
    expect((await confirmRoute.POST(post({ token: 'x', password: 'y' }))).status).toBe(400);
    resetPassword.mockResolvedValueOnce({ ok: true });
    const ok = await confirmRoute.POST(post({ token: 'x', password: 'longenough' }));
    expect(await ok.json()).toEqual({ ok: true });
    expect(resetPassword.mock.calls[1][0]).toMatchObject({ token: 'x', ip: '9.9.9.9' });
  });

  it('admin: only platform admins; validates userId; returns the link', async () => {
    requirePlatformAdmin.mockResolvedValueOnce(null);
    expect((await adminRoute.POST(post({ userId: 'u1' }))).status).toBe(403);
    requirePlatformAdmin.mockResolvedValue({ id: 'adm', email: 'admin@x.nl' });
    expect((await adminRoute.POST(post({}))).status).toBe(400);
    expect((await adminRoute.POST(post('bad'))).status).toBe(400);
    adminCreateResetLink.mockResolvedValueOnce({ error: 'user_not_found', status: 404 });
    expect((await adminRoute.POST(post({ userId: 'u9' }))).status).toBe(404);
    const expiresAt = new Date('2026-12-14T12:00:00Z');
    adminCreateResetLink.mockResolvedValueOnce({ url: 'https://ls.example/r', expiresAt });
    const res = await adminRoute.POST(post({ userId: 'u1' }));
    expect(await res.json()).toEqual({
      ok: true,
      url: 'https://ls.example/r',
      expiresAt: '2026-12-14T12:00:00.000Z',
    });
  });
});
