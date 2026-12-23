/**
 * Composable Variants — AI candidate discovery, rewrite prompt construction,
 * post-generation validation, and TranslateJob creation (VAR-05).
 */
import prisma from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { findOccurrences } from '@/lib/editor-v2/glossary';
import { checkTranslationPair } from '@/lib/quality-checks';
import {
  classifyGlossaryCompliance,
  findInflectedOccurrence,
  glossaryToPromptBlock,
  type GlossaryInflection,
} from '@/lib/i18n-intelligence/glossary';
import { buildItemContext } from '@/lib/i18n-intelligence/context';
import { styleGuideToPromptBlock } from '@/lib/i18n-intelligence/style';
import { parseAutoTranslateConfig } from '@/lib/i18n-intelligence/policy';
import type {
  GlossaryKind,
  GlossaryTerm,
  JobTrigger,
  StyleGuide,
} from '@/lib/i18n-intelligence/types';
import { getAiSettings } from '@/lib/ai-settings';
import { enqueueOutbox } from '@/lib/outbox';
import { VariantError } from '@/lib/variants';

// ─── Types ───────────────────────────────────────────────────────────────

export type VariantGlossaryTermLike = {
  id: string;
  sourceTerm: string;
  languageCode: string | null;
  targetTerm: string | null;
  kind: string;
  caseSensitive: boolean;
  notes?: string | null;
  enabled?: boolean;
};

export type FindVariantCandidateKeysOptions = {
  keyIds?: string[];
  languages?: string[];
  /** Skip (keyId, languageCode) pairs that already have a non-stale override. Default true. */
  skipExisting?: boolean;
};

export type VariantCandidateKey = {
  keyId: string;
  key: string;
  namespace: string;
  languageCode: string;
  baseValue: string;
  baseRevisionId: string | null;
  sourceValue: string;
  sourceRevisionId: string | null;
  matchedTerms: string[];
};

export type FindVariantCandidateKeysResult = {
  variantId: string;
  variantSlug: string;
  languages: string[];
  candidates: VariantCandidateKey[];
  totalKeys: number;
  totalPairs: number;
};

export type VariantRejectReason =
  | 'empty'
  | 'placeholder_mismatch'
  | 'invalid_message_syntax'
  | 'missing_plural_form'
  | 'markup_mismatch'
  | 'glossary';

export type CreateVariantGenerateJobInput = {
  organizationId: string;
  projectId: string;
  slug: string;
  languages?: string[];
  keyIds?: string[];
  skipExisting?: boolean;
  trigger?: JobTrigger;
  idempotencyKey: string;
  segmentLimit?: number;
  createdById?: string | null;
};

export type CreateVariantGenerateJobResult = {
  jobId: string;
  status: string;
  itemCount: number;
  targetLanguages: string[];
  variantId: string;
  variantSlug: string;
  reused: boolean;
};

// ─── Pure glossary & candidate-matching helpers ──────────────────────────

/**
 * Merge a variant's own glossary terms with its parent variant's glossary terms.
 * Only enabled terms are included. Child terms override parent terms that share
 * the same (sourceTerm case-insensitively, languageCode).
 */
export function mergeVariantGlossaryTerms(
  ownTerms: VariantGlossaryTermLike[],
  parentTerms: VariantGlossaryTermLike[] = [],
): VariantGlossaryTermLike[] {
  const byKey = new Map<string, VariantGlossaryTermLike>();
  const keyOf = (t: VariantGlossaryTermLike) =>
    `${t.sourceTerm.trim().toLowerCase()}::${(t.languageCode ?? '').trim().toLowerCase()}`;

  for (const t of parentTerms) {
    if (t.enabled === false) continue;
    byKey.set(keyOf(t), t);
  }
  for (const t of ownTerms) {
    if (t.enabled === false) continue;
    byKey.set(keyOf(t), t);
  }
  return Array.from(byKey.values());
}

/**
 * Filter merged variant glossary terms to those applicable for `targetLang`
 * (language-specific `languageCode === targetLang` plus global `languageCode === null`),
 * mapped to the intelligence `GlossaryTerm` shape.
 */
export function filterVariantGlossaryForLang(
  terms: VariantGlossaryTermLike[],
  targetLang: string,
): GlossaryTerm[] {
  const out: GlossaryTerm[] = [];
  for (const t of terms) {
    if (t.enabled === false) continue;
    if (t.languageCode && t.languageCode !== targetLang) continue;
    const kind: GlossaryKind =
      t.kind === 'required' || t.kind === 'preferred' || t.kind === 'forbidden'
        ? t.kind
        : 'preferred';
    out.push({
      id: t.id,
      sourceTerm: t.sourceTerm,
      languageCode: t.languageCode,
      targetTerm: t.targetTerm,
      kind,
      caseSensitive: t.caseSensitive,
      notes: t.notes ?? null,
      enabled: t.enabled ?? true,
    });
  }
  return out;
}

