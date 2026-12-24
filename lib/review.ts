import prisma from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit-log';
import { writeTranslationValue } from '@/lib/revisions';
import { dispatchWebhooks } from '@/lib/webhooks';
import { upsertTmFromApproved } from '@/lib/i18n-intelligence/tm-store';

export type ReviewAction = 'approve' | 'reject' | 'reopen' | 'edit_and_approve';

/** A reject reason, trimmed and capped. Empty means no reason was given. */
export function reviewReasonText(reason: string | null | undefined): string | null {
  if (typeof reason !== 'string') return null;
  const trimmed = reason.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 2000);
}

export type ReviewResult = {
  translationId: string;
  reviewStatus: string;
  approvedRevisionId: string | null;
  currentRevisionId: string | null;
};

/**
 * Review-lite: approval is always tied to currentRevisionId at action time.
 * edit_and_approve writes a new revision then approves that head.
 */
export async function applyReview(opts: {
  projectId: string;
  translationId?: string;
  keyId?: string;
  languageCode?: string;
  action: ReviewAction;
  /** Required for edit_and_approve */
  value?: string;
  actor?: { userId?: string | null; email?: string | null };
  /** Editor v2 (ED-11): approve also clears stale, like a single approve in the editor. */
  clearStale?: boolean;
  /** P2-05: why this value was rejected. Ignored for other actions. */
  reason?: string | null;
}): Promise<ReviewResult> {
  let translation = opts.translationId
    ? await prisma.translation.findUnique({ where: { id: opts.translationId } })
    : null;

  if (!translation && opts.keyId && opts.languageCode) {
    translation = await prisma.translation.findUnique({
      where: {
        keyId_languageCode: {
          keyId: opts.keyId,
          languageCode: opts.languageCode.toLowerCase(),
        },
      },
    });
  }
  if (!translation) throw new Error('Translation not found');

  // Ensure belongs to project
  const key = await prisma.key.findUnique({
    where: { id: translation.keyId },
    include: { namespace: true },
  });
  if (!key || key.namespace.projectId !== opts.projectId) {
    throw new Error('Translation not in project');
  }

  const project = await prisma.project.findUniqueOrThrow({
    where: { id: opts.projectId },
    select: { referenceLng: true, organizationId: true },
  });

  if (opts.action === 'edit_and_approve') {
    if (typeof opts.value !== 'string') throw new Error('value required for edit_and_approve');
    // BUG-04: an empty translation can never be approved.
    if (!opts.value.trim()) throw new Error('Cannot approve an empty translation');
    const written = await writeTranslationValue({
      projectId: opts.projectId,
      keyId: translation.keyId,
      languageCode: translation.languageCode,
      value: opts.value,
      origin: 'human',
      referenceLng: project.referenceLng || 'en',
      actor: opts.actor,
      skipIfUnchanged: false,
    });
    translation = await prisma.translation.update({
      where: { id: written.translationId },
      data: {
        reviewStatus: 'approved',
        approvedRevisionId: written.revisionId,
        reviewReason: null,
        stale: false,
      },
    });
  } else if (opts.action === 'approve') {
    if (!translation.currentRevisionId) {
      throw new Error('No current revision to approve');
    }
    // BUG-04: an empty translation can never be approved.
    if (!translation.value?.trim()) {
      throw new Error('Cannot approve an empty translation');
    }
    translation = await prisma.translation.update({
      where: { id: translation.id },
      data: {
        reviewStatus: 'approved',
        // BUG-04: approving a draft promotes it to active.
        contentStatus: 'active',
        approvedRevisionId: translation.currentRevisionId,
        reviewReason: null,
        ...(opts.clearStale ? { stale: false } : {}),
      },
    });
  } else if (opts.action === 'reject') {
    translation = await prisma.translation.update({
      where: { id: translation.id },
      data: {
        reviewStatus: 'rejected',
        reviewReason: reviewReasonText(opts.reason),
        // keep approvedRevisionId as last known good (if any)
      },
    });
  } else if (opts.action === 'reopen') {
    translation = await prisma.translation.update({
      where: { id: translation.id },
      data: {
        reviewStatus: 'unreviewed',
        approvedRevisionId: null,
        reviewReason: null,
      },
    });
  } else {
    throw new Error(`Unknown action: ${opts.action}`);
  }

  // Phase 3: best-effort TM growth on approve. Pull the reference-language
  // value for the same key (the source) and the approved value, then
  // upsert a TM entry scoped to this project. Never blocks the approval.
  if (translation.reviewStatus === 'approved') {
    void upsertApprovedTranslationToTm({
      projectId: opts.projectId,
      organizationId: project.organizationId,
      keyId: translation.keyId,
      languageCode: translation.languageCode,
      referenceLng: project.referenceLng || 'en',
      approvedRevisionId: translation.approvedRevisionId,
      // For edit_and_approve the brand-new value is in opts.value; for
      // approve, the value comes from the current revision row.
      overrideValue: opts.action === 'edit_and_approve' ? opts.value : undefined,
    }).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[review→TM upsert]', err);
    });
  }

  const reason = opts.action === 'reject' ? reviewReasonText(opts.reason) : null;
  const event = {
    action: opts.action,
    translationId: translation.id,
    keyId: translation.keyId,
    languageCode: translation.languageCode,
    reviewStatus: translation.reviewStatus,
    approvedRevisionId: translation.approvedRevisionId,
    currentRevisionId: translation.currentRevisionId,
    reason,
    actor: opts.actor || null,
  };
  void dispatchWebhooks(opts.projectId, 'review', event);
  // The review already happened. A failed audit row must not undo it.
  await writeAuditLog({
    action: `review.${opts.action}`,
    actorUserId: opts.actor?.userId,
    actorEmail: opts.actor?.email,
    meta: {
      projectId: opts.projectId,
      translationId: event.translationId,
      keyId: event.keyId,
      languageCode: event.languageCode,
      reviewStatus: event.reviewStatus,
      reason,
    },
  });

  return {
    translationId: translation.id,
    reviewStatus: translation.reviewStatus,
    approvedRevisionId: translation.approvedRevisionId,
    currentRevisionId: translation.currentRevisionId,
  };
}

