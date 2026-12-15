import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ default: {} }));

import { writeTranslationValue } from './revisions';

function fakeTx(existing: Record<string, unknown> | null) {
  return {
    translation: {
      findUnique: vi.fn(async () => existing),
      create: vi.fn(async ({ data }: any) => ({ id: 't-new', ...data })),
      update: vi.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    sourceRevision: { findFirst: vi.fn(async () => ({ id: 'src1' })) },
    translationRevision: {
      findFirst: vi.fn(async () => ({ revision: 3 })),
      create: vi.fn(async () => ({ id: 'rev4' })),
    },
    qualityIssue: { updateMany: vi.fn(async () => ({ count: 0 })) },
    projectLanguage: { findUnique: vi.fn(async () => null) },
  };
}

const base = {
  projectId: 'p1',
  keyId: 'k1',
  languageCode: 'nl',
  origin: 'human' as const,
  referenceLng: 'en',
};

describe('writeTranslationValue contentStatus (ED-3 drafts)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('defaults to active, exactly as before', async () => {
    const tx = fakeTx(null);
    await writeTranslationValue({ ...base, value: 'Hoi' }, tx as any);
    expect(tx.translation.create.mock.calls[0][0].data.contentStatus).toBe('active');
    expect(tx.translation.update.mock.calls[0][0].data.contentStatus).toBe('active');
  });

  it('writes a draft with a new revision', async () => {
    const tx = fakeTx({
      id: 't1',
      value: 'Old',
      contentStatus: 'active',
      reviewStatus: 'approved',
    });
    const r = await writeTranslationValue(
      { ...base, value: 'Nieuw', contentStatus: 'draft' },
      tx as any,
    );
    expect(r.changed).toBe(true);
    expect(tx.translationRevision.create).toHaveBeenCalled();
    expect(tx.translation.update.mock.calls[0][0].data.contentStatus).toBe('draft');
  });

  it('same text, other status: flips the flag without a revision', async () => {
    const tx = fakeTx({ id: 't1', value: 'Hoi', contentStatus: 'draft', currentRevisionId: 'r1' });
    const r = await writeTranslationValue(
      { ...base, value: 'Hoi', contentStatus: 'active' },
      tx as any,
    );
    expect(r).toMatchObject({ changed: false, revisionId: 'r1' });
    expect(tx.translation.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { contentStatus: 'active' },
    });
    expect(tx.translationRevision.create).not.toHaveBeenCalled();
  });

  it('same text and status, or no status given: no writes at all', async () => {
    const tx = fakeTx({ id: 't1', value: 'Hoi', contentStatus: 'draft' });
    await writeTranslationValue({ ...base, value: 'Hoi', contentStatus: 'draft' }, tx as any);
    await writeTranslationValue({ ...base, value: 'Hoi' }, tx as any);
    expect(tx.translation.update).not.toHaveBeenCalled();
  });
});
