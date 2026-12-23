/**
 * Composable Variants — stale override detection on Base edits and
 * variant quality signals (VAR-06).
 *
 * "variant_stale" and "variant_missing_override" are advisory signals for
 * variant maintenance only. They are never written as Base QualityIssue
 * rows and never feed Base readiness / blockPublishOn in lib/quality.ts.
 */
import prisma from '@/lib/prisma';
import { VariantError } from '@/lib/variants';
import {
  matchSourceTermsInText,
  mergeVariantGlossaryTerms,
  type VariantGlossaryTermLike,
} from '@/lib/variant-ai';

// --- Stale marking on Base edits -----------------------------------------

/** Minimal structural view of a Prisma client / transaction client. */
export type VariantStaleDb = {
  variant?: {
    findMany?: (args: any) => Promise<{ id: string }[]>;
  };
  variantOverride?: {
    updateMany?: (args: any) => Promise<{ count: number }>;
  };
};

export type BaseEditRef = {
  keyId: string;
  languageCode: string;
  /** True when the edited Base value is in the project's source language. */
  isSourceLanguage: boolean;
};

function supportsStaleMarking(db: VariantStaleDb | null | undefined): boolean {
  return (
    typeof db?.variant?.findMany === 'function' &&
    typeof db?.variantOverride?.updateMany === 'function'
  );
}

/**
 * Mark variant overrides stale after Base translation values changed.
 *
 * - Fast path: partial Prisma mocks (no variant.findMany) return immediately;
 *   projects without non-archived variants cost one indexed query.
 * - Source-language edit: every language override of keyId on every
 *   non-archived variant becomes stale.
 * - Target-language edit: only (keyId, languageCode) overrides become stale.
 *
 * Never throws into the Base write path: failures are logged and swallowed.
 */
export async function markVariantOverridesStaleForBaseEdits(
  db: VariantStaleDb,
  projectId: string,
  edits: BaseEditRef[],
): Promise<number> {
  if (!edits.length) return 0;
  if (!supportsStaleMarking(db)) return 0;
  try {
    const variants = await db.variant!.findMany!({
      where: { projectId, archivedAt: null },
      select: { id: true },
    });
    if (!variants.length) return 0;
    const variantIds = variants.map((v) => v.id);

    const sourceKeyIds = new Set<string>();
    const targetPairs = new Map<string, { keyId: string; languageCode: string }>();
    for (const e of edits) {
      if (e.isSourceLanguage) sourceKeyIds.add(e.keyId);
      else targetPairs.set(e.keyId + '::' + e.languageCode, e);
    }

    let count = 0;
    if (sourceKeyIds.size) {
      const r = await db.variantOverride!.updateMany!({
        where: {
          variantId: { in: variantIds },
          keyId: { in: Array.from(sourceKeyIds) },
          stale: false,
        },
        data: { stale: true },
      });
      count += r.count;
    }
    const pairs = Array.from(targetPairs.values()).filter((p) => !sourceKeyIds.has(p.keyId));
    if (pairs.length) {
      const r = await db.variantOverride!.updateMany!({
        where: {
          variantId: { in: variantIds },
          stale: false,
          OR: pairs.map((p) => ({ keyId: p.keyId, languageCode: p.languageCode })),
        },
        data: { stale: true },
      });
      count += r.count;
    }
    return count;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[variant stale marking]', err);
    return 0;
  }
}

/** Single-edit convenience wrapper around markVariantOverridesStaleForBaseEdits. */
export async function markVariantOverridesStaleOnBaseEdit(
  db: VariantStaleDb,
  input: { projectId: string } & BaseEditRef,
): Promise<number> {
  return markVariantOverridesStaleForBaseEdits(db, input.projectId, [
    {
      keyId: input.keyId,
      languageCode: input.languageCode,
      isSourceLanguage: input.isSourceLanguage,
    },
  ]);
}

// --- Variant quality evaluation ------------------------------------------

export type VariantStaleOverrideIssue = {
  id: string;
  keyId: string;
  namespace: string;
  identifier: string;
  languageCode: string;
  value: string;
  contentStatus: string;
  reviewStatus: string;
  basedOnBaseRevisionId: string | null;
  kind: 'variant_stale';
};

export type VariantMissingOverrideIssue = {
  keyId: string;
  namespace: string;
  identifier: string;
  languageCode: string;
  matchedTerms: string[];
  kind: 'variant_missing_override';
};

export type EvaluateVariantQualityOptions = {
  languageCode?: string;
};

export type VariantQualityReport = {
  projectId: string;
  variantId: string;
  slug: string;
  languageCode: string | null;
  staleOverrides: VariantStaleOverrideIssue[];
  missingOverrides: VariantMissingOverrideIssue[];
  /** Number of contentStatus "draft" overrides awaiting activation/review. */
  draftOverrides: number;
  summary: { staleCount: number; missingCount: number; draftCount: number };
};

/**
 * Evaluate advisory variant maintenance signals:
 * - staleOverrides: overrides with stale: true.
 * - missingOverrides: Base keys whose source text matches a variant glossary
 *   sourceTerm (incl. inherited parent terms, VAR-05 matcher) where the
 *   variant has no override for (keyId, languageCode) and, for child
 *   variants, the active parent has no active override for that pair either.
 * - draftOverrides: count of draft overrides.
 */
