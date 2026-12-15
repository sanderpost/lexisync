/**
 * ED-8 integration: PATCH /api/catalog + the real writeTranslationValue over
 * an in-memory store. Two sessions edit the same cell; the second save gets
 * 409 and nothing is overwritten. Clients without baseRevisionId behave as
 * before. Undo writes the previous value as a new human revision.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;
const store = {
  translations: [] as Row[],
  revisions: [] as Row[],
  keys: [{ id: 'k1', namespaceId: 'ns1', identifier: 'hello' }] as Row[],
  locks: 0,
};
let seq = 0;
const id = (p: string) => `${p}${++seq}`;
let actor = { userId: 'u1', email: 'anna@example.com' };

const findT = (where: any) =>
  where.id
    ? store.translations.find((t) => t.id === where.id)
    : store.translations.find(
        (t) =>
          t.keyId === where.keyId_languageCode.keyId &&
          t.languageCode === where.keyId_languageCode.languageCode,
      );

const db: any = {
  membership: { findUnique: async () => ({ role: 'owner', languages: [] }) },
  $transaction: async (fn: any) => fn(db),
  $queryRaw: async () => {
    store.locks++;
    return [];
  },
  project: { findFirst: async () => ({ id: 'p1', referenceLng: 'en' }) },
  projectLanguage: { upsert: async () => ({}), findUnique: async () => null },
  namespace: { findFirst: async () => ({ id: 'ns1' }) },
  key: { findFirst: async () => store.keys[0] },
  sourceRevision: { findFirst: async () => null },
  qualityIssue: { updateMany: async () => ({ count: 0 }) },
  translation: {
    findUnique: async ({ where }: any) => findT(where) ?? null,
    findUniqueOrThrow: async ({ where }: any) => findT(where),
    create: async ({ data }: any) => {
      if (
        store.translations.some(
          (t) => t.keyId === data.keyId && t.languageCode === data.languageCode,
        )
      ) {
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      }
      const t = { id: id('t'), currentRevisionId: null, ...data };
      store.translations.push(t);
      return t;
    },
    update: async ({ where, data }: any) => Object.assign(findT(where)!, data),
  },
  translationRevision: {
    findFirst: async ({ where }: any) =>
      store.revisions
        .filter((r) => r.keyId === where.keyId && r.languageCode === where.languageCode)
        .sort((a, b) => b.revision - a.revision)[0] ?? null,
    findUnique: async ({ where }: any) => {
      const r = store.revisions.find((x) => x.id === where.id);
      return r ? { actorEmail: r.actorEmail, createdAt: r.createdAt } : null;
    },
    create: async ({ data }: any) => {
      const r = { id: id('r'), createdAt: new Date('2026-12-04T09:00:00Z'), ...data };
      store.revisions.push(r);
      return r;
    },
  },
};

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({ organizationId: 'o1', isLoggedIn: true, ...actor }),
}));
vi.mock('@/lib/auth', () => ({ getOrganizationByKey: async () => null }));

const { PATCH } = await import('./route');

const save = async (value: string, extra: Record<string, unknown> = {}) => {
  const res = await PATCH(
    new Request('http://x/api/catalog', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        projectId: 'p1',
        namespace: 'common',
        identifier: 'hello',
        languageCode: 'nl',
        value,
        ...extra,
      }),
    }),
  );
  return { status: res.status, body: await res.json() };
};
const cell = () => store.translations.find((t) => t.languageCode === 'nl')!;

beforeEach(async () => {
  store.translations = [];
  store.revisions = [];
  store.locks = 0;
  actor = { userId: 'u0', email: 'setup@example.com' };
  await save('Hallo');
});

describe('ED-8 conflict-safe autosave', () => {
  it('two sessions on the same cell: the second save gets 409 and nothing is overwritten', async () => {
    const loaded = cell().currentRevisionId; // both sessions loaded this head
    actor = { userId: 'u1', email: 'anna@example.com' };
    const a = await save('Hallo Anna', { baseRevisionId: loaded });
    expect(a.status).toBe(200);
    expect(a.body.currentRevisionId).not.toBe(loaded);

    actor = { userId: 'u2', email: 'bram@example.com' };
    const b = await save('Hallo Bram', { baseRevisionId: loaded });
    expect(b.status).toBe(409);
    expect(b.body).toEqual({
      error: 'conflict',
      current: {
        value: 'Hallo Anna',
        revisionId: a.body.currentRevisionId,
        authorEmail: 'anna@example.com',
        at: '2026-12-04T09:00:00.000Z',
      },
    });
    expect(cell().value).toBe('Hallo Anna');
    expect(store.revisions.map((r) => r.value)).toEqual(['Hallo', 'Hallo Anna']);
    expect(store.locks).toBe(2);

    // Bram keeps his version on purpose: base = their revision.
    const mine = await save('Hallo Bram', { baseRevisionId: b.body.current.revisionId });
    expect(mine.status).toBe(200);
    expect(cell().value).toBe('Hallo Bram');
  });

  it('the same text as the head is not a conflict', async () => {
    const r = await save('Hallo', { baseRevisionId: 'stale-rev' });
    expect(r.status).toBe(200);
    expect(r.body.changed).toBe(false);
  });

  it('a guarded first write: base null matches a missing row; a lost create race is a 409', async () => {
    store.translations = [];
    store.revisions = [];
    expect((await save('Eerste', { baseRevisionId: null })).status).toBe(200);
    // Head moved but the client still thinks there is no row.
    const r = await save('Tweede', { baseRevisionId: null });
    expect(r.status).toBe(409);
    expect(r.body.current.value).toBe('Eerste');
    // Simulate the race: the row appears between the read and the create.
    store.translations = [];
    const realCreate = db.translation.create;
    db.translation.create = async (args: any) => {
      store.translations.push({
        id: 'tx',
        keyId: 'k1',
        languageCode: 'nl',
        value: 'Ander',
        currentRevisionId: null,
      });
      return realCreate(args);
    };
    try {
      const raced = await save('Mijn', { baseRevisionId: null });
      expect(raced.status).toBe(409);
      expect(raced.body.current).toEqual({
        value: 'Ander',
        revisionId: null,
        authorEmail: null,
        at: null,
      });
      // Without the guard the same failure stays a 500 (old behaviour).
      store.translations = [];
      expect((await save('Mijn')).status).toBe(500);
    } finally {
      db.translation.create = realCreate;
    }
  });

  it('clients without baseRevisionId (CLI, API) behave exactly as before', async () => {
    actor = { userId: 'u1', email: 'anna@example.com' };
    await save('Hallo Anna');
    const r = await save('Hallo CLI');
    expect(r.status).toBe(200);
    expect(cell().value).toBe('Hallo CLI');
    expect(store.locks).toBe(0);
  });

  it('rejects a malformed baseRevisionId', async () => {
    expect((await save('x', { baseRevisionId: 5 })).status).toBe(400);
    expect((await save('x', { baseRevisionId: '' })).status).toBe(400);
  });

  it('undo writes the previous value as a new human revision; history shows both', async () => {
    actor = { userId: 'u1', email: 'anna@example.com' };
    const head = cell().currentRevisionId;
    const edit = await save('Hallo wereld', { baseRevisionId: head });
    const undo = await save('Hallo', { baseRevisionId: edit.body.currentRevisionId });
    expect(undo.status).toBe(200);
    expect(cell().value).toBe('Hallo');
    const nl = store.revisions.filter((r) => r.languageCode === 'nl');
    expect(nl.map((r) => [r.revision, r.value, r.origin])).toEqual([
      [1, 'Hallo', 'human'],
      [2, 'Hallo wereld', 'human'],
      [3, 'Hallo', 'human'],
    ]);
  });
});
