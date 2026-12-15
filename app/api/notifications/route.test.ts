import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = { user: { findUnique: vi.fn() } };
let session: { isLoggedIn: boolean; userId?: string; organizationId?: string } = {
  isLoggedIn: true,
  userId: 'u1',
  organizationId: 'o1',
};
const svc = vi.hoisted(() => ({
  listNotifications: vi.fn(),
  markNotificationsRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({ getSession: async () => session }));
vi.mock('@/lib/notifications', () => svc);

const { GET, POST } = await import('./route');
const get = (headers: Record<string, string> = {}) =>
  GET(new Request('http://x/api/notifications', { headers }));
const post = (body: unknown) =>
  POST(
    new Request('http://x/api/notifications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  session = { isLoggedIn: true, userId: 'u1', organizationId: 'o1' };
  db.user.findUnique.mockResolvedValue({ locale: null });
  svc.listNotifications.mockResolvedValue({ items: [], unread: 0 });
  svc.markNotificationsRead.mockResolvedValue(1);
  svc.markAllNotificationsRead.mockResolvedValue(3);
});

describe('GET /api/notifications', () => {
  it("lists the user's notifications in the current organization, not cached", async () => {
    svc.listNotifications.mockResolvedValue({ items: [{ id: 'n1' }], unread: 1 });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ items: [{ id: 'n1' }], unread: 1 });
    expect(svc.listNotifications).toHaveBeenCalledWith('u1', 'o1', 'en');
  });

  it('uses the stored user language, then the cookie, then Accept-Language', async () => {
    db.user.findUnique.mockResolvedValue({ locale: 'nl' });
    await get({ 'accept-language': 'en' });
    expect(svc.listNotifications).toHaveBeenLastCalledWith('u1', 'o1', 'nl');
    db.user.findUnique.mockResolvedValue(null);
    await get({ 'accept-language': 'nl-NL,nl;q=0.9' });
    expect(svc.listNotifications).toHaveBeenLastCalledWith('u1', 'o1', 'nl');
  });

  it('is for signed-in users with an organization only', async () => {
    for (const s of [{ isLoggedIn: false }, { isLoggedIn: true, userId: 'u1' }]) {
      session = s;
      expect((await get()).status).toBe(401);
    }
    expect(svc.listNotifications).not.toHaveBeenCalled();
  });
});

describe('POST /api/notifications', () => {
  it('marks the given ids, or everything, as read for the signed-in user', async () => {
    let res = await post({ action: 'read', ids: ['a', 'b'] });
    expect(await res.json()).toEqual({ ok: true, updated: 1 });
    expect(svc.markNotificationsRead).toHaveBeenCalledWith('u1', ['a', 'b']);
    res = await post({ action: 'read_all' });
    expect(await res.json()).toEqual({ ok: true, updated: 3 });
    expect(svc.markAllNotificationsRead).toHaveBeenCalledWith('u1', 'o1');
  });

  it('rejects anonymous and malformed requests', async () => {
    for (const body of [
      {},
      'not json',
      { action: 'read' },
      { action: 'read', ids: [] },
      { action: 'read', ids: [1] },
      { action: 'read', ids: [''] },
      { action: 'read', ids: ['x'.repeat(65)] },
      { action: 'read', ids: Array.from({ length: 101 }, (_, i) => 'id' + i) },
      { action: 'delete_everything' },
    ]) {
      expect((await post(body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
    }
    session = { isLoggedIn: false };
    expect((await post({ action: 'read_all' })).status).toBe(401);
    expect(svc.markNotificationsRead).not.toHaveBeenCalled();
    expect(svc.markAllNotificationsRead).not.toHaveBeenCalled();
  });
});
