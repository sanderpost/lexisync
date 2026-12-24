import { describe, expect, it, vi } from 'vitest';

/** ED-11: bulkReview on exact (key × language) pairs; approve may clear stale. */
const db: any = {
  translation: {
    findMany: vi.fn(async () => [{ id: 't1' }]),
    findUnique: vi.fn(async () => ({
      id: 't1',
      keyId: 'k1',
      languageCode: 'nl',
      currentRevisionId: 'r1',
      value: 'Hoi',
    })),
    update: vi.fn(async (a: any) => ({ id: 't1', keyId: 'k1', languageCode: 'nl', ...a.data })),
  },
  key: { findUnique: vi.fn(async () => ({ namespace: { projectId: 'p1' } })) },
  project: { findUniqueOrThrow: vi.fn(async () => ({ referenceLng: 'en', organizationId: 'o1' })) },
};
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/webhooks', () => ({ dispatchWebhooks: vi.fn(async () => undefined) }));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: vi.fn(async () => null) }));
vi.mock('@/lib/revisions', () => ({ writeTranslationValue: vi.fn() }));
vi.mock('@/lib/i18n-intelligence/tm-store', () => ({
  upsertTmFromApproved: vi.fn(async () => undefined),
}));

const { bulkReview } = await import('./review');

describe('bulkReview pairs (ED-11)', () => {
  it('matches exactly the pairs and clears stale on approve when asked', async () => {
    const pairs = [
      { keyId: 'k1', languageCode: 'nl' },
      { keyId: 'k2', languageCode: 'de' },
    ];
    const r = await bulkReview({
      projectId: 'p1',
      action: 'approve',
      filter: { pairs },
      clearStale: true,
      limit: 2,
    });
    expect(r).toMatchObject({ matched: 1, ok: 1, failed: 0 });
    expect(db.translation.findMany.mock.calls[0][0]).toMatchObject({
      where: { OR: pairs },
      take: 2,
    });
    expect(db.translation.update.mock.calls[0][0].data).toEqual({
      reviewStatus: 'approved',
      contentStatus: 'active',
      approvedRevisionId: 'r1',
      reviewReason: null,
      stale: false,
    });
  });
});
