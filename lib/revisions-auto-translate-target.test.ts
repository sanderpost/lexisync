import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * BUG-04: the auto-translate hook only runs for source-language writes.
 * Clearing (or editing) a target must not enqueue an auto-translate job.
 */
const enqueue = vi.hoisted(() => vi.fn(async () => ({ enqueued: true })));
const tx = vi.hoisted(() => ({
  translation: {
    findUnique: vi.fn(),
    create: vi.fn(async ({ data }: any) => ({ id: 't-new', ...data })),
    update: vi.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    updateMany: vi.fn(async () => ({ count: 0 })),
    findMany: vi.fn(async () => []),
  },
  sourceRevision: {
    findFirst: vi.fn(async () => ({ id: 'src1', revision: 1 })),
    create: vi.fn(async () => ({ id: 'src2' })),
  },
  translationRevision: {
    findFirst: vi.fn(async () => ({ revision: 3 })),
    create: vi.fn(async () => ({ id: 'rev4' })),
  },
  qualityIssue: {
    updateMany: vi.fn(async () => ({ count: 0 })),
    findFirst: vi.fn(async () => null),
    create: vi.fn(async () => ({})),
  },
  projectLanguage: { findUnique: vi.fn(async () => null) },
}));
vi.mock('@/lib/prisma', () => ({ default: { $transaction: async (fn: any) => fn(tx) } }));
vi.mock('@/lib/notification-events', () => ({ checkReviewQueue: vi.fn(async () => undefined) }));
vi.mock('@/lib/i18n-intelligence/jobs', () => ({
  enqueueAutoTranslateForSourceRevision: (...a: unknown[]) => enqueue(...(a as [])),
}));

import { writeTranslationValue } from './revisions';

const base = {
  projectId: 'p1',
  keyId: 'k1',
  origin: 'human' as const,
  referenceLng: 'en',
};

beforeEach(() => {
  enqueue.mockClear();
  tx.sourceRevision.create.mockClear();
});

describe('auto-translate hook (BUG-04)', () => {
  it('does not enqueue when a target translation is cleared', async () => {
    tx.translation.findUnique.mockResolvedValue({
      id: 't1',
      value: 'Geen tickets',
      contentStatus: 'active',
      basedOnSourceRevisionId: 'src1',
    });
    await writeTranslationValue({ ...base, languageCode: 'nl', value: '' });
    await new Promise((r) => setTimeout(r, 20));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('does not enqueue when a target translation is edited', async () => {
    tx.translation.findUnique.mockResolvedValue(null);
    await writeTranslationValue({ ...base, languageCode: 'nl', value: 'Hoi' });
    await new Promise((r) => setTimeout(r, 20));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('still enqueues when the source text changes', async () => {
    tx.translation.findUnique.mockResolvedValue({
      id: 't0',
      value: 'No tickets',
      contentStatus: 'active',
    });
    await writeTranslationValue({ ...base, languageCode: 'en', value: 'Zero tickets' });
    await vi.waitFor(() =>
      expect(enqueue).toHaveBeenCalledWith({ projectId: 'p1', sourceRevisionId: 'src2' }),
    );
  });
});