const WORD_RE = /[\p{L}\p{N}_]+/gu;

/**
 * Short-word plural match for 3-4 letter single words (e.g. "task" ↔ "tasks",
 * "item" ↔ "items", "city" ↔ "cities") where `findInflectedOccurrence` stays
 * conservative (<5 chars). Case-insensitive only; never matches unrelated words.
 */
function hasShortWordPluralMatch(text: string, term: string): boolean {
  const trimmed = term.trim().toLowerCase();
  if (trimmed.length < 3 || trimmed.length > 4) return false;
  if (!/^[\p{L}]+$/u.test(trimmed)) return false;

  const forms = new Set<string>([`${trimmed}s`, `${trimmed}es`, `${trimmed}en`]);
  if (trimmed.endsWith('y')) {
    forms.add(`${trimmed.slice(0, -1)}ies`);
  }

  for (const m of text.matchAll(WORD_RE)) {
    if (forms.has(m[0].toLowerCase())) return true;
  }
  return false;
}

/**
 * Return the distinct `sourceTerm`s from `terms` that appear in `text` using
 * word-boundary and inflection-aware matching (respecting `caseSensitive` and `enabled`).
 */
export function matchSourceTermsInText(text: string, terms: VariantGlossaryTermLike[]): string[] {
  if (!text.trim() || !terms.length) return [];
  const matched: string[] = [];
  const seen = new Set<string>();

  for (const t of terms) {
    if (t.enabled === false) continue;
    const raw = t.sourceTerm.trim();
    if (!raw) continue;
    const dedupKey = t.caseSensitive ? raw : raw.toLowerCase();
    if (seen.has(dedupKey)) continue;

    const exactHit = findOccurrences(text, raw, t.caseSensitive === true).length > 0;
    const inflectedHit =
      !exactHit &&
      t.caseSensitive !== true &&
      (findInflectedOccurrence(text, raw) !== null || hasShortWordPluralMatch(text, raw));

    if (exactHit || inflectedHit) {
      seen.add(dedupKey);
      matched.push(raw);
    }
  }
  return matched;
}

// ─── Prompt construction & post-generation validation ────────────────────

export type BuildVariantRewriteSystemExtrasInput = {
  variantName: string;
  variantSlug: string;
  targetLang: string;
  referenceLng: string;
  terminologyInstruction?: string | null;
  parentVariantName?: string | null;
  parentTerminologyInstruction?: string | null;
  styleGuide?: StyleGuide | null;
  glossaryTerms?: GlossaryTerm[] | null;
};

/**
 * Build the system-prompt extras for a `variant_generate` AI batch.
 * Instructs the model to rewrite each Base translation naturally and grammatically
 * in `targetLang` without naive string replacement, while preserving placeholders,
 * markup tags, and ICU/plural syntax.
 */
export function buildVariantRewriteSystemExtras(
  input: BuildVariantRewriteSystemExtrasInput,
): string {
  const sections: string[] = [];

  sections.push(
    [
      `Variant terminology rewrite mode (variant: "${input.variantName}", slug: "${input.variantSlug}", target language: ${input.targetLang}).`,
      `Each input value is the existing Base UI translation in ${input.targetLang}${
        input.targetLang !== input.referenceLng
          ? ` (the original ${input.referenceLng} source text is included in per-key context for reference)`
          : ''
      }.`,
      'Rewrite rules:',
      `- Rewrite the entire sentence naturally and grammatically in ${input.targetLang} to fit the variant terminology.`,
      '- Adapt articles, grammatical gender, grammatical cases, verb agreement, vowel harmony, and pluralization naturally for the target language.',
      '- Do NOT perform naive find-and-replace string substitution.',
      '- Strictly preserve all placeholders ({{name}}, {count}, %s, %d, $t(...)), HTML/XML/JSX markup tags (<0>, </0>, <strong>), and ICU/plural syntax ({count, plural, ...}).',
      '- Keep the original meaning, UI brevity, tone, and punctuation.',
    ].join('\n'),
  );

  if (input.parentTerminologyInstruction?.trim()) {
    const label = input.parentVariantName
      ? `Parent variant (${input.parentVariantName}) terminology instruction:`
      : 'Parent variant terminology instruction:';
    sections.push(`${label}\n${input.parentTerminologyInstruction.trim()}`);
  }

  if (input.terminologyInstruction?.trim()) {
    sections.push(
      `Variant (${input.variantName}) terminology instruction:\n${input.terminologyInstruction.trim()}`,
    );
  }

  if (input.styleGuide) {
    const styleBlock = styleGuideToPromptBlock(input.styleGuide);
    if (styleBlock) sections.push(styleBlock);
  }

  if (input.glossaryTerms?.length) {
    const glossaryBlock = glossaryToPromptBlock(input.glossaryTerms);
    if (glossaryBlock) sections.push(glossaryBlock);
  }

  return sections.join('\n\n');
}

