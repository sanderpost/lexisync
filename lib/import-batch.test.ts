import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  project: { findUnique: vi.fn() },
  key: { findMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn() },
  projectLanguage: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  namespace: { findFirst: vi.fn(), delete: vi.fn() },
  translation: { deleteMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  translationRevision: { findUnique: vi.fn() },
  sourceRevision: { findFirst: vi.fn(), delete: vi.fn() },
  qualityIssue: { deleteMany: vi.fn() },
  importBatch: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
  $queryRaw: vi.fn(),
};
vi.mock('@/lib/prisma', () => ({ default: db }));
const ensureKey = vi.fn();
const write = vi.fn();
vi.mock('@/lib/revisions', () => ({
  ensureKey: (...args: unknown[]) => ensureKey(...args),
  writeTranslationValue: (...args: unknown[]) => write(...args),
}));
vi.mock('@/lib/i18n-intelligence/jobs', () => ({
  enqueueAutoTranslateForSourceRevision: vi.fn(async () => ({ enqueued: false })),
}));
vi.mock('@/lib/notification-events', () => ({ checkReviewQueue: vi.fn(async () => undefined) }));

const { applyImport, previewImport, undoImport } = await import('./import-batch');

const nl = {
  id: 't-nl',
  languageCode: 'nl',
  value: 'Hoi',
  currentRevisionId: 'r-nl',
  contentStatus: 'active',
  reviewStatus: 'approved',
  origin: 'human',
  stale: false,
  basedOnSourceRevisionId: null,
};
const de = { ...nl, id: 't-de', languageCode: 'de', value: '', currentRevisionId: 'r-de' };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.project.findUnique.mockResolvedValue({ id: 'p1', referenceLng: 'en' });
  db.key.findMany.mockResolvedValue([
    {
      id: 'k-hello',
      identifier: 'hello',
      namespace: { name: 'common' },
      translations: [nl, de],
    },
  ]);
  db.projectLanguage.findMany.mockResolvedValue([{ code: 'en' }, { code: 'nl' }, { code: 'de' }]);
  db.importBatch.create.mockImplementation(
    async ({ data }: { data: { entries: { create: unknown[] } } }) => ({
      id: 'batch1',
      ...data,
    }),
  );
  ensureKey.mockImplementation(async (_p: string, ns: string, key: string) => ({
    keyId: key === 'hello' ? 'k-hello' : `k-${ns}-${key}`,
    namespaceId: `ns-${ns}`,
  }));
  write.mockImplementation(async (input: { languageCode: string; value: string }) => ({
    translationId: `t-${input.languageCode}`,
    revisionId: `rev-${input.languageCode}`,
    revision: 2,
    sourceRevisionId: input.languageCode === 'en' ? 'src-en' : null,
    changed: true,
    staleMarked: 0,
  }));
});

const entries = [
  { namespace: 'common', key: 'hello', language: 'nl', value: 'Hallo', fileConflict: false },
  { namespace: 'common', key: 'hello', language: 'de', value: 'Hallo', fileConflict: false },
  { namespace: 'common', key: 'hello', language: 'en', value: 'Hello', fileConflict: false },
  { namespace: 'common', key: 'bye', language: 'nl', value: 'Doei', fileConflict: false },
];

