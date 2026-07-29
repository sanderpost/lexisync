/**
 * Translation memory DB helpers (Phase 3).
 *
 * Pure I/O wrappers around `TranslationMemoryEntry`. Hashes / normalization
 * live in `tm.ts` so they stay unit-testable; this module is what the job
 * runner actually calls.
 *
 * Lookup preference: project-scoped entry first, then org-wide. Equality
 * is on the (orgId, projectId?, srcLang, tgtLang, sourceHash) tuple.
 */
import { createHash } from 'node:crypto';
import prisma from '@/lib/prisma';
import { hashTmSource, normalizeTmSource } from './tm';

export type TmLookupInput = {
  organizationId: string;
  projectId: string | null;
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
};

export type TmLookupRow = {
  id: string;
  projectId: string | null;
  organizationId: string;
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  sourceNormalized: string;
  sourceHash: string;
  targetText: string;
  targetHash: string;
  confidence: string;
  approvedRevisionId: string | null;
  hitCount: number;
};

export type TmLookupResult = {
  /** exact hash match (raw source text matches via normalized hash) */
  match: 'exact' | 'normalized' | null;
  row: TmLookupRow | null;
};

/**
 * Exact-hash lookup. Project-scoped entry first, then org-wide fallback.
 */
export async function lookupTmExact(input: TmLookupInput): Promise<TmLookupRow | null> {
  const hash = hashTmSource(input.sourceText);
  return findByHash({
    organizationId: input.organizationId,
    projectId: input.projectId,
    sourceLanguage: input.sourceLanguage,
    targetLanguage: input.targetLanguage,
    sourceHash: hash,
  });
}

/**
 * Normalized-form lookup. When the raw hash doesn't match but the
 * normalized form does (e.g. user trimmed whitespace before lookup),
 * still returns a hit with `confidence: 'normalized'` so the job runner
 * can label the write as medium confidence.
 */
export async function lookupTmNormalized(input: TmLookupInput): Promise<TmLookupRow | null> {
  const exact = await lookupTmExact(input);
  if (exact) return exact;

  // hashTmSource already normalizes before hashing, so the same input
  // gives the same hash — but we still query again to keep the code path
  // explicit and to surface the normalized-hash row when callers want it.
  const normalizedHash = hashTmSource(normalizeTmSource(input.sourceText));
  const exactHash = hashTmSource(input.sourceText);
  if (normalizedHash === exactHash) return null;

  return findByHash({
    organizationId: input.organizationId,
    projectId: input.projectId,
    sourceLanguage: input.sourceLanguage,
    targetLanguage: input.targetLanguage,
    sourceHash: normalizedHash,
  });
}

/**
 * Combined lookup: exact then normalized. The returned `match` field
 * tells the caller whether to label the TM hit as exact or normalized
 * (affects confidence classification in the job runner).
 */
export async function lookupTm(input: TmLookupInput): Promise<TmLookupResult> {
  const exact = await lookupTmExact(input);
  if (exact) return { match: 'exact', row: exact };

  const normalized = await lookupTmNormalized(input);
  return { match: normalized ? 'normalized' : null, row: normalized };
}

/**
 * Upsert a TM entry from an approved human/AI write.
 *
 * Same (orgId, projectId|null, srcLang, tgtLang, sourceHash) collapses to
 * one row. Updates targetText / targetHash / approvedRevisionId on
 * collision.
 */