export type BuildVariantItemContextInput = {
  identifier: string;
  namespace?: string | null;
  description?: string | null;
  maxLength?: number | null;
  targetLang: string;
  referenceLng: string;
  sourceValue?: string | null;
};

/** Build per-key context for a variant rewrite item, attaching original source text when target !== referenceLng. */
export function buildVariantItemContext(input: BuildVariantItemContextInput): string {
  const base = buildItemContext({
    identifier: input.identifier,
    namespace: input.namespace,
    description: input.description,
    maxLength: input.maxLength,
  });
  if (input.sourceValue && input.targetLang !== input.referenceLng) {
    return `${base}\noriginal source (${input.referenceLng}): ${input.sourceValue}`;
  }
  return base;
}

const VARIANT_BLOCKING_ERROR_CODES = [
  'placeholder_mismatch',
  'invalid_message_syntax',
  'missing_plural_form',
] as const;

/**
 * Post-generation validation for a variant rewrite result.
 * - Checks placeholders, ICU/plural syntax, and markup tags against `baseValue`.
 * - Checks glossary compliance against `sourceLangText` with inflection tolerance.
 */
export function checkVariantTranslation(opts: {
  baseValue: string;
  sourceLangText: string;
  resultText: string;
  glossaryTerms?: GlossaryTerm[];
}): { reason: VariantRejectReason | null; glossaryInflection: GlossaryInflection[] } {
  const { baseValue, sourceLangText, resultText, glossaryTerms = [] } = opts;
  if (!resultText.trim()) {
    return { reason: 'empty', glossaryInflection: [] };
  }

  const findings = checkTranslationPair(baseValue, resultText);
  for (const code of VARIANT_BLOCKING_ERROR_CODES) {
    if (findings.some((f) => f.severity === 'error' && f.code === code)) {
      return { reason: code, glossaryInflection: [] };
    }
  }
  if (findings.some((f) => f.code === 'markup_mismatch')) {
    return { reason: 'markup_mismatch', glossaryInflection: [] };
  }

  if (glossaryTerms.length > 0) {
    const verdict = classifyGlossaryCompliance(resultText, glossaryTerms, sourceLangText);
    if (verdict.kind === 'violation') {
      return { reason: 'glossary', glossaryInflection: [] };
    }
    if (verdict.kind === 'inflection') {
      return { reason: null, glossaryInflection: verdict.inflections };
    }
  }

  return { reason: null, glossaryInflection: [] };
}

// ─── DB-backed candidate discovery ───────────────────────────────────────

/**
 * Discover candidate (keyId, languageCode) pairs for a variant AI generation run.
 *
 * - If `keyIds` is supplied: validates every key belongs to `projectId` and uses them.
 * - Otherwise: scans Base source-language translations for keys matching any enabled
 *   `VariantGlossaryTerm` on this variant (or its non-archived parent).
 * - Target languages default to all configured project languages (including `referenceLng`).
 * - When `skipExisting` is true (default), skips pairs that already have a non-stale
 *   `VariantOverride` on this variant (stale overrides are kept as candidates).
 */
