import type { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { auditLogData } from '@/lib/audit-log';
import { ensureKey, writeTranslationValue } from '@/lib/revisions';
import {
  classifyImportValue,
  countStates,
  strategyApplies,
  type ImportContentStatus,
  type ImportEntry,
  type ImportState,
  type ImportStrategy,
} from '@/lib/import-plan';

type Tx = Prisma.TransactionClient;

export type PreviewRow = {
  namespace: string;
  key: string;
  language: string;
  value: string;
  state: ImportState;
  /** Null when the project has no row yet. */
  current: string | null;
};

type Head = {
  id: string;
  languageCode: string;
  value: string;
  currentRevisionId: string | null;
  contentStatus: string;
  reviewStatus: string;
  origin: string;
  stale: boolean;
  basedOnSourceRevisionId: string | null;
};

type KeyHead = { keyId: string; byLang: Map<string, Head> };

const rowId = (namespace: string, key: string) => `${namespace}\0${key}`;

async function loadHeads(tx: Tx, projectId: string, entries: readonly ImportEntry[]) {
  const namespaces = [...new Set(entries.map((entry) => entry.namespace))];
  const keys = await tx.key.findMany({
    where: { namespace: { projectId, name: { in: namespaces } } },
    select: {
      id: true,
      identifier: true,
      namespace: { select: { name: true } },
      translations: {
        select: {
          id: true,
          languageCode: true,
          value: true,
          currentRevisionId: true,
          contentStatus: true,
          reviewStatus: true,
          origin: true,
          stale: true,
          basedOnSourceRevisionId: true,
        },
      },
    },
  });
  const index = new Map<string, KeyHead>();
  const knownNamespaces = new Set<string>();
  for (const key of keys) {
    knownNamespaces.add(key.namespace.name);
    const byLang = new Map<string, Head>();
    for (const translation of key.translations) byLang.set(translation.languageCode, translation);
    index.set(rowId(key.namespace.name, key.identifier), { keyId: key.id, byLang });
  }
  return { index, knownNamespaces };
}

function classifyAll(entries: readonly ImportEntry[], index: Map<string, KeyHead>) {
  return entries.map((entry) => {
    const head = index.get(rowId(entry.namespace, entry.key))?.byLang.get(entry.language) ?? null;
    const state = classifyImportValue(head ? head.value : null, entry.value, entry.fileConflict);
    const row: PreviewRow = {
      namespace: entry.namespace,
      key: entry.key,
      language: entry.language,
      value: entry.value,
      state,
      current: head ? head.value : null,
    };
    return { entry, head, state, row };
  });
}

export async function previewImport(projectId: string, entries: readonly ImportEntry[]) {
  return prisma.$transaction(async (tx) => {
    const { index } = await loadHeads(tx, projectId, entries);
    const classified = classifyAll(entries, index);
    return {
      counts: countStates(classified.map((row) => row.state)),
      rows: classified.map((row) => row.row),
    };
  });
}

export type ApplyInput = {
  projectId: string;
  entries: readonly ImportEntry[];
  strategy: ImportStrategy;
  contentStatus: ImportContentStatus;
  actor: { userId?: string | null; email?: string | null };
  filename?: string | null;
  format?: string | null;
};

export async function applyImport(input: ApplyInput) {
  const result = await prisma.$transaction(
    async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: input.projectId },
        select: { id: true, referenceLng: true },
      });
      if (!project) throw new Error('Project not found');
      const referenceLng = project.referenceLng || 'en';
      const { index, knownNamespaces } = await loadHeads(tx, input.projectId, input.entries);
      const classified = classifyAll(input.entries, index);
      const writing = classified.filter((row) => strategyApplies(input.strategy, row.state));

      const languages = await tx.projectLanguage.findMany({
        where: { projectId: input.projectId },
        select: { code: true },
      });
      const knownLanguages = new Set(languages.map((language) => language.code));
      const createdLanguages: string[] = [];
      for (const code of new Set(writing.map((row) => row.entry.language))) {
        if (knownLanguages.has(code)) continue;
        await tx.projectLanguage.create({
          data: {
            projectId: input.projectId,
            code,
            name: code,
            isSource: code === referenceLng,
          },
        });
        knownLanguages.add(code);
        createdLanguages.push(code);
      }

      const createdNamespaces: string[] = [];
      const entryRows: Prisma.ImportBatchEntryCreateWithoutBatchInput[] = [];
      const sourceRevisionIds: string[] = [];

      for (const row of writing) {
        if (!knownNamespaces.has(row.entry.namespace)) {
          knownNamespaces.add(row.entry.namespace);
          createdNamespaces.push(row.entry.namespace);
        }
        const slot = index.get(rowId(row.entry.namespace, row.entry.key));
        const createdKey = !slot;
        const staleBefore =
          row.entry.language === referenceLng
            ? [...(slot?.byLang.values() ?? [])]
                .filter(
                  (translation) => translation.languageCode !== referenceLng && !translation.stale,
                )
                .map((translation) => translation.languageCode)
            : [];
        const { keyId } = await ensureKey(input.projectId, row.entry.namespace, row.entry.key, tx);
        if (!slot)
          index.set(rowId(row.entry.namespace, row.entry.key), { keyId, byLang: new Map() });
        const written = await writeTranslationValue(
          {
            projectId: input.projectId,
            keyId,
            languageCode: row.entry.language,
            value: row.entry.value,
            origin: 'import',
            actor: { userId: input.actor.userId, email: input.actor.email },
            referenceLng,
            contentStatus: input.contentStatus,
          },
          tx,
        );
        if (!written.changed || !written.revisionId) {
          if (createdKey) {
            entryRows.push({
              keyId,
              languageCode: row.entry.language,
              createdKey: true,
              createdTranslation: false,
              staleBefore: [],
            });
          }
          continue;
        }
        if (row.entry.language === referenceLng && written.sourceRevisionId) {
          sourceRevisionIds.push(written.sourceRevisionId);
        }
        entryRows.push({
          keyId,
          languageCode: row.entry.language,
          translationId: written.translationId,
          previousRevisionId: row.head?.currentRevisionId ?? null,
          appliedRevisionId: written.revisionId,
          previousContentStatus: row.head?.contentStatus ?? null,
          previousReviewStatus: row.head?.reviewStatus ?? null,
          previousOrigin: row.head?.origin ?? null,
          previousStale: row.head?.stale ?? null,
          previousBasedOnSourceRevisionId: row.head?.basedOnSourceRevisionId ?? null,
          createdTranslation: !row.head,
          createdKey,
          createdSourceRevisionId:
            row.entry.language === referenceLng ? written.sourceRevisionId : null,
          staleBefore,
        });
      }

      const batch = await tx.importBatch.create({
        data: {
          projectId: input.projectId,
          actorUserId: input.actor.userId || null,
          actorEmail: input.actor.email || null,
          strategy: input.strategy,
          contentStatus: input.contentStatus,
          filename: input.filename || null,
          format: input.format || null,
          createdNamespaces,
          createdLanguages,
          entries: { create: entryRows },
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: auditLogData({
          action: 'project.import',
          actorUserId: input.actor.userId,
          actorEmail: input.actor.email,
          meta: {
            projectId: input.projectId,
            batchId: batch.id,
            strategy: input.strategy,
            contentStatus: input.contentStatus,
            written: entryRows.length,
            skipped: classified.length - entryRows.length,
          },
        }),
      });
      return {
        batchId: batch.id,
        counts: countStates(classified.map((row) => row.state)),
        written: entryRows.length,
        skipped: classified.length - entryRows.length,
        sourceRevisionIds,
      };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );

  for (const sourceRevisionId of result.sourceRevisionIds) {
    void import('@/lib/i18n-intelligence/jobs')
      .then((mod) =>
        mod.enqueueAutoTranslateForSourceRevision({ projectId: input.projectId, sourceRevisionId }),
      )
      .catch(() => undefined);
  }
  if (result.written > 0) {
    void import('@/lib/notification-events')
      .then((mod) => mod.checkReviewQueue(input.projectId))
      .catch(() => undefined);
  }
  return {
    batchId: result.batchId,
    counts: result.counts,
    written: result.written,
    skipped: result.skipped,
  };
}

