import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = {
  membership: { findUnique: async () => ({ role: 'owner', languages: [] }) },
  project: { findFirst: vi.fn() },
  projectLanguage: { upsert: vi.fn() },
  translation: { findUniqueOrThrow: vi.fn() },
};
const write = vi.fn();
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({ organizationId: 'o1', isLoggedIn: true, userId: 'u1' }),
}));
vi.mock('@/lib/auth', () => ({ getOrganizationByKey: async () => null }));
vi.mock('@/lib/revisions', () => ({
  ensureKey: async () => ({ keyId: 'k1', namespaceId: 'ns1' }),
  writeTranslationValue: write,
  RevisionConflictError: class extends Error {},
  currentRevisionState: vi.fn(),
}));

const { PATCH } = await import('./route');
const patch = (extra: Record<string, unknown>) =>
  PATCH(
    new Request('http://x/api/catalog', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        projectId: 'p1',
        namespace: 'common',
        identifier: 'a',
        languageCode: 'nl',
        value: 'Bestand opslaan',
        ...extra,
      }),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findFirst.mockResolvedValue({ id: 'p1', referenceLng: 'en' });
  db.translation.findUniqueOrThrow.mockResolvedValue({ id: 't1' });
  write.mockResolvedValue({ translationId: 't1', revisionId: 'r1', changed: true, staleMarked: 0 });
});

describe('PATCH /api/catalog with an accepted Assist suggestion (ED-9)', () => {
  it('records { memoryMatch, score } on the revision; unedited TM text is origin memory', async () => {
    const res = await patch({
      assist: { kind: 'tm', entryId: 'e1', match: 'fuzzy', score: 82, text: 'Bestand opslaan' },
    });
    expect(res.status).toBe(200);
    expect(write.mock.calls[0][0]).toMatchObject({
      origin: 'memory',
      provenance: { memoryEntryId: 'e1', memoryMatch: 'fuzzy', score: 82, edited: false },
    });
  });
  it('edited after accepting: origin human, provenance kept', async () => {
    await patch({
      assist: { kind: 'tm', entryId: 'e1', match: 'exact', score: 100, text: 'Opslaan' },
    });
    expect(write.mock.calls[0][0]).toMatchObject({
      origin: 'human',
      provenance: { memoryMatch: 'exact', score: 100, edited: true },
    });
  });
  it('no assist: unchanged; malformed assist: 400', async () => {
    await patch({});
    expect(write.mock.calls[0][0].origin).toBe('human');
    expect(write.mock.calls[0][0].provenance).toBeUndefined();
    await patch({ assist: null });
    expect(write.mock.calls[1][0].provenance).toBeUndefined();
    expect((await patch({ assist: { kind: 'tm' } })).status).toBe(400);
  });
});
