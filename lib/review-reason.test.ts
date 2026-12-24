import { describe, expect, it, vi } from 'vitest';

const db: any = {
  translation: {
    findUnique: vi.fn(async () => ({
      id: 't1',
      keyId: 'k1',
      languageCode: 'nl',
      currentRevisionId: 'r1',
      reviewStatus: 'unreviewed',
      value: 'Hoi',
    })),
    update: vi.fn(async (a: any) => ({
      id: 't1',
      keyId: 'k1',
      languageCode: 'nl',
      reviewStatus: a.data.reviewStatus,
      approvedRevisionId: a.data.approvedRevisionId ?? 'old',
      currentRevisionId: 'r1',
    })),
  },
  key: { findUnique: vi.fn(async () => ({ namespace: { projectId: 'p1' } })) },
  translationRevision: { findUnique: vi.fn(async () => ({ value: 'Hoi' })) },
  project: { findUniqueOrThrow: vi.fn(async () => ({ referenceLng: 'en', organizationId: 'o1' })) },
};
const hooks = vi.hoisted(() => vi.fn(async () => undefined));
const audit = vi.hoisted(() => vi.fn(async () => null));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/webhooks', () => ({ dispatchWebhooks: hooks }));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: audit }));
vi.mock('@/lib/revisions', () => ({ writeTranslationValue: vi.fn() }));
vi.mock('@/lib/i18n-intelligence/tm-store', () => ({
  upsertTmFromApproved: vi.fn(async () => undefined),
}));

const { applyReview, reviewReasonText } = await import('./review');

describe('review reason (P2-05)', () => {
  it('trims and caps a reason, and treats blank as none', () => {
    expect(reviewReasonText('  too informal  ')).toBe('too informal');
    expect(reviewReasonText('   ')).toBeNull();
    expect(reviewReasonText(undefined)).toBeNull();
    expect(reviewReasonText('x'.repeat(2001))).toHaveLength(2000);
  });

  it('stores the reason on reject and clears it on approve', async () => {
    await applyReview({
      projectId: 'p1',
      translationId: 't1',
      action: 'reject',
      reason: '  tone  ',
      actor: { userId: 'u1', email: 'a@b.c' },
    });
    expect(db.translation.update.mock.calls.at(-1)[0].data).toMatchObject({
      reviewStatus: 'rejected',
      reviewReason: 'tone',
    });
    expect(hooks).toHaveBeenCalledWith(
      'p1',
      'review',
      expect.objectContaining({ action: 'reject', reason: 'tone', languageCode: 'nl' }),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'review.reject',
        actorUserId: 'u1',
        actorEmail: 'a@b.c',
        meta: expect.objectContaining({
          projectId: 'p1',
          reason: 'tone',
          reviewStatus: 'rejected',
        }),
      }),
    );
    await applyReview({
      projectId: 'p1',
      translationId: 't1',
      action: 'approve',
      clearStale: true,
    });
    expect(db.translation.update.mock.calls.at(-1)[0].data).toMatchObject({
      reviewStatus: 'approved',
      reviewReason: null,
    });
  });
});
