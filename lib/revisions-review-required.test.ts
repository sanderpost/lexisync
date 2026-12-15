import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ default: {} }));

import { writeTranslationValue } from './revisions';

const findLang = vi.fn(async () => ({ reviewRequired: false as boolean | null }));

function txFor(existing: Record<string, unknown> | null) {
  return {
    translation: {
      findUnique: vi.fn(async () => existing),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 't-new',
        ...data,
      })),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
          id: where.id,
          ...data,
        }),
      ),
    },
    sourceRevision: {
      findFirst: vi.fn(async () => ({ id: 'src1' })),
      create: vi.fn(async () => ({ id: 'src2' })),
    },
    translationRevision: {
      findFirst: vi.fn(async () => ({ revision: 1 })),
      create: vi.fn(async () => ({ id: 'rev2' })),
    },
    qualityIssue: { updateMany: vi.fn(async () => ({ count: 0 })) },
    projectLanguage: { findUnique: findLang },
  };
}

const base = {
  projectId: 'p1',
  keyId: 'k1',
  languageCode: 'nl',
  origin: 'human' as const,
  referenceLng: 'en',
};

describe('writeTranslationValue review required (P2-05)', () => {
  beforeEach(() => {
    findLang.mockReset();
    findLang.mockResolvedValue({ reviewRequired: false });
  });

  it('keeps approved when the language does not require review', async () => {
    const tx = txFor({ id: 't1', value: 'Oud', reviewStatus: 'approved' });
    await writeTranslationValue({ ...base, value: 'Nieuw' }, tx as never);
    expect(tx.translation.update.mock.calls[0][0].data.reviewStatus).toBe('approved');
    expect(findLang).toHaveBeenCalled();
  });

  it('sets unreviewed when a reviewed value changes in a review-required language', async () => {
    findLang.mockResolvedValue({ reviewRequired: true });
    const tx = txFor({ id: 't1', value: 'Oud', reviewStatus: 'approved' });
    await writeTranslationValue({ ...base, value: 'Nieuw' }, tx as never);
    expect(tx.translation.update.mock.calls[0][0].data.reviewStatus).toBe('unreviewed');
  });

  it('treats a missing flag as not required', async () => {
    findLang.mockResolvedValue({ reviewRequired: null });
    const tx = txFor({ id: 't1', value: 'Oud', reviewStatus: 'approved' });
    await writeTranslationValue({ ...base, value: 'Nieuw' }, tx as never);
    expect(tx.translation.update.mock.calls[0][0].data.reviewStatus).toBe('approved');
  });

  it('does not ask the language row for a source write', async () => {
    const tx = txFor(null);
    tx.sourceRevision.create.mockRejectedValue(new Error('stop'));
    await expect(
      writeTranslationValue({ ...base, languageCode: 'en', value: 'Hello' }, tx as never),
    ).rejects.toThrow('stop');
    expect(findLang).not.toHaveBeenCalled();
  });
});