export async function findVariantCandidateKeys(
  projectId: string,
  variantId: string,
  options?: FindVariantCandidateKeysOptions,
): Promise<FindVariantCandidateKeysResult> {
  const skipExisting = options?.skipExisting ?? true;

  const [project, variant] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        referenceLng: true,
        languages: { select: { code: true } },
      },
    }),
    prisma.variant.findUnique({
      where: { id: variantId },
      include: {
        glossaryTerms: { where: { enabled: true } },
        parent: {
          include: {
            glossaryTerms: { where: { enabled: true } },
          },
        },
      },
    }),
  ]);

  if (!project) {
    throw new VariantError('not_found', 'Project not found', 404);
  }
  if (!variant || variant.projectId !== projectId) {
    throw new VariantError('not_found', `Variant "${variantId}" not found`, 404);
  }
  if (variant.archivedAt !== null) {
    throw new VariantError('variant_archived', `Variant "${variant.slug}" is archived`, 409);
  }

  // Union ProjectLanguage + observed translation codes + referenceLng.
  const translationLangRows = await prisma.translation.findMany({
    where: { key: { namespace: { projectId } } },
    select: { languageCode: true },
    distinct: ['languageCode'],
  });
  const configuredLanguages = Array.from(
    new Set([
      project.referenceLng,
      ...project.languages.map((l) => l.code),
      ...translationLangRows.map((r) => r.languageCode),
    ]),
  );
  const configuredSet = new Set(configuredLanguages);

  let targetLanguages: string[];
  if (options?.languages && options.languages.length > 0) {
    const cleaned = Array.from(
      new Set(options.languages.map((l) => l.trim()).filter((l) => l.length > 0)),
    );
    const unknown = cleaned.filter((l) => !configuredSet.has(l));
    if (unknown.length > 0) {
      throw new VariantError(
        'validation_error',
        `Unknown project language(s): ${unknown.join(', ')}`,
        400,
        { unknownLanguages: unknown },
      );
    }
    targetLanguages = cleaned;
  } else {
    targetLanguages = configuredLanguages;
  }

  const parentTerms =
    variant.parent && variant.parent.archivedAt === null ? variant.parent.glossaryTerms : [];
  const mergedGlossary = mergeVariantGlossaryTerms(variant.glossaryTerms, parentTerms);

  const explicitKeyIds =
    options?.keyIds !== undefined
      ? Array.from(new Set(options.keyIds.map((k) => k.trim()).filter(Boolean)))
      : null;

  const languagesToFetch = Array.from(new Set([project.referenceLng, ...targetLanguages]));

  const keys = await prisma.key.findMany({
    where: {
      namespace: { projectId },
      ...(explicitKeyIds !== null ? { id: { in: explicitKeyIds } } : {}),
    },
    select: {
      id: true,
      identifier: true,
      namespace: { select: { name: true } },
      translations: {
        where: { languageCode: { in: languagesToFetch } },
        select: {
          languageCode: true,
          value: true,
          currentRevisionId: true,
        },
      },
    },
    orderBy: [{ namespace: { name: 'asc' } }, { identifier: 'asc' }],
  });

  if (explicitKeyIds !== null) {
    const foundIds = new Set(keys.map((k) => k.id));
    const missingIds = explicitKeyIds.filter((id) => !foundIds.has(id));
    if (missingIds.length > 0) {
      throw new VariantError(
        'key_not_found',
        `Key(s) not found in this project: ${missingIds.join(', ')}`,
        404,
        { missingKeyIds: missingIds },
      );
    }
  }

  // Load non-stale existing overrides when skipExisting is enabled.
  const existingNonStale = new Set<string>();
  if (skipExisting && keys.length > 0 && targetLanguages.length > 0) {
    const overrides = await prisma.variantOverride.findMany({
      where: {
        variantId: variant.id,
        keyId: { in: keys.map((k) => k.id) },
        languageCode: { in: targetLanguages },
        stale: false,
      },
      select: { keyId: true, languageCode: true },
    });
    for (const o of overrides) {
      existingNonStale.add(`${o.keyId}::${o.languageCode}`);
    }
  }

  const candidates: VariantCandidateKey[] = [];
  const candidateKeyIds = new Set<string>();

  for (const k of keys) {
    const byLang = new Map(k.translations.map((t) => [t.languageCode, t]));
    const sourceRow = byLang.get(project.referenceLng);
    const sourceValue = sourceRow?.value ?? '';
    const sourceRevisionId = sourceRow?.currentRevisionId ?? null;

    const matchedTerms = matchSourceTermsInText(sourceValue, mergedGlossary);
    if (explicitKeyIds === null && matchedTerms.length === 0) {
      continue;
    }

    for (const lang of targetLanguages) {
      if (skipExisting && existingNonStale.has(`${k.id}::${lang}`)) {
        continue;
      }
      const baseRow = byLang.get(lang);
      if (!baseRow || !baseRow.value.trim()) {
        continue;
      }
      candidates.push({
        keyId: k.id,
        key: k.identifier,
        namespace: k.namespace.name,
        languageCode: lang,
        baseValue: baseRow.value,
        baseRevisionId: baseRow.currentRevisionId ?? null,
        sourceValue,
        sourceRevisionId,
        matchedTerms,
      });
      candidateKeyIds.add(k.id);
    }
  }

  return {
    variantId: variant.id,
    variantSlug: variant.slug,
    languages: targetLanguages,
    candidates,
    totalKeys: candidateKeyIds.size,
    totalPairs: candidates.length,
  };
}

