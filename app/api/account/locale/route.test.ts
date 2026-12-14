import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = { user: { update: vi.fn() } };
let session: { isLoggedIn: boolean; userId?: string } = { isLoggedIn: true, userId: 'u1' };
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({ getSession: async () => session }));

const { PUT } = await import('./route');
const put = (body: unknown) =>
  PUT(
    new Request('http://x/api/account/locale', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  session = { isLoggedIn: true, userId: 'u1' };
  db.user.update.mockResolvedValue({});
});

describe('PUT /api/account/locale (User.locale)', () => {
  it('stores a supported locale for the signed-in user', async () => {
    const res = await put({ locale: 'nl' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, locale: 'nl' });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { locale: 'nl' } });
  });

  it('rejects anonymous requests', async () => {
    session = { isLoggedIn: false };
    const res = await put({ locale: 'nl' });
    expect(res.status).toBe(401);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('rejects unsupported or missing locales', async () => {
    for (const body of [{ locale: 'de' }, { locale: 42 }, {}, 'not json']) {
      const res = await put(body);
      expect(res.status).toBe(400);
    }
    expect(db.user.update).not.toHaveBeenCalled();
  });
});
