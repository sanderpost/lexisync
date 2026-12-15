import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = { translation: { findMany: vi.fn() }, user: { findUnique: vi.fn() } };
const auth = vi.fn();
const ALLOW = { principal: { role: 'owner' }, can: () => true, canAll: () => true };
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));

const { GET } = await import('./route');
const { presence } = await import('@/lib/editor-v2/presence-store');
const get = (qs: string) => GET(new Request(`http://x/api/catalog/changes?${qs}`));

const T0 = new Date('2026-12-06T13:00:00.000Z').getTime();
const row = (id: string, ms: number, o: Record<string, unknown> = {}) => ({
  id,
  keyId: 'k1',
  languageCode: 'nl',
  value: 'Hallo',
  origin: 'human',
  stale: false,
  reviewStatus: 'unreviewed',
  contentStatus: 'active',
  currentRevisionId: 'r1',
  basedOnSourceRevisionId: null,
  updatedAt: new Date(T0 + ms),
  ...o,
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0 + 60_000);
  auth.mockResolvedValue({
    access: ALLOW,
    actor: { userId: 'u1', email: 'me@x.nl' },
  });
  db.translation.findMany.mockResolvedValue([]);
  db.user.findUnique.mockResolvedValue({ name: 'Sander' });
  await presence.set('p1', 'tab-me', null, 0);
  await presence.set('p1', 'tab-ilse', null, 0);
});

describe('GET /api/catalog/changes (ED-19)', () => {
  it('validation and auth', async () => {
    expect((await get('')).status).toBe(400);
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await get('projectId=p1')).status).toBe(401);
  });

  it('first poll looks back a minute; returns changes oldest first with a cursor', async () => {
    db.translation.findMany.mockResolvedValueOnce([
      row('t1', 10_000),
      row('t2', 20_000, { value: 'Hoi', stale: true }),
    ]);
    const body = await (await get('projectId=p1')).json();
    const q = db.translation.findMany.mock.calls[0][0];
    expect(q.where.key).toEqual({ namespace: { projectId: 'p1' } });
    expect(q.where.updatedAt).toEqual({ lte: new Date(T0 + 58_000) });
    expect(q.where.OR).toEqual([
      { updatedAt: { gt: new Date(T0) } },
      { updatedAt: new Date(T0), id: { gt: '' } },
    ]);
    expect(q.orderBy).toEqual([{ updatedAt: 'asc' }, { id: 'asc' }]);
    expect(q.take).toBe(501);
    expect(body.changes).toEqual([
      {
        keyId: 'k1',
        lang: 'nl',
        value: 'Hallo',
        meta: {
          origin: 'human',
          stale: false,
          reviewStatus: 'unreviewed',
          contentStatus: 'active',
          currentRevisionId: 'r1',
          basedOnSourceRevisionId: null,
        },
      },
      expect.objectContaining({ value: 'Hoi', meta: expect.objectContaining({ stale: true }) }),
    ]);
    expect(body.cursor).toBe('2026-12-06T13:00:20.000Z|t2');
    expect(body.more).toBe(false);
    expect(body.presence).toEqual([]);
  });

  it('continues from the cursor; pages of 500; nothing new moves the cursor to the settle line', async () => {
    db.translation.findMany.mockResolvedValueOnce(
      Array.from({ length: 501 }, (_, i) => row(`t${String(i).padStart(3, '0')}`, 30_000)),
    );
    let body = await (await get('projectId=p1&since=2026-12-06T13:00:20.000Z|t2')).json();
    expect(db.translation.findMany.mock.calls[0][0].where.OR).toEqual([
      { updatedAt: { gt: new Date(T0 + 20_000) } },
      { updatedAt: new Date(T0 + 20_000), id: { gt: 't2' } },
    ]);
    expect(body.changes).toHaveLength(500);
    expect(body.more).toBe(true);
    expect(body.cursor).toBe('2026-12-06T13:00:30.000Z|t499');

    body = await (await get('projectId=p1&since=2026-12-06T13:00:30.000Z|t499')).json();
    expect(body.cursor).toBe('2026-12-06T13:00:58.000Z|');
    // A cursor already at the settle line stays.
    body = await (await get('projectId=p1&since=2026-12-06T13:00:59.000Z|t5')).json();
    expect(body.cursor).toBe('2026-12-06T13:00:59.000Z|t5');
  });

  it('records presence per tab and returns the others', async () => {
    auth.mockResolvedValueOnce({ actor: { userId: 'u2', email: 'ilse@x.nl' } });
    db.user.findUnique.mockResolvedValueOnce({ name: null });
    await get('projectId=p1&client=tab-ilse&editing=k1:nl');
    expect(db.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'u2' },
      select: { name: true },
    });
    let body = await (await get('projectId=p1&client=tab-me&editing=k2:de')).json();
    expect(body.presence).toEqual([{ userId: 'u2', name: 'ilse@x.nl', keyId: 'k1', lang: 'nl' }]);

    // Ilse stops editing: gone at once (no user lookup needed).
    auth.mockResolvedValueOnce({ actor: { userId: 'u2', email: 'ilse@x.nl' } });
    await get('projectId=p1&client=tab-ilse');
    expect(db.user.findUnique).toHaveBeenCalledTimes(2);
    body = await (await get('projectId=p1&client=tab-me')).json();
    expect(body.presence).toEqual([]);

    // No client id or no user: nothing recorded; a missing name falls back to "?".
    auth.mockResolvedValueOnce({ actor: { userId: null, email: null } });
    await get('projectId=p1&client=tab-anon&editing=k1:nl');
    auth.mockResolvedValueOnce({ actor: { userId: 'u3', email: null } });
    db.user.findUnique.mockResolvedValueOnce(null);
    await get('projectId=p1&client=tab-x&editing=k3:nl');
    body = await (await get('projectId=p1&client=tab-me')).json();
    expect(body.presence).toEqual([{ userId: 'u3', name: '?', keyId: 'k3', lang: 'nl' }]);
    await presence.set('p1', 'tab-x', null, 0);
    expect(await presence.list('p1', Date.now(), null)).toEqual([]);
  });
});
