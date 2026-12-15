import { beforeEach, describe, expect, it, vi } from 'vitest';

const check = vi.hoisted(() => vi.fn());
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
vi.mock('@/lib/notification-events', () => ({
  checkReviewQueue: (...a: unknown[]) => check(...a),
}));
vi.mock('@/lib/i18n-intelligence/jobs', () => ({
  enqueueAutoTranslateForSourceRevision: vi.fn(async () => undefined),
}));

import { writeTranslationValue } from './revisions';

const base = {
  projectId: 'p1',
  keyId: 'k1',
  languageCode: 'nl',
  value: 'Hoi',
  origin: 'ai' as const,
  referenceLng: 'en',
};

beforeEach(() => {
  check.mockClear();
  tx.translation.findUnique.mockResolvedValue(null);
});

describe('review queue check on writes (P2-07)', () => {
  it('runs after a changed target-language write', async () => {
    await writeTranslationValue(base);
    await vi.waitFor(() => expect(check).toHaveBeenCalledWith('p1'));
  });

  it('does not run for source-language writes or unchanged values', async () => {
    await writeTranslationValue({ ...base, languageCode: 'en' });
    tx.translation.findUnique.mockResolvedValue({
      id: 't1',
      value: 'Hoi',
      contentStatus: 'active',
    });
    await writeTranslationValue(base);
    await new Promise((r) => setTimeout(r, 20));
    expect(check).not.toHaveBeenCalled();
  });

  it('a failing check never fails the write', async () => {
    check.mockRejectedValueOnce(new Error('boom'));
    await expect(writeTranslationValue(base)).resolves.toMatchObject({ changed: true });
  });
});
