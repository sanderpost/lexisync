/**
 * ED-9: translation-memory suggestions for the editor's Assist panel.
 * Exact/normalized via the hash index; fuzzy via pg_trgm similarity on
 * sourceNormalized (threshold 0.6, top 5). Without pg_trgm the fuzzy
 * query fails and is skipped (remembered for a minute).
 */
import prisma from '@/lib/prisma';
import { hashTmSource, normalizeTmSource } from '@/lib/i18n-intelligence/tm';

export const FUZZY_THRESHOLD = 0.6;
export const FUZZY_LIMIT = 5;

export type TmHit = {
  id: string;
  sourceText: string;
  targetText: string;
  match: 'exact' | 'normalized' | 'fuzzy';
  similarity: number;
  projectScoped: boolean;
};

let fuzzyDownUntil = 0;

/** Tests only. */
export function __resetFuzzyState() {
  fuzzyDownUntil = 0;
}

export async function tmSuggestions(input: {
  organizationId: string;
  projectId: string;
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
}): Promise<{ hits: TmHit[]; fuzzyAvailable: boolean }> {
  const scope = {
    organizationId: input.organizationId,
    OR: [{ projectId: input.projectId }, { projectId: null }],
    sourceLanguage: input.sourceLanguage,
    targetLanguage: input.targetLanguage,
  };
  const hash = hashTmSource(input.sourceText);
  const rows = await prisma.translationMemoryEntry.findMany({
    where: { ...scope, sourceHash: hash },
    select: { id: true, projectId: true, sourceText: true, targetText: true },
    take: 5,
  });
  const hits: TmHit[] = rows
    // Project-scoped entries first.
    .sort((a, b) => Number(b.projectId !== null) - Number(a.projectId !== null))
    .map((r) => ({
      id: r.id,
      sourceText: r.sourceText,
      targetText: r.targetText,
      match: r.sourceText === input.sourceText ? 'exact' : 'normalized',
      similarity: 1,
      projectScoped: r.projectId !== null,
    }));

  if (Date.now() < fuzzyDownUntil) return { hits, fuzzyAvailable: false };
  const normalized = normalizeTmSource(input.sourceText);
  try {
    const [, fuzzy] = await prisma.$transaction([
      prisma.$executeRawUnsafe(`SET LOCAL pg_trgm.similarity_threshold = ${FUZZY_THRESHOLD}`),
      prisma.$queryRaw<
        {
          id: string;
          projectId: string | null;
          sourceText: string;
          targetText: string;
          score: number;
        }[]
      >`SELECT "id", "projectId", "sourceText", "targetText",
               similarity("sourceNormalized", ${normalized})::float8 AS "score"
          FROM "TranslationMemoryEntry"
         WHERE "organizationId" = ${input.organizationId}
           AND ("projectId" = ${input.projectId} OR "projectId" IS NULL)
           AND "sourceLanguage" = ${input.sourceLanguage}
           AND "targetLanguage" = ${input.targetLanguage}
           AND "sourceHash" <> ${hash}
           AND "sourceNormalized" % ${normalized}
         ORDER BY "score" DESC, "id"
         LIMIT ${FUZZY_LIMIT}`,
    ]);
    for (const r of fuzzy) {
      hits.push({
        id: r.id,
        sourceText: r.sourceText,
        targetText: r.targetText,
        match: 'fuzzy',
        similarity: Number(r.score),
        projectScoped: r.projectId !== null,
      });
    }
    return { hits, fuzzyAvailable: true };
  } catch {
    // pg_trgm missing (or the query failed): exact/normalized still work.
    fuzzyDownUntil = Date.now() + 60_000;
    return { hits, fuzzyAvailable: false };
  }
}