export async function evaluateVariantQuality(
  projectId: string,
  variantId: string,
  options?: EvaluateVariantQualityOptions,
): Promise<VariantQualityReport> {
  const languageFilter = options?.languageCode?.trim() || undefined;

  const [project, variant] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, referenceLng: true, languages: { select: { code: true } } },
    }),
    prisma.variant.findUnique({
      where: { id: variantId },
      include: {
        glossaryTerms: { where: { enabled: true } },
        parent: { include: { glossaryTerms: { where: { enabled: true } } } },
      },
    }),
  ]);
  if (!project) throw new VariantError('not_found', 'Project not found', 404);
  if (!variant || variant.projectId !== projectId) {
    throw new VariantError('not_found', 'Variant "' + variantId + '" not found', 404);
  }

  const referenceLng = project.referenceLng || 'en';
  const langWhere = languageFilter ? { languageCode: languageFilter } : {};

  const [staleRows, draftOverrides, ownOverrides] = await Promise.all([
    prisma.variantOverride.findMany({
      where: { variantId: variant.id, stale: true, ...langWhere },
      select: {
        id: true,
        keyId: true,
        languageCode: true,
        value: true,
        contentStatus: true,
        reviewStatus: true,
        basedOnBaseRevisionId: true,
        key: { select: { identifier: true, namespace: { select: { name: true } } } },
      },
      orderBy: [{ keyId: 'asc' }, { languageCode: 'asc' }],
    }),
    prisma.variantOverride.count({
      where: { variantId: variant.id, contentStatus: 'draft', ...langWhere },
    }),
    prisma.variantOverride.findMany({
      where: { variantId: variant.id, ...langWhere },
      select: { keyId: true, languageCode: true },
    }),
  ]);

  const staleOverrides: VariantStaleOverrideIssue[] = staleRows.map((r) => ({
    id: r.id,
    keyId: r.keyId,
    namespace: r.key.namespace.name,
    identifier: r.key.identifier,
    languageCode: r.languageCode,
    value: r.value,
    contentStatus: r.contentStatus,
    reviewStatus: r.reviewStatus,
    basedOnBaseRevisionId: r.basedOnBaseRevisionId,
    kind: 'variant_stale',
  }));

  const covered = new Set(ownOverrides.map((o) => o.keyId + '::' + o.languageCode));
  const activeParent = variant.parent && variant.parent.archivedAt === null ? variant.parent : null;
  if (activeParent) {
    const parentActive = await prisma.variantOverride.findMany({
      where: { variantId: activeParent.id, contentStatus: 'active', ...langWhere },
      select: { keyId: true, languageCode: true },
    });
    for (const o of parentActive) covered.add(o.keyId + '::' + o.languageCode);
  }

  const parentTerms = activeParent ? activeParent.glossaryTerms : [];
  const mergedGlossary: VariantGlossaryTermLike[] = mergeVariantGlossaryTerms(
    variant.glossaryTerms,
    parentTerms,
  );

  const missingOverrides: VariantMissingOverrideIssue[] = [];
  if (mergedGlossary.length) {
    const observed = await prisma.translation.findMany({
      where: { key: { namespace: { projectId } } },
      select: { languageCode: true },
      distinct: ['languageCode'],
    });
    const languages = languageFilter
      ? [languageFilter]
      : Array.from(
          new Set([
            referenceLng,
            ...project.languages.map((l) => l.code),
            ...observed.map((o) => o.languageCode),
          ]),
        ).sort();

    const keys = await prisma.key.findMany({
      where: { namespace: { projectId } },
      select: {
        id: true,
        identifier: true,
        namespace: { select: { name: true } },
        translations: {
          where: { languageCode: referenceLng },
          select: { value: true },
        },
      },
      orderBy: [{ namespace: { name: 'asc' } }, { identifier: 'asc' }],
    });

    for (const k of keys) {
      const sourceValue = k.translations[0]?.value ?? '';
      const matchedTerms = matchSourceTermsInText(sourceValue, mergedGlossary);
      if (!matchedTerms.length) continue;
      for (const lang of languages) {
        if (covered.has(k.id + '::' + lang)) continue;
        missingOverrides.push({
          keyId: k.id,
          namespace: k.namespace.name,
          identifier: k.identifier,
          languageCode: lang,
          matchedTerms,
          kind: 'variant_missing_override',
        });
      }
    }
  }

  return {
    projectId,
    variantId: variant.id,
    slug: variant.slug,
    languageCode: languageFilter ?? null,
    staleOverrides,
    missingOverrides,
    draftOverrides,
    summary: {
      staleCount: staleOverrides.length,
      missingCount: missingOverrides.length,
      draftCount: draftOverrides,
    },
  };
}

/** Resolve a variant by (projectId, slug), then evaluate. 404 on unknown slug. */
export async function evaluateVariantQualityBySlug(
  projectId: string,
  slug: string,
  options?: EvaluateVariantQualityOptions,
): Promise<VariantQualityReport> {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true },
  });
  if (!variant) throw new VariantError('not_found', 'Variant "' + slug + '" not found', 404);
  return evaluateVariantQuality(projectId, variant.id, options);
}