export async function bulkReview(opts: {
  projectId: string;
  action: ReviewAction;
  filter: {
    languageCode?: string;
    namespace?: string;
    origin?: string;
    reviewStatus?: string;
    stale?: boolean;
    keyIds?: string[];
    /** Editor v2 (ED-11): exactly these (key × language) pairs. */
    pairs?: { keyId: string; languageCode: string }[];
  };
  actor?: { userId?: string | null; email?: string | null };
  limit?: number;
  clearStale?: boolean;
}) {
  const where: {
    key: { namespace: { projectId: string; name?: string } };
    languageCode?: string;
    origin?: string;
    reviewStatus?: string;
    stale?: boolean;
    keyId?: { in: string[] };
    OR?: { keyId: string; languageCode: string }[];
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
  if (opts.filter.pairs?.length) where.OR = opts.filter.pairs;

  const rows = await prisma.translation.findMany({
    where,
    take: opts.limit || 500,
    select: { id: true },
  });

  let ok = 0;
  let failed = 0;
  const errors: string[] = [];
  for (const r of rows) {
    try {
      await applyReview({
        projectId: opts.projectId,
        translationId: r.id,
        action: opts.action,
        actor: opts.actor,
        clearStale: opts.clearStale,
      });
      ok += 1;
    } catch (e) {
      failed += 1;
      if (errors.length < 20) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  }
  return { matched: rows.length, ok, failed, errors };
}

/**
 * Internal helper: pull the source (reference-language) value for the
 * approved translation's key plus the approved target value, then upsert
 * a project-scoped TM entry. Silent on missing source — the reference
 * language might not be set yet for a brand-new project.
 *
 * Exported to keep the test surface honest: tests can exercise the
 * pure mapping without going through Prisma.
 */
export async function upsertApprovedTranslationToTm(opts: {
  projectId: string;
  organizationId: string;
  keyId: string;
  languageCode: string;
  referenceLng: string;
  approvedRevisionId: string | null;
  overrideValue?: string;
}): Promise<void> {
  // Target text: prefer the override (edit_and_approve) else the approved revision.
  let targetText = opts.overrideValue;
  if (typeof targetText !== 'string') {
    if (!opts.approvedRevisionId) return;
    const rev = await prisma.translationRevision.findUnique({
      where: { id: opts.approvedRevisionId },
      select: { value: true },
    });
    if (!rev || typeof rev.value !== 'string') return;
    targetText = rev.value;
  }
  // Source text: the reference-language translation for this key.
  const sourceRow = await prisma.translation.findUnique({
    where: { keyId_languageCode: { keyId: opts.keyId, languageCode: opts.referenceLng } },
    select: { value: true },
  });
  const sourceText = sourceRow?.value;
  if (typeof sourceText !== 'string' || sourceText.length === 0) return;
  if (opts.languageCode === opts.referenceLng) return; // don't self-upsert the reference

  await upsertTmFromApproved({
    organizationId: opts.organizationId,
    projectId: opts.projectId,
    sourceLanguage: opts.referenceLng,
    targetLanguage: opts.languageCode,
    sourceText,
    targetText,
    approvedRevisionId: opts.approvedRevisionId,
  });
}
