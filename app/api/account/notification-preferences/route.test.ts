import { beforeEach, describe, expect, it, vi } from 'vitest';

let session: { isLoggedIn: boolean; userId?: string } = { isLoggedIn: true, userId: 'u1' };
const svc = vi.hoisted(() => ({ loadPreferences: vi.fn(), setPreference: vi.fn() }));
const mail = vi.hoisted(() => ({ configured: true }));
vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/session', () => ({ getSession: async () => session }));
vi.mock('@/lib/smtp', () => ({
  isSmtpConfigured: () => mail.configured,
  isSmtpConfiguredAsync: async () => mail.configured,
}));
vi.mock('@/lib/notifications', async () => {
  const real = await vi.importActual<typeof import('@/lib/notifications')>('@/lib/notifications');
  return { ...real, loadPreferences: svc.loadPreferences, setPreference: svc.setPreference };
});

const { GET, PUT } = await import('./route');
const put = (body: unknown) =>
  PUT(
    new Request('http://x/api/account/notification-preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  session = { isLoggedIn: true, userId: 'u1' };
  mail.configured = true;
  svc.loadPreferences.mockResolvedValue({ mention: { in_app: true, email: false } });
  svc.setPreference.mockResolvedValue(undefined);
});

describe('GET /api/account/notification-preferences', () => {
  it('returns the matrix of the signed-in user and whether email is set up', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      preferences: { mention: { in_app: true, email: false } },
      smtp: true,
    });
    expect(svc.loadPreferences).toHaveBeenCalledWith('u1');
    mail.configured = false;
    expect((await (await GET()).json()).smtp).toBe(false);
  });

  it('needs a signed-in user', async () => {
    session = { isLoggedIn: false };
    expect((await GET()).status).toBe(401);
    expect(svc.loadPreferences).not.toHaveBeenCalled();
  });
});

describe('PUT /api/account/notification-preferences', () => {
  it('saves one type and channel for the signed-in user', async () => {
    const res = await put({ type: 'job_done', channel: 'email', enabled: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      type: 'job_done',
      channel: 'email',
      enabled: false,
    });
    expect(svc.setPreference).toHaveBeenCalledWith('u1', 'job_done', 'email', false);
  });

  it('rejects anonymous requests and unknown types, channels or values', async () => {
    for (const body of [
      {},
      'not json',
      { type: 'nope', channel: 'email', enabled: true },
      { type: 'mention', channel: 'sms', enabled: true },
      { type: 'mention', channel: 'email', enabled: 'yes' },
      { type: 'mention', channel: 'email' },
    ]) {
      expect((await put(body)).status, JSON.stringify(body)).toBe(400);
    }
    session = { isLoggedIn: false };
    expect((await put({ type: 'mention', channel: 'email', enabled: true })).status).toBe(401);
    expect(svc.setPreference).not.toHaveBeenCalled();
  });
});