/** Convenience wrapper that resolves a variant by (projectId, slug) before discovering candidates. */
export async function findVariantCandidateKeysBySlug(
  projectId: string,
  slug: string,
  options?: FindVariantCandidateKeysOptions,
): Promise<FindVariantCandidateKeysResult> {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, archivedAt: true },
  });
  if (!variant) {
    throw new VariantError('not_found', `Variant "${slug}" not found`, 404);
  }
  if (variant.archivedAt !== null) {
    throw new VariantError('variant_archived', `Variant "${slug}" is archived`, 409);
  }
  return findVariantCandidateKeys(projectId, variant.id, options);
}

// ─── TranslateJob creation for variant_generate ──────────────────────────

/**
 * Create and kick off a `TranslateJob` (type: `variant_generate`, `variantId` set)
 * for the discovered candidate (keyId, languageCode) pairs.
 */
export async function createVariantGenerateJob(
  input: CreateVariantGenerateJobInput,
): Promise<CreateVariantGenerateJobResult> {
  const settings = await getAiSettings();
  if (!settings.enabled) {
    throw new Error('ai_disabled_by_platform_admin');
  }

  // Idempotency: same key → return the existing job untouched.
  const existing = await prisma.translateJob.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: {
      _count: { select: { items: true } },
      variant: { select: { id: true, slug: true } },
    },
  });
  if (existing) {
    return {
      jobId: existing.id,
      status: existing.status,
      itemCount: existing._count.items,
      targetLanguages: existing.targetLanguages,
      variantId: existing.variantId ?? '',
      variantSlug: existing.variant?.slug ?? input.slug,
      reused: true,
    };
  }

  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { id: true, organizationId: true, autoTranslateConfig: true },
  });
  if (!project) {
    throw new VariantError('not_found', 'Project not found', 404);
  }
  if (project.organizationId !== input.organizationId) {
    throw new Error('project_not_in_org');
  }

  const discovery = await findVariantCandidateKeysBySlug(input.projectId, input.slug, {
    keyIds: input.keyIds,
    languages: input.languages,
    skipExisting: input.skipExisting,
  });

  const policy = parseAutoTranslateConfig(project.autoTranslateConfig);
  const hasCandidates = discovery.candidates.length > 0;

  const job = await prisma.translateJob.create({
    data: {
      projectId: project.id,
      organizationId: input.organizationId,
      variantId: discovery.variantId,
      type: 'variant_generate',
      trigger: input.trigger ?? 'api',
      status: hasCandidates ? 'queued' : 'completed',
      finishedAt: hasCandidates ? null : new Date(),
      policySnapshot: {
        ...policy,
        variantGenerate: true,
      } as unknown as Prisma.InputJsonValue,
      targetLanguages: discovery.languages,
      itemCount: discovery.candidates.length,
      idempotencyKey: input.idempotencyKey,
      createdById: input.createdById ?? null,
    },
  });

  if (hasCandidates) {
    await prisma.translateJobItem.createMany({
      data: discovery.candidates.map((c) => ({
        jobId: job.id,
        keyId: c.keyId,
        languageCode: c.languageCode,
        sourceText: c.baseValue,
        sourceRevisionId: c.baseRevisionId,
        status: 'pending',
        attempts: 0,
      })),
    });

    const segmentLimit = input.segmentLimit ?? 250;
    await enqueueOutbox({
      type: 'translate.segment',
      projectId: project.id,
      aggregateType: 'TranslateJob',
      aggregateId: job.id,
      payload: { jobId: job.id, offset: 0, limit: segmentLimit },
      idempotencyKey: `translate.segment:${job.id}:0`,
    });

    // Best-effort inline first segment; durable outbox remains for retries/continuation.
    try {
      const { processTranslateSegment } = await import('@/lib/i18n-intelligence/jobs');
      await processTranslateSegment({ jobId: job.id, offset: 0, limit: segmentLimit });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[variant-generate-job] inline first segment failed', error);
    }
  }

  return {
    jobId: job.id,
    status: job.status,
    itemCount: discovery.candidates.length,
    targetLanguages: discovery.languages,
    variantId: discovery.variantId,
    variantSlug: discovery.variantSlug,
    reused: false,
  };
}
