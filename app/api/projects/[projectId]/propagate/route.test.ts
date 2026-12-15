import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  project: { findUniqueOrThrow: vi.fn() },
  key: { findMany: vi.fn() },
  translation: { findUnique: vi.fn() },
};
const auth = vi.fn();
const write = vi.fn();
let groups = new Map<string, string[]>();
const ALLOW = { principal: { role: 'owner' }, can: () => true, canAll: () => true };
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/revisions', () => ({ writeTranslationValue: (o: unknown) => write(o) }));
vi.mock('@/lib/duplicates', () => ({ loadDuplicateGroups: async () => groups }));

const { GET, POST } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };
const get = (q: string) => GET(new Request(`http://x/?${q}`), ctx);
const post = (b: unknown) =>
  POST(
    new Request('http://x', {
      method: 'POST',
      body: typeof b === 'string' ? b : JSON.stringify(b),
    }),
    ctx,
  );

const KEYS: Record<string, any> = {
  b: { id: 'b', identifier: 'b.save', namespace: { name: 'b' }, translations: [] },
  c: {
    id: 'c',
    identifier: 'c.save',
    namespace: { name: 'c' },
    translations: [{ value: 'Bewaren' }],
  },
  d: {
    id: 'd',
    identifier: 'd.save',
    namespace: { name: 'd' },
    translations: [{ value: 'Opslaan' }],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({
    access: ALLOW,
    organizationId: 'o1',
    actor: { userId: 'u1', email: 'a@b' },
  });
  db.project.findUniqueOrThrow.mockResolvedValue({ referenceLng: 'en' });
  groups = new Map([['a', ['a', 'b', 'c', 'd']]]);
  db.key.findMany.mockImplementation(async (q: any) => q.where.id.in.map((id: string) => KEYS[id]));
  db.translation.findUnique.mockResolvedValue({ value: 'Opslaan' });
});

describe('ED-12 propagate', () => {
  it('GET lists the other keys of the group with their value', async () => {
    const body = await (await get('keyId=a&lng=nl')).json();
    expect(body.others.map((o: any) => [o.keyId, o.value])).toEqual([
      ['b', ''],
      ['c', 'Bewaren'],
      ['d', 'Opslaan'],
    ]);
    groups = new Map();
    expect((await (await get('keyId=a&lng=nl')).json()).others).toEqual([]);
  });

  it('POST writes one revision per empty key with propagatedFrom; different ones stay unless chosen', async () => {
    const body = await (
      await post({ fromKeyId: 'a', lng: 'nl', keyIds: ['b', 'c', 'd', 'zz'] })
    ).json();
    expect(body).toEqual({
      value: 'Opslaan',
      written: ['b'],
      skippedDifferent: ['c'],
      unchanged: ['d'],
      notInGroup: ['zz'],
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith({
      projectId: 'p1',
      keyId: 'b',
      languageCode: 'nl',
      value: 'Opslaan',
      origin: 'human',
      referenceLng: 'en',
      actor: { userId: 'u1', email: 'a@b' },
      provenance: { propagatedFrom: 'a' },
    });
    write.mockClear();
    const chosen = await (
      await post({ fromKeyId: 'a', lng: 'nl', keyIds: ['b', 'c'], overwriteKeyIds: ['c'] })
    ).json();
    expect(chosen.written).toEqual(['b', 'c']);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('validation and errors', async () => {
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await get('keyId=a&lng=nl')).status).toBe(401);
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await post({})).status).toBe(401);
    expect((await get('keyId=a')).status).toBe(400);
    expect((await post('x')).status).toBe(400);
    expect((await post({ fromKeyId: 'a', lng: 'nl', keyIds: [] })).status).toBe(400);
    expect(
      (await post({ fromKeyId: 'a', lng: 'nl', keyIds: ['b'], overwriteKeyIds: [1] })).status,
    ).toBe(400);
    expect((await post({ fromKeyId: 'a', lng: 'en', keyIds: ['b'] })).status).toBe(400);
    db.translation.findUnique.mockResolvedValueOnce(null);
    expect((await post({ fromKeyId: 'a', lng: 'nl', keyIds: ['b'] })).status).toBe(400);
    db.project.findUniqueOrThrow.mockResolvedValueOnce({ referenceLng: null });
    expect((await post({ fromKeyId: 'a', lng: 'en', keyIds: ['b'] })).status).toBe(400);
    db.project.findUniqueOrThrow.mockRejectedValueOnce(new Error('db'));
    expect((await get('keyId=a&lng=nl')).status).toBe(500);
    db.project.findUniqueOrThrow.mockRejectedValueOnce(new Error('db'));
    expect((await post({ fromKeyId: 'a', lng: 'nl', keyIds: ['b'] })).status).toBe(500);
  });
});
