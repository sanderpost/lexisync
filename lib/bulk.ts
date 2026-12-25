import prisma from '@/lib/prisma';
import { bulkReview, type ReviewAction } from '@/lib/review';
import { restoreTranslationRevision } from '@/lib/publish-manifest';
import { dispatchWebhooks } from '@/lib/webhooks';

export type BulkAction =
  'approve' | 'reject' | 'reopen' | 'delete' | 'restore_latest' | 'tag_origin';

export async function runBulk(opts: {
  projectId: string;
  action: BulkAction;
  filter: {
    languageCode?: string;
    namespace?: string;
    origin?: string;
    reviewStatus?: string;
    stale?: boolean;
    keyIds?: string[];
  };
  /** for tag_origin */
  origin?: string;
  actor?: { userId?: string | null; email?: string | null; userEmail?: string | null };
  limit?: number;
}) {
  if (['approve', 'reject', 'reopen'].includes(opts.action)) {
    const r = await bulkReview({
      projectId: opts.projectId,
      action: opts.action as ReviewAction,
      filter: opts.filter,
      actor: {
        userId: opts.actor?.userId,
        email: opts.actor?.email || opts.actor?.userEmail,
      },
      limit: opts.limit,
    });
    void dispatchWebhooks(opts.projectId, 'job', {
      action: `bulk.${opts.action}`,
      ...r,
    });
    return r;
  }

  const where: {
    key: { namespace: { projectId: string; name?: string } };
    languageCode?: string;
    origin?: string;
    reviewStatus?: string;
    stale?: boolean;
    keyId?: { in: string[] };
  } = {
    key: {
      namespace: {
        projectId: opts.projectId,
        ...(opts.filter.namespace ? { name: opts.filter.namespace } : {}),
      },
    },
  };
  if (opts.filter.languageCode) where.languageCode = opts.filter.languageCode.toLowerCase();
  if (opts.filter.origin) where.origin = opts.filter.origin;
  if (opts.filter.reviewStatus) where.reviewStatus = opts.filter.reviewStatus;
  if (typeof opts.filter.stale === 'boolean') where.stale = opts.filter.stale;
  if (opts.filter.keyIds?.length) where.keyId = { in: opts.filter.keyIds };

  const rows = await prisma.translation.findMany({
    where,
    take: opts.limit || 500,
  });

  let ok = 0;
  let failed = 0;
  const errors: string[] = [];

  if (opts.action === 'delete') {
    for (const r of rows) {
      try {
        await prisma.translation.delete({ where: { id: r.id } });
        ok += 1;
      } catch (e) {
        failed += 1;
        if (errors.length < 20) errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  } else if (opts.action === 'tag_origin') {
    const origin = opts.origin || 'human';
    for (const r of rows) {
      try {
        await prisma.translation.update({
          where: { id: r.id },
          data: { origin },
        });
        ok += 1;
      } catch (e) {
        failed += 1;
        if (errors.length < 20) errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  } else if (opts.action === 'restore_latest') {
    for (const r of rows) {
      try {
        // previous revision = current - 1
        const prev = await prisma.translationRevision.findFirst({
          where: {
            keyId: r.keyId,
            languageCode: r.languageCode,
            id: { not: r.currentRevisionId || undefined },
          },
          orderBy: { revision: 'desc' },
        });
        if (!prev) {
          failed += 1;
          continue;
        }
        await restoreTranslationRevision(prev.id, {
          userId: opts.actor?.userId,
          userEmail: opts.actor?.email || opts.actor?.userEmail,
        });
        ok += 1;
      } catch (e) {
        failed += 1;
        if (errors.length < 20) errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  } else {
    throw new Error(`Unknown bulk action: ${opts.action}`);
  }

  const result = { matched: rows.length, ok, failed, errors };
  void dispatchWebhooks(opts.projectId, 'job', {
    action: `bulk.${opts.action}`,
    ...result,
  });
  return result;
}

export type BulkPreviewFilter = {
  languageCode?: string;
  origin?: string;
};

export type BulkPreviewRow = {
  namespace: string;
  identifier: string;
  languageCode: string;
  origin: string;
  reviewStatus: string;
  value: string;
};

export const BULK_PREVIEW_SAMPLE = 10;

/**
 * UX-03: read-only preview of the rows a bulk review action would touch for a
 * (language, origin) filter. Returns the total match count and up to 10 samples.
 */
export async function previewBulk(
  projectId: string,
  filter: BulkPreviewFilter,
): Promise<{ matched: number; sample: BulkPreviewRow[] }> {
  const where: {
    key: { namespace: { projectId: string } };
    languageCode?: string;
    origin?: string;
  } = {
    key: { namespace: { projectId } },
  };
  if (filter.languageCode) where.languageCode = filter.languageCode.toLowerCase();
  if (filter.origin) where.origin = filter.origin;

  const [matched, rows] = await Promise.all([
    prisma.translation.count({ where }),
    prisma.translation.findMany({
      where,
      take: BULK_PREVIEW_SAMPLE,
      orderBy: [{ languageCode: 'asc' }, { keyId: 'asc' }],
      select: {
        languageCode: true,
        origin: true,
        reviewStatus: true,
        value: true,
        key: { select: { identifier: true, namespace: { select: { name: true } } } },
      },
    }),
  ]);

  return {
    matched,
    sample: rows.map((r) => ({
      namespace: r.key.namespace.name,
      identifier: r.key.identifier,
      languageCode: r.languageCode,
      origin: r.origin,
      reviewStatus: r.reviewStatus,
      value: r.value,
    })),
  };
}
