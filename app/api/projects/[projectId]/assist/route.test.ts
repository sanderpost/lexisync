import { beforeEach, describe, expect, it, vi } from 'vitest';
import { suggestionLabel } from '@/lib/editor-v2/i18n/format';
import { makeT } from '@/lib/editor-v2/test/i18n';

const nl = makeT('nl');

const db: any = {
  project: { findUniqueOrThrow: vi.fn() },
  key: { findFirst: vi.fn(), findMany: vi.fn() },
  translationMemoryEntry: { findMany: vi.fn() },
  glossaryTerm: { findMany: vi.fn() },
  $executeRawUnsafe: vi.fn(() => 'set'),
  $queryRaw: vi.fn(() => 'query'),
  $transaction: vi.fn(),
};
const auth = vi.fn();
const ALLOW = { principal: { role: 'owner' }, can: () => true, canAll: () => true };
vi.mock('@/lib/prisma', () => ({ default: db }));
let groups = new Map<string, string[]>();
vi.mock('@/lib/duplicates', () => ({ loadDuplicateGroups: async () => groups }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
const aiSettings = { enabled: true };
vi.mock('@/lib/ai-settings', () => ({ getAiSettings: async () => aiSettings }));

const { GET } = await import('./route');
const { __resetFuzzyState } = await import('@/lib/assist-tm');

const call = (q: string) =>
  GET(new Request(`http://x/api/projects/p1/assist?${q}`), {
    params: Promise.resolve({ projectId: 'p1' }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  __resetFuzzyState();
  groups = new Map();
  auth.mockResolvedValue({ access: ALLOW, organizationId: 'o1', project: { id: 'p1' } });
  db.project.findUniqueOrThrow.mockResolvedValue({ referenceLng: 'en' });
  db.key.findFirst.mockResolvedValue({ id: 'k1', translations: [{ value: 'Save the file' }] });
  db.translationMemoryEntry.findMany.mockResolvedValue([
    {
      id: 'org',
      projectId: null,
      sourceText: 'save the file',
      targetText: 'Bestand opslaan (org)',
    },
    { id: 'exact', projectId: 'p1', sourceText: 'Save the file', targetText: 'Bestand opslaan' },
  ]);
  db.$transaction.mockResolvedValue([
    0,
    [
      {
        id: 'fz',
        projectId: 'p1',
        sourceText: 'Save this file',
        targetText: 'Dit bestand opslaan',
        score: 0.71,
      },
    ],
  ]);
  db.glossaryTerm.findMany.mockResolvedValue([
    {
      id: 'g1',
      sourceTerm: 'file',
      targetTerm: 'bestand',
      kind: 'required',
      caseSensitive: false,
      languageCode: null,
    },
    {
      id: 'g2',
      sourceTerm: 'Save',
      targetTerm: null,
      kind: 'forbidden',
      caseSensitive: true,
      languageCode: 'nl',
    },
    {
      id: 'g3',
      sourceTerm: 'the',
      targetTerm: 'het',
      kind: 'preferred',
      caseSensitive: false,
      languageCode: 'de',
    },
  ]);
});

describe('GET /api/projects/:id/assist (ED-9)', () => {
  it('numbers TM exact, normalized, fuzzy (with diff) and glossary hits', async () => {
    const res = await call('keyId=k1&lng=nl');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.fuzzyAvailable).toBe(true);
    expect(body.aiEnabled).toBe(true);
    expect(body.suggestions.map((s: any) => [s.n, suggestionLabel(nl, s), s.text])).toEqual([
      [1, 'TM 100%', 'Bestand opslaan'],
      [2, 'TM 99%', 'Bestand opslaan (org)'],
      [3, 'TM 71%', 'Dit bestand opslaan'],
      [4, 'Glossary: file', 'bestand'],
    ]);
    expect(body.suggestions[0].pick).toEqual({
      kind: 'tm',
      entryId: 'exact',
      match: 'exact',
      score: 100,
    });
    expect(body.suggestions[2].diff).toEqual([
      { op: 'eq', text: 'Save ' },
      { op: 'del', text: 'this' },
      { op: 'ins', text: 'the' },
      { op: 'eq', text: ' file' },
    ]);
    // Forbidden terms are listed as glossary info, never as a suggestion.
    expect(body.glossary.map((g: any) => g.id)).toEqual(['g2', 'g1']);
    // TM scope: org + project + languages + hash.
    expect(db.translationMemoryEntry.findMany.mock.calls[0][0].where).toMatchObject({
      organizationId: 'o1',
      OR: [{ projectId: 'p1' }, { projectId: null }],
      sourceLanguage: 'en',
      targetLanguage: 'nl',
    });
    expect(db.$executeRawUnsafe).toHaveBeenCalledWith(
      'SET LOCAL pg_trgm.similarity_threshold = 0.6',
    );
  });

  it('without pg_trgm: exact/normalized still work, fuzzy hidden, and not retried for a while', async () => {
    db.$transaction.mockRejectedValueOnce(
      new Error('function similarity(text, unknown) does not exist'),
    );
    const body = await (await call('keyId=k1&lng=nl')).json();
    expect(body.fuzzyAvailable).toBe(false);
    expect(body.suggestions.filter((s: any) => s.kind === 'tm').map((s: any) => s.score)).toEqual([
      100, 99,
    ]);
    const again = await (await call('keyId=k1&lng=nl')).json();
    expect(again.fuzzyAvailable).toBe(false);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('source language and empty source: no TM lookup', async () => {
    const src = await (await call('keyId=k1&lng=en')).json();
    expect(src.suggestions).toEqual([]);
    expect(src.aiEnabled).toBe(false);
    db.key.findFirst.mockResolvedValueOnce({ id: 'k1', translations: [] });
    const empty = await (await call('keyId=k1&lng=nl')).json();
    expect(empty.source).toBe('');
    expect(db.translationMemoryEntry.findMany).not.toHaveBeenCalled();
    aiSettings.enabled = false;
    expect((await (await call('keyId=k1&lng=nl')).json()).aiEnabled).toBe(false);
    aiSettings.enabled = true;
  });

  it('auth, validation, missing key and errors', async () => {
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await call('keyId=k1&lng=nl')).status).toBe(401);
    expect((await call('keyId=k1')).status).toBe(400);
    db.key.findFirst.mockResolvedValueOnce(null);
    expect((await call('keyId=k1&lng=nl')).status).toBe(404);
    db.project.findUniqueOrThrow.mockRejectedValueOnce(new Error('db'));
    expect((await call('keyId=k1&lng=nl')).status).toBe(500);
    db.project.findUniqueOrThrow.mockResolvedValueOnce({ referenceLng: null });
    expect((await call('keyId=k1&lng=nl')).status).toBe(200);
  });

  it('ED-12: lists keys with the same source; their translations become suggestions', async () => {
    groups = new Map([['k1', ['k1', 'k2', 'k3']]]);
    db.key.findMany.mockResolvedValue([
      {
        id: 'k2',
        identifier: 'b.save',
        namespace: { name: 'b' },
        translations: [{ value: 'Opslaan' }],
      },
      { id: 'k3', identifier: 'c.save', namespace: { name: 'c' }, translations: [] },
    ]);
    const body = await (await call('keyId=k1&lng=nl')).json();
    expect(body.duplicates).toEqual([
      { keyId: 'k2', identifier: 'b.save', namespace: 'b', value: 'Opslaan' },
      { keyId: 'k3', identifier: 'c.save', namespace: 'c', value: '' },
    ]);
    const dup = body.suggestions.find((s: any) => s.kind === 'duplicate');
    expect(suggestionLabel(nl, dup)).toBe('Zelfde bron: b.save');
    expect(suggestionLabel(makeT('en'), dup)).toBe('Same source: b.save');
    expect(dup).toMatchObject({
      text: 'Opslaan',
      ref: 'b.save',
      pick: { kind: 'duplicate', keyId: 'k2' },
    });
    expect(db.key.findMany.mock.calls[0][0].where.id.in).toEqual(['k2', 'k3']);
    // On the source language they are listed, not suggested.
    const src = await (await call('keyId=k1&lng=en')).json();
    expect(src.duplicates).toHaveLength(2);
    expect(src.suggestions.some((s: any) => s.kind === 'duplicate')).toBe(false);
  });
});
