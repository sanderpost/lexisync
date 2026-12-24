import { beforeEach, describe, expect, it, vi } from 'vitest';

/** BUG-04: approving a non-empty draft promotes it to active + approved; empty is refused. */
const db: any = {
  translation: {
    findUnique: vi.fn(),
    update: vi.fn(async (a: any) => ({
      id: 't1',
      keyId: 'k1',
      languageCode: 'nl',
      currentRevisionId: 'r1',
      ...a.data,
    })),
  },
  key: { findUnique: vi.fn(async () => ({ namespace: { projectId: 'p1' } })) },
  translationRevision: { findUnique: vi.fn(async () => ({ value: 'Geen tickets' })) },
  project: { findUniqueOrThrow: vi.fn(async () => ({ referenceLng: 'en', organizationId: 'o1' })) },
};
const write = vi.hoisted(() =>
  vi.fn(async () => ({ translationId: 't1', revisionId: 'r2', revision: 2 })),
);
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/webhooks', () => ({ dispatchWebhooks: vi.fn(async () => undefined) }));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: vi.fn(async () => null) }));
vi.mock('@/lib/revisions', () => ({ writeTranslationValue: write }));
vi.mock('@/lib/i18n-intelligence/tm-store', () => ({
  upsertTmFromApproved: vi.fn(async () => undefined),
}));

const { applyReview, bulkReview } = await import('./review');

const row = (value: string, contentStatus = 'draft') => ({
  id: 't1',
  keyId: 'k1',
  languageCode: 'nl',
  currentRevisionId: 'r1',
  reviewStatus: 'unreviewed',
  value,
  contentStatus,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.translation.findMany = vi.fn(async () => [{ id: 't1' }]);
});

describe('approve drafts (BUG-04)', () => {
  it('single approve promotes a non-empty draft to active and approved', async () => {
    db.translation.findUnique.mockResolvedValue(row('Geen tickets'));
    const r = await applyReview({ projectId: 'p1', translationId: 't1', action: 'approve' });
    expect(db.translation.update.mock.calls.at(-1)[0].data).toMatchObject({
      reviewStatus: 'approved',
      contentStatus: 'active',
    });
    expect(r.reviewStatus).toBe('approved');
  });

  it('editor single-row approve (edit_and_approve) writes the value as active and approved', async () => {
    db.translation.findUnique.mockResolvedValue(row('Geen tickets'));
    await applyReview({
      projectId: 'p1',
      translationId: 't1',
      action: 'edit_and_approve',
      value: 'Geen tickets',
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect((write.mock.calls[0] as any)[0].contentStatus).toBeUndefined();
    expect(db.translation.update.mock.calls.at(-1)[0].data).toMatchObject({
      reviewStatus: 'approved',
    });
  });

  it('bulk approve promotes a non-empty draft', async () => {
    db.translation.findUnique.mockResolvedValue(row('Geen tickets'));
    const r = await bulkReview({
      projectId: 'p1',
      action: 'approve',
      filter: { pairs: [{ keyId: 'k1', languageCode: 'nl' }] },
      clearStale: true,
    });
    expect(r).toMatchObject({ ok: 1, failed: 0 });
    expect(db.translation.update.mock.calls.at(-1)[0].data).toMatchObject({
      reviewStatus: 'approved',
      contentStatus: 'active',
    });
  });

  it('refuses to approve an empty translation (single and bulk)', async () => {
    db.translation.findUnique.mockResolvedValue(row('   ', 'active'));
    await expect(
      applyReview({ projectId: 'p1', translationId: 't1', action: 'approve' }),
    ).rejects.toThrow(/empty/);
    db.translation.findUnique.mockResolvedValue(row('', 'active'));
    const r = await bulkReview({ projectId: 'p1', action: 'approve', filter: {} });
    expect(r).toMatchObject({ ok: 0, failed: 1 });
    await expect(
      applyReview({
        projectId: 'p1',
        translationId: 't1',
        action: 'edit_and_approve',
        value: '  ',
      }),
    ).rejects.toThrow(/empty/);
    expect(write).not.toHaveBeenCalled();
    expect(db.translation.update).not.toHaveBeenCalled();
  });
});