describe('import batch (P2-04)', () => {
  it('previews new, changed, equal and conflict', async () => {
    const preview = await previewImport('p1', [
      ...entries,
      { namespace: 'common', key: 'hello', language: 'nl', value: 'Hoi', fileConflict: false },
    ]);
    expect(preview.counts).toEqual({ new: 2, changed: 1, equal: 1, conflict: 1 });
    expect(preview.rows.find((row) => row.language === 'nl' && row.value === 'Hallo')?.state).toBe(
      'conflict',
    );
    expect(preview.rows.find((row) => row.language === 'de')?.current).toBe('');
  });

  it('overwrite writes every difference and records the previous revision', async () => {
    const result = await applyImport({
      projectId: 'p1',
      entries,
      strategy: 'overwrite',
      contentStatus: 'draft',
      actor: { userId: 'u1', email: 'a@b.c' },
      filename: 'nl.json',
    });
    expect(result).toMatchObject({ batchId: 'batch1', written: 4, skipped: 0 });
    expect(write).toHaveBeenCalledTimes(4);
    expect(write.mock.calls[0][0]).toMatchObject({ origin: 'import', contentStatus: 'draft' });
    const created = db.importBatch.create.mock.calls[0][0].data.entries.create;
    const conflict = created.find(
      (row: { languageCode: string; keyId: string }) =>
        row.languageCode === 'nl' && row.keyId === 'k-hello',
    );
    expect(conflict).toMatchObject({
      previousRevisionId: 'r-nl',
      createdTranslation: false,
      createdKey: false,
      previousReviewStatus: 'approved',
    });
    const added = created.find((row: { languageCode: string }) => row.languageCode === 'en');
    expect(added).toMatchObject({ createdTranslation: true, createdSourceRevisionId: 'src-en' });
    expect(added.staleBefore).toEqual(['nl', 'de']);
    const bye = created.find((row: { keyId: string }) => row.keyId === 'k-common-bye');
    expect(bye.createdKey).toBe(true);
    expect(db.auditLog.create.mock.calls[0][0].data.action).toBe('project.import');
  });

  it('skip adds new keys only and fill_empty leaves conflicts', async () => {
    await applyImport({
      projectId: 'p1',
      entries,
      strategy: 'skip',
      contentStatus: 'active',
      actor: { userId: 'u1', email: 'a@b.c' },
    });
    expect(write.mock.calls.map((call) => call[0].keyId).sort()).toEqual([
      'k-common-bye',
      'k-hello',
    ]);
    write.mockClear();
    await applyImport({
      projectId: 'p1',
      entries,
      strategy: 'fill_empty',
      contentStatus: 'active',
      actor: { userId: 'u1', email: 'a@b.c' },
    });
    expect(write.mock.calls.map((call) => call[0].languageCode).sort()).toEqual(['de', 'en', 'nl']);
    expect(write.mock.calls.map((call) => call[0].keyId).sort()).toEqual([
      'k-common-bye',
      'k-hello',
      'k-hello',
    ]);
  });

  it('undo points the head at the previous revision and deletes a key the batch created', async () => {
    db.$queryRaw.mockResolvedValue([{ id: 'batch1' }]);
    db.importBatch.findFirst.mockResolvedValue({
      id: 'batch1',
      undoneAt: null,
      createdNamespaces: ['extra'],
      createdLanguages: ['fr'],
      project: { referenceLng: 'en' },
      entries: [
        {
          keyId: 'k-hello',
          languageCode: 'nl',
          translationId: 't-nl',
          previousRevisionId: 'r-nl',
          createdTranslation: false,
          createdKey: false,
          previousContentStatus: 'active',
          previousReviewStatus: 'approved',
          previousOrigin: 'human',
          previousStale: false,
          previousBasedOnSourceRevisionId: null,
          createdSourceRevisionId: null,
          staleBefore: [],
        },
        {
          keyId: 'k-bye',
          languageCode: 'nl',
          translationId: 't-bye',
          previousRevisionId: null,
          createdTranslation: true,
          createdKey: true,
          createdSourceRevisionId: 'src-bye',
          staleBefore: [],
        },
      ],
    });
    db.translationRevision.findUnique.mockResolvedValue({ value: 'Hoi' });
    db.namespace.findFirst.mockResolvedValue({ id: 'ns-extra' });
    db.key.count.mockResolvedValue(0);
    db.translation.count.mockResolvedValue(0);

    const result = await undoImport({
      projectId: 'p1',
      batchId: 'batch1',
      actor: { userId: 'u1', email: 'a@b.c' },
    });
    expect(result).toEqual({ ok: true, restored: 2 });
    expect(db.translation.updateMany).toHaveBeenCalledWith({
      where: { id: 't-nl' },
      data: expect.objectContaining({
        value: 'Hoi',
        currentRevisionId: 'r-nl',
        reviewStatus: 'approved',
      }),
    });
    expect(db.key.deleteMany).toHaveBeenCalledWith({ where: { id: 'k-bye' } });
    expect(db.namespace.delete).toHaveBeenCalledWith({ where: { id: 'ns-extra' } });
    expect(db.projectLanguage.deleteMany).toHaveBeenCalledWith({
      where: { projectId: 'p1', code: 'fr', isSource: false },
    });
    expect(db.importBatch.update).toHaveBeenCalledWith({
      where: { id: 'batch1' },
      data: { undoneAt: expect.any(Date) },
    });
    expect(db.auditLog.create.mock.calls[0][0].data.action).toBe('project.import.undo');
  });

  it('refuses a second undo and a missing batch', async () => {
    db.$queryRaw.mockResolvedValue([{ id: 'batch1' }]);
    db.importBatch.findFirst.mockResolvedValue({ id: 'batch1', undoneAt: new Date(), entries: [] });
    expect((await undoImport({ projectId: 'p1', batchId: 'batch1', actor: {} })).ok).toBe(false);
    expect(db.importBatch.update).not.toHaveBeenCalled();
    db.$queryRaw.mockResolvedValue([]);
    const missing = await undoImport({ projectId: 'p1', batchId: 'nope', actor: {} });
    expect(missing).toMatchObject({ ok: false, status: 404 });
  });
});