export async function undoImport(opts: {
  projectId: string;
  batchId: string;
  actor: { userId?: string | null; email?: string | null };
}): Promise<{ ok: true; restored: number } | { ok: false; status: number; error: string }> {
  try {
    const restored = await prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "ImportBatch"
          WHERE id = ${opts.batchId} AND "projectId" = ${opts.projectId}
          FOR UPDATE
        `;
        if (!locked.length) return { missing: true as const };
        const batch = await tx.importBatch.findFirst({
          where: { id: opts.batchId, projectId: opts.projectId },
          include: { entries: true, project: { select: { referenceLng: true } } },
        });
        if (!batch) return { missing: true as const };
        if (batch.undoneAt) return { undone: true as const };

        const createdKeys = new Set(
          batch.entries.filter((entry) => entry.createdKey).map((e) => e.keyId),
        );
        let count = 0;
        // VAR-06: Base values restored/removed by the undo mark variant overrides stale.
        const variantEdits: { keyId: string; languageCode: string; isSourceLanguage: boolean }[] =
          [];
        const undoReferenceLng = batch.project.referenceLng || 'en';
        for (const entry of batch.entries) {
          if (createdKeys.has(entry.keyId)) continue;
          if (entry.createdTranslation && entry.translationId) {
            const removed = await tx.translation.deleteMany({ where: { id: entry.translationId } });
            if ((removed?.count ?? 1) > 0) {
              variantEdits.push({
                keyId: entry.keyId,
                languageCode: entry.languageCode,
                isSourceLanguage: entry.languageCode === undoReferenceLng,
              });
            }
            count += 1;
          } else if (entry.previousRevisionId && entry.translationId) {
            const revision = await tx.translationRevision.findUnique({
              where: { id: entry.previousRevisionId },
              select: { value: true },
            });
            if (!revision) throw new Error('The previous revision is missing');
            // Partial Prisma mocks in unit tests may lack findUnique; then assume changed.
            const currentRow =
              typeof tx.translation.findUnique === 'function'
                ? await tx.translation.findUnique({
                    where: { id: entry.translationId },
                    select: { value: true },
                  })
                : null;
            if (!currentRow || currentRow.value !== revision.value) {
              variantEdits.push({
                keyId: entry.keyId,
                languageCode: entry.languageCode,
                isSourceLanguage: entry.languageCode === undoReferenceLng,
              });
            }
            await tx.translation.updateMany({
              where: { id: entry.translationId },
              data: {
                value: revision.value,
                currentRevisionId: entry.previousRevisionId,
                contentStatus: entry.previousContentStatus ?? 'active',
                reviewStatus: entry.previousReviewStatus ?? 'unreviewed',
                origin: entry.previousOrigin ?? 'human',
                stale: entry.previousStale ?? false,
                basedOnSourceRevisionId: entry.previousBasedOnSourceRevisionId,
              },
            });
            count += 1;
          }
          if (entry.createdSourceRevisionId) {
            const latest = await tx.sourceRevision.findFirst({
              where: { keyId: entry.keyId },
              orderBy: { revision: 'desc' },
              select: { id: true },
            });
            if (latest?.id === entry.createdSourceRevisionId) {
              await tx.sourceRevision.delete({ where: { id: entry.createdSourceRevisionId } });
            }
            await tx.qualityIssue.deleteMany({
              where: {
                projectId: opts.projectId,
                keyId: entry.keyId,
                code: 'stale_target',
                status: 'open',
                meta: { path: ['sourceRevisionId'], equals: entry.createdSourceRevisionId },
              },
            });
          }
          for (const code of entry.staleBefore) {
            await tx.translation.updateMany({
              where: { keyId: entry.keyId, languageCode: code, stale: true },
              data: { stale: false },
            });
          }
        }
        if (variantEdits.length) {
          const { markVariantOverridesStaleForBaseEdits } = await import('@/lib/variant-quality');
          await markVariantOverridesStaleForBaseEdits(tx, opts.projectId, variantEdits);
        }
        for (const keyId of createdKeys) {
          await tx.key.deleteMany({ where: { id: keyId } });
          count += batch.entries.filter((entry) => entry.keyId === keyId).length;
        }
        for (const name of batch.createdNamespaces) {
          const ns = await tx.namespace.findFirst({
            where: { projectId: opts.projectId, name },
            select: { id: true },
          });
          if (!ns) continue;
          const left = await tx.key.count({ where: { namespaceId: ns.id } });
          if (left === 0) await tx.namespace.delete({ where: { id: ns.id } });
        }
        for (const code of batch.createdLanguages) {
          if (code === (batch.project.referenceLng || 'en')) continue;
          const left = await tx.translation.count({
            where: { languageCode: code, key: { namespace: { projectId: opts.projectId } } },
          });
          if (left === 0) {
            await tx.projectLanguage.deleteMany({
              where: { projectId: opts.projectId, code, isSource: false },
            });
          }
        }
        await tx.importBatch.update({
          where: { id: batch.id },
          data: { undoneAt: new Date() },
        });
        await tx.auditLog.create({
          data: auditLogData({
            action: 'project.import.undo',
            actorUserId: opts.actor.userId,
            actorEmail: opts.actor.email,
            meta: { projectId: opts.projectId, batchId: batch.id, restored: count },
          }),
        });
        return { missing: false as const, undone: false as const, count };
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    if ('missing' in restored && restored.missing) {
      return { ok: false, status: 404, error: 'Import not found' };
    }
    if ('undone' in restored && restored.undone) {
      return { ok: false, status: 409, error: 'This import was already undone' };
    }
    return { ok: true, restored: 'count' in restored ? restored.count : 0 };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Undo failed';
    return { ok: false, status: 409, error: message };
  }
}
