import { createHash } from 'crypto';
import prisma from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { reviewStatusOnWrite } from '@/lib/review-required';

export type ContentOrigin = 'human' | 'ai' | 'memory' | 'sync' | 'import' | 'restore' | 'system';

export type WriteActor = {
  userId?: string | null;
  email?: string | null;
};

export function valueHash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 32);
}

type Tx = Prisma.TransactionClient;

async function nextSourceRevision(tx: Tx, keyId: string): Promise<number> {
  const last = await tx.sourceRevision.findFirst({
    where: { keyId },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  return (last?.revision || 0) + 1;
}

async function nextTranslationRevision(
  tx: Tx,
  keyId: string,
  languageCode: string,
): Promise<number> {
  const last = await tx.translationRevision.findFirst({
    where: { keyId, languageCode },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  return (last?.revision || 0) + 1;
}

export type WriteTranslationInput = {
  projectId: string;
  keyId: string;
  namespaceId?: string;
  languageCode: string;
  value: string;
  origin: ContentOrigin;
  actor?: WriteActor;
  /** When AI-translated, hash of source text used */
  aiSourceHash?: string | null;
  /** Skip creating a new revision if value unchanged (default true) */
  skipIfUnchanged?: boolean;
  referenceLng: string;
  /**
   * Phase 3 provenance JSON (jobId, memoryMatch, confidence, …).
   * Stored on the TranslationRevision row. Not surfaced on Translation head
   * to keep schema churn minimal — the head revision pointer is enough.
   */
  provenance?: Prisma.InputJsonValue | Record<string, unknown>;
  /**
   * Editor v2 (ED-3): 'draft' marks a work-in-progress value (Alt+Enter).
   * Omitted means 'active', exactly as before.
   */
  contentStatus?: 'active' | 'draft';
  /**
   * Editor v2 (ED-8): the revision the client edited. When given and the
   * head moved on (and the text differs), the write is refused with a
   * RevisionConflictError. Omitted (CLI, API, jobs) keeps the old behaviour.
   */
  baseRevisionId?: string | null;
};

export type RevisionConflict = {
  value: string;
  revisionId: string | null;
  authorEmail: string | null;
  at: string | null;
};

/** The translation changed since the client's baseRevisionId (ED-8). */
export class RevisionConflictError extends Error {
  constructor(readonly current: RevisionConflict) {
    super('revision_conflict');
    this.name = 'RevisionConflictError';
  }
}

/** Current head of one (key, language) for a 409 body. */
export async function currentRevisionState(
  tx: Tx,
  keyId: string,
  languageCode: string,
): Promise<RevisionConflict> {
  const t = await tx.translation.findUnique({
    where: { keyId_languageCode: { keyId, languageCode } },
    select: { value: true, currentRevisionId: true },
  });
  const rev = t?.currentRevisionId
    ? await tx.translationRevision.findUnique({
        where: { id: t.currentRevisionId },
        select: { actorEmail: true, createdAt: true },
      })
    : null;
  return {
    value: t?.value ?? '',
    revisionId: t?.currentRevisionId ?? null,
    authorEmail: rev?.actorEmail ?? null,
    at: rev?.createdAt ? rev.createdAt.toISOString() : null,
  };
}

export type WriteTranslationResult = {
  translationId: string;
  revisionId: string | null;
  revision: number | null;
  sourceRevisionId: string | null;
  changed: boolean;
  staleMarked: number;
};

/**
 * Single write path for working-copy values:
 * - append TranslationRevision (if changed)
 * - if source language: append SourceRevision + mark other langs stale
 * - update Translation head + state fields
 */
export async function writeTranslationValue(
  input: WriteTranslationInput,
  externalTx?: Tx,
): Promise<WriteTranslationResult> {
  const run = async (tx: Tx): Promise<WriteTranslationResult> => {
    const languageCode = input.languageCode;
    const value = String(input.value);
    const hash = valueHash(value);
    const isSource = languageCode === input.referenceLng;

    const guarded = input.baseRevisionId !== undefined;
    if (guarded) {
      // Lock the row so a concurrent guarded write waits and then sees our head.
      await tx.$queryRaw`SELECT id FROM "Translation" WHERE "keyId" = ${input.keyId} AND "languageCode" = ${languageCode} FOR UPDATE`;
    }
    const existing = await tx.translation.findUnique({
      where: {
        keyId_languageCode: { keyId: input.keyId, languageCode },
      },
    });
    if (
      guarded &&
      (existing?.currentRevisionId ?? null) !== input.baseRevisionId &&
      (existing?.value ?? '') !== value
    ) {
      throw new RevisionConflictError(await currentRevisionState(tx, input.keyId, languageCode));
    }

    if (input.skipIfUnchanged !== false && existing && existing.value === value) {
      // Same text, other status (draft <-> active): flip the flag only, no revision.
      if (input.contentStatus && existing.contentStatus !== input.contentStatus) {
        await tx.translation.update({
          where: { id: existing.id },
          data: { contentStatus: input.contentStatus },
        });
      }
      return {
        translationId: existing.id,
        revisionId: existing.currentRevisionId,
        revision: null,
        sourceRevisionId: existing.basedOnSourceRevisionId,
        changed: false,
        staleMarked: 0,
      };
    }

    let sourceRevisionId: string | null = existing?.basedOnSourceRevisionId || null;
    let staleMarked = 0;

    // P2-05: only a language marked review-required drops a changed value back
    // to unreviewed. The source language is never in that queue. Null (the
    // column default for existing rows) means not required.
    let reviewRequired = false;
    if (!isSource) {
      const lang = await tx.projectLanguage.findUnique({
        where: { projectId_code: { projectId: input.projectId, code: languageCode } },
        select: { reviewRequired: true },
      });
      reviewRequired = lang?.reviewRequired === true;
    }
    const nextReviewStatus = reviewStatusOnWrite({
      reviewRequired,
      origin: input.origin,
      existingStatus: existing?.reviewStatus,
      changed: true,
    });

    if (isSource) {
      const rev = await nextSourceRevision(tx, input.keyId);
      const src = await tx.sourceRevision.create({
        data: {
          projectId: input.projectId,
          keyId: input.keyId,
          languageCode,
          revision: rev,
          value,
          valueHash: hash,
          origin: input.origin,
          actorUserId: input.actor?.userId || null,
          actorEmail: input.actor?.email || null,
        },
      });
      sourceRevisionId = src.id;

      // Source change → all other language rows for this key become stale
      const marked = await tx.translation.updateMany({
        where: {
          keyId: input.keyId,
          languageCode: { not: languageCode },
        },
        data: { stale: true },
      });
      staleMarked = marked.count;

      // Open quality issues for stale targets that already exist (deduped)
      const targets = await tx.translation.findMany({
        where: { keyId: input.keyId, languageCode: { not: languageCode } },
        select: { languageCode: true },
      });
      for (const t of targets) {
        const open = await tx.qualityIssue.findFirst({
          where: {
            projectId: input.projectId,
            keyId: input.keyId,
            languageCode: t.languageCode,
            code: 'stale_target',
            status: 'open',
          },
          select: { id: true },
        });
        if (open) continue;
        await tx.qualityIssue.create({
          data: {
            projectId: input.projectId,
            keyId: input.keyId,
            languageCode: t.languageCode,
            code: 'stale_target',
            severity: 'warning',
            message: 'Source changed; target may need update',
            meta: { sourceRevisionId: src.id },
            status: 'open',
          },
        });
      }
    } else {
      // Bind to latest source revision when translating
      const latestSrc = await tx.sourceRevision.findFirst({
        where: { keyId: input.keyId },
        orderBy: { revision: 'desc' },
        select: { id: true },
      });
      if (latestSrc) sourceRevisionId = latestSrc.id;
    }

    const tRev = await nextTranslationRevision(tx, input.keyId, languageCode);
    const translation =
      existing ||
      (await tx.translation.create({
        data: {
          keyId: input.keyId,
          languageCode,
          value,
          isReference: isSource,
          origin: input.origin,
          contentStatus: input.contentStatus ?? 'active',
          reviewStatus: nextReviewStatus,
          stale: false,
          aiSourceHash: input.aiSourceHash ?? null,
          basedOnSourceRevisionId: sourceRevisionId,
        },
      }));

    const tr = await tx.translationRevision.create({
      data: {
        projectId: input.projectId,
        keyId: input.keyId,
        translationId: translation.id,
        languageCode,
        revision: tRev,
        value,
        valueHash: hash,
        origin: input.origin,
        actorUserId: input.actor?.userId || null,
        actorEmail: input.actor?.email || null,
        sourceRevisionId,
        ...(input.provenance !== undefined
          ? { provenance: input.provenance as Prisma.InputJsonValue }
          : {}),
      },
    });

    const updated = await tx.translation.update({
      where: { id: translation.id },
      data: {
        value,
        isReference: isSource,
        origin: input.origin,
        contentStatus: input.contentStatus ?? 'active',
        reviewStatus: nextReviewStatus,
        stale: false,
        currentRevisionId: tr.id,
        basedOnSourceRevisionId: sourceRevisionId,
        aiSourceHash:
          input.aiSourceHash !== undefined
            ? input.aiSourceHash
            : isSource
              ? null
              : existing?.aiSourceHash,
      },
    });

    // VAR-06: a changed Base value marks dependent variant overrides stale.
    // Skipped for same-value rewrites (e.g. revision backfill). Fast path
    // returns immediately for projects without variants / partial mocks.
    if (!existing || existing.value !== value) {
      const { markVariantOverridesStaleOnBaseEdit } = await import('@/lib/variant-quality');
      await markVariantOverridesStaleOnBaseEdit(tx, {
        projectId: input.projectId,
        keyId: input.keyId,
        languageCode,
        isSourceLanguage: isSource,
      });
    }

    // Resolve open stale issues for this key+lang when target updated
    if (!isSource) {
      await tx.qualityIssue.updateMany({
        where: {
          projectId: input.projectId,
          keyId: input.keyId,
          languageCode,
          code: 'stale_target',
          status: 'open',
        },
        data: { status: 'resolved', resolvedAt: new Date() },
      });
    }

    return {
      translationId: updated.id,
      revisionId: tr.id,
      revision: tRev,
      sourceRevisionId,
      changed: true,
      staleMarked,
    };
  };

  if (externalTx) return run(externalTx);
  return prisma.$transaction(run).then(async (result) => {
    // Phase 3 source-write hook: when a source-language value changes,
    // best-effort enqueue an auto-translate job. Must never block or fail
    // the write itself — all errors are swallowed and logged.
    // Only a source-language write is a source write. Target writes (also
    // clearing one) carry the bound source revision id, and must never start
    // an auto-translate job that refills what was just cleared (BUG-04).
    if (result.changed && result.sourceRevisionId && input.languageCode === input.referenceLng) {
      const sourceRevisionId = result.sourceRevisionId;
      const projectId = input.projectId;
      void import('@/lib/i18n-intelligence/jobs')
        .then((m) => m.enqueueAutoTranslateForSourceRevision({ projectId, sourceRevisionId }))
        .catch((err) => {
          // eslint-disable-next-line no-console
          console.error('[auto-translate enqueue]', err);
        });
    }
    // P2-07: new unreviewed target text may push the review queue over its limit (throttled).
    if (result.changed && input.languageCode !== input.referenceLng) {
      const projectId = input.projectId;
      void import('@/lib/notification-events')
        .then((m) => m.checkReviewQueue(projectId))
        .catch(() => undefined);
    }
    return result;
  });
}

/** Ensure key exists; return id. */
export async function ensureKey(
  projectId: string,
  namespaceName: string,
  identifier: string,
  tx?: Tx,
): Promise<{ keyId: string; namespaceId: string }> {
  const db = tx || prisma;
  let ns = await db.namespace.findFirst({ where: { projectId, name: namespaceName } });
  if (!ns) {
    ns = await db.namespace.create({ data: { projectId, name: namespaceName } });
  }
  let key = await db.key.findFirst({
    where: { namespaceId: ns.id, identifier },
  });
  if (!key) {
    key = await db.key.create({ data: { namespaceId: ns.id, identifier } });
  }
  return { keyId: key.id, namespaceId: ns.id };
}