export async function upsertTmFromApproved(input: {
  organizationId: string;
  projectId: string | null;
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  targetText: string;
  approvedRevisionId?: string | null;
}): Promise<TmLookupRow> {
  const sourceNormalized = normalizeTmSource(input.sourceText);
  const sourceHash = hashTmSource(input.sourceText);
  const targetHash = hash32(input.targetText);

  // The DB unique key includes projectId (nullable), but Prisma's
  // compound-unique input requires a non-null value. We split into two
  // upsert paths (project-scoped, org-wide) so the schema's nullable
  // projectId stays clean and there are no synthetic sentinel strings
  // polluting the table.
  const existing =
    input.projectId === null
      ? await prisma.translationMemoryEntry.findFirst({
          where: {
            organizationId: input.organizationId,
            projectId: null,
            sourceLanguage: input.sourceLanguage,
            targetLanguage: input.targetLanguage,
            sourceHash,
          },
        })
      : await prisma.translationMemoryEntry.findFirst({
          where: {
            organizationId: input.organizationId,
            projectId: input.projectId,
            sourceLanguage: input.sourceLanguage,
            targetLanguage: input.targetLanguage,
            sourceHash,
          },
        });

  const row = existing
    ? await prisma.translationMemoryEntry.update({
        where: { id: existing.id },
        data: {
          targetText: input.targetText,
          targetHash,
          approvedRevisionId: input.approvedRevisionId ?? null,
          sourceText: input.sourceText,
          sourceNormalized,
        },
      })
    : await prisma.translationMemoryEntry.create({
        data: {
          organizationId: input.organizationId,
          projectId: input.projectId,
          sourceLanguage: input.sourceLanguage,
          targetLanguage: input.targetLanguage,
          sourceText: input.sourceText,
          sourceNormalized,
          sourceHash,
          targetText: input.targetText,
          targetHash,
          confidence: 'exact',
          approvedRevisionId: input.approvedRevisionId ?? null,
          hitCount: 0,
        },
      });

  return toLookupRow(row);
}

/**
 * Best-effort hit-counter bump. Failures are non-fatal — the user-visible
 * value has already been written by the caller. Returns the new hitCount
 * or `null` when the row couldn't be found / updated.
 */
export async function bumpTmHitCount(entryId: string): Promise<number | null> {
  try {
    const updated = await prisma.translationMemoryEntry.update({
      where: { id: entryId },
      data: {
        hitCount: { increment: 1 },
        lastHitAt: new Date(),
      },
      select: { hitCount: true },
    });
    return updated.hitCount;
  } catch {
    return null;
  }
}

// ── helpers ─────────────────────────────────────────────────────────────

type RowRaw = {
  id: string;
  projectId: string | null;
  organizationId: string;
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  sourceNormalized: string;
  sourceHash: string;
  targetText: string;
  targetHash: string;
  confidence: string;
  approvedRevisionId: string | null;
  hitCount: number;
};

async function findByHash(input: {
  organizationId: string;
  projectId: string | null;
  sourceLanguage: string;
  targetLanguage: string;
  sourceHash: string;
}): Promise<TmLookupRow | null> {
  // Project-scoped first, then org-wide fallback. A project hit is the
  // common case and a single indexed lookup is faster + simpler than an
  // OR query.
  const projectScoped = input.projectId
    ? await prisma.translationMemoryEntry.findFirst({
        where: {
          organizationId: input.organizationId,
          projectId: input.projectId,
          sourceLanguage: input.sourceLanguage,
          targetLanguage: input.targetLanguage,
          sourceHash: input.sourceHash,
        },
      })
    : null;
  if (projectScoped) return toLookupRow(projectScoped);

  const orgWide = await prisma.translationMemoryEntry.findFirst({
    where: {
      organizationId: input.organizationId,
      projectId: null,
      sourceLanguage: input.sourceLanguage,
      targetLanguage: input.targetLanguage,
      sourceHash: input.sourceHash,
    },
  });
  return orgWide ? toLookupRow(orgWide) : null;
}

function toLookupRow(row: RowRaw): TmLookupRow {
  return {
    id: row.id,
    projectId: row.projectId,
    organizationId: row.organizationId,
    sourceLanguage: row.sourceLanguage,
    targetLanguage: row.targetLanguage,
    sourceText: row.sourceText,
    sourceNormalized: row.sourceNormalized,
    sourceHash: row.sourceHash,
    targetText: row.targetText,
    targetHash: row.targetHash,
    confidence: row.confidence,
    approvedRevisionId: row.approvedRevisionId,
    hitCount: row.hitCount,
  };
}

function hash32(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 32);
}
