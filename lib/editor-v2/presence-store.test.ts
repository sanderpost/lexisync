import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = {
  presenceEntry: {
    upsert: vi.fn(),
    deleteMany: vi.fn(),
    findMany: vi.fn(),
  },
};
vi.mock('@/lib/prisma', () => ({ default: db }));

const { presence } = await import('./presence-store');

const entry = { userId: 'u2', name: 'Ilse', keyId: 'k1', lang: 'nl' };

beforeEach(() => {
  vi.clearAllMocks();
  db.presenceEntry.upsert.mockResolvedValue({});
  db.presenceEntry.deleteMany.mockResolvedValue({ count: 0 });
  db.presenceEntry.findMany.mockResolvedValue([]);
});
afterEach(() => {
  delete process.env.PRESENCE_STORE;
});

describe('presence store (P1-07)', () => {
  it('memory by default', async () => {
    await presence.set('p1', 'tab-a', entry, 1000);
    expect(await presence.list('p1', 1000, 'u1')).toEqual([entry]);
    await presence.set('p1', 'tab-a', null, 1000);
    expect(db.presenceEntry.upsert).not.toHaveBeenCalled();
  });

  it('postgres: upserts, clears and lists others once per user and cell', async () => {
    process.env.PRESENCE_STORE = 'postgres';
    await presence.set('pg', 'tab-a', entry, 5000);
    expect(db.presenceEntry.upsert.mock.calls[0][0]).toMatchObject({
      where: { projectId_clientId: { projectId: 'pg', clientId: 'tab-a' } },
      create: { projectId: 'pg', clientId: 'tab-a', ...entry },
    });
    await presence.set('pg', 'tab-a', null, 5000);
    expect(db.presenceEntry.deleteMany).toHaveBeenCalledWith({
      where: { projectId: 'pg', clientId: 'tab-a' },
    });
    db.presenceEntry.findMany.mockResolvedValueOnce([
      entry,
      { ...entry },
      { userId: 'u3', name: 'Bo', keyId: 'k2', lang: 'de' },
    ]);
    expect(await presence.list('pg', 5000, 'u1')).toEqual([
      entry,
      { userId: 'u3', name: 'Bo', keyId: 'k2', lang: 'de' },
    ]);
    expect(db.presenceEntry.findMany.mock.calls[0][0].where).toMatchObject({
      projectId: 'pg',
      userId: { not: 'u1' },
    });
    db.presenceEntry.findMany.mockResolvedValueOnce([]);
    expect(await presence.list('pg', 5000, null)).toEqual([]);
    expect(db.presenceEntry.findMany.mock.calls[1][0].where.userId).toBeUndefined();
  });

  it('postgres: ignores cleanup errors and falls back to memory on failure', async () => {
    process.env.PRESENCE_STORE = 'postgres';
    db.presenceEntry.deleteMany.mockRejectedValueOnce(new Error('x'));
    await presence.list('pg', 5000, null);
    await new Promise((r) => setTimeout(r, 0));

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.presenceEntry.upsert.mockRejectedValueOnce(new Error('down'));
    await presence.set('fb', 'tab-a', entry, 5000);
    db.presenceEntry.deleteMany.mockRejectedValueOnce('weird');
    await presence.set('fb', 'tab-a', null, 5000);
    db.presenceEntry.findMany.mockRejectedValueOnce(new Error('down'));
    expect(await presence.list('fb', 5000, null)).toEqual([]);
    expect(spy).toHaveBeenCalledTimes(3);
    spy.mockRestore();
  });
});
