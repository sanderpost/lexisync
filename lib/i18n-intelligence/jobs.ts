/**
 * Translate job engine (Phase 3).
 *
 * Drives `TranslateJob` + `TranslateJobItem` end-to-end via outbox:
 * - `createTranslateJob`    → create job + items, enqueue first segment
 * - `processTranslateSegment` → process a slice of items
 * - `enqueueAutoTranslateForSourceRevision` → hook from source write
 *
 * Transport: outbox events of type `translate.segment`. No Vercel Queue
 * dependency — Vercel Queue adapters land behind `FEATURE_VERCEL_QUEUE`
 * later. Outbox is the correctness baseline.
 *
 * Hard rules:
 * - All generated writes go through `writeTranslationValue`. Never bare
 *   `prisma.translation.upsert`.
 * - Origin `memory` for TM hits; origin `ai` for provider output.
 * - Every generated revision carries a complete provenance object.
 * - `autoTranslateConfig.enabled` defaults to false; existing projects
 *   are unaffected when we don't have a config set.
 */
import prisma from '@/lib/prisma';
import { hashSource } from '@/lib/ai-translate';
import { writeTranslationValue } from '@/lib/revisions';
import { enqueueOutbox } from '@/lib/outbox';
import { notifyJobFinished } from '@/lib/notification-events';
import {
  DEFAULT_AUTO_TRANSLATE_CONFIG,
  parseAutoTranslateConfig,
  resolveProviderOrder,
  resolveTargetLanguages,
  shouldEnqueueOnSourceWrite,
} from './policy';
import { parseStyleGuide, styleGuideHash } from './style';
import { filterGlossaryForLang, type GlossaryInflection } from './glossary';
import { buildItemContext, buildTranslateSystemExtras } from './context';
import { lookupTm, bumpTmHitCount, upsertTmFromApproved } from './tm-store';
import { getProvider, OPENAI_COMPATIBLE_PROVIDER_ID } from './providers/registry';
import {
  buildVariantItemContext,
  buildVariantRewriteSystemExtras,
  checkVariantTranslation,
  filterVariantGlossaryForLang,
  mergeVariantGlossaryTerms,
} from '@/lib/variant-ai';
import { upsertVariantOverride } from '@/lib/variants';
import { translateWithProviderOrder } from './mt-order';
import { redactSecrets } from './provider';
import { getAiSettings } from '@/lib/ai-settings';
import type { AutoTranslateConfig, StyleGuide, GlossaryTerm, ProviderId } from './types';
import type { Prisma } from '@/generated/prisma/client';

// ─── Types ───────────────────────────────────────────────────────────────

export type CreateTranslateJobInput = {
  organizationId: string;
  projectId: string;
  /** Which languages to translate into. undefined = use config.targetLanguages. */
  targetLanguages?: string[];
  /** "auto" | "bulk" | "fill_missing" | "refresh_stale" | "suggest". Default: bulk. */
  type?: 'auto' | 'bulk' | 'refresh_stale' | 'fill_missing' | 'suggest' | 'variant_generate';
  trigger?: 'source_write' | 'sync' | 'api' | 'dashboard' | 'schedule';
  /** Override the parsed AutoTranslateConfig for this job. */
  policyOverride?: Partial<AutoTranslateConfig>;
  /** Idempotency key. Same key + same payload → returns the existing job. */
  idempotencyKey: string;
  /** Initial segment size. Default 25. */
  segmentLimit?: number;
  /** Editor v2 (ED-11): only these keys. */
  keyIds?: string[];
  /** Editor v2 (ED-11): target languages (same as targetLanguages). */
  languageCodes?: string[];
  /** Editor v2 (ED-11): only exactly these (key × language) pairs. */
  pairs?: { keyId: string; languageCode: string }[];
  /** Editor v2 (ED-11): write results as Draft (contentStatus=draft). */
  writeAsDraft?: boolean;
  /** P2-07: the user who starts the job; they are notified when it finishes. */
  createdById?: string | null;
};

export type CreateTranslateJobResult = {
  jobId: string;
  status: string;
  itemCount: number;
  targetLanguages: string[];
  reused: boolean;
};

export type JobCandidate = {
  keyId: string;
  languageCode: string;
  sourceText: string;
  sourceRevisionId: string | null;
  /** Missing (no translation row) vs stale (existing translation.stale=true). */
  reason: 'fill_missing' | 'refresh_stale';
};

/** Pure function input shape — keeps selection logic unit-testable. */
export type SelectCandidatesInput = {
  /** Project languages + reference; only non-reference are targets. */
  referenceLng: string;
  targetLanguages: string[];
  /** Active key set, each with its current reference value (string) or null. */
  keys: Array<{
    keyId: string;
    identifier: string;
    sourceValue: string | null;
    sourceRevisionId: string | null;
  }>;
  /** Current translations, scoped to (keyId, languageCode). Missing → empty value. */
  translations: Array<{
    keyId: string;
    languageCode: string;
    value: string | null;
    stale: boolean;
  }>;
  /** Job modes from AutoTranslateConfig. */
  modes: AutoTranslateConfig['modes'];
  /** Hard cap on rows to emit. Default 500. */
  maxKeysPerJob: number;
};

export type ProcessSegmentInput = {
  jobId: string;
  offset: number;
  limit: number;
};

// ─── Pure helper: candidate selection ────────────────────────────────────

/**
 * Pure selection of (key × language) pairs to enqueue for translation.
 *
 * Lives in this file (not the job runner) so it can be unit-tested
 * without Prisma. Filters out:
 * - keys with no source value (cannot translate)
 * - languages not in the explicit target list
 * - translations that already have a non-empty value (when fillMissing)
 * - translations that aren't stale (when refreshStale)
 *
 * Caps output at `maxKeysPerJob` total rows.
 */
export function selectJobCandidates(input: SelectCandidatesInput): JobCandidate[] {
  const targets = new Set(input.targetLanguages);
  const out: JobCandidate[] = [];
  for (const key of input.keys) {
    if (typeof key.sourceValue !== 'string' || !key.sourceValue.trim()) continue;
    for (const lang of targets) {
      if (lang === input.referenceLng) continue;
      const t = input.translations.find((tr) => tr.keyId === key.keyId && tr.languageCode === lang);
      const value = t?.value ?? null;
      const hasValue = typeof value === 'string' && value.trim().length > 0;
      const reason: JobCandidate['reason'] | null = !hasValue
        ? input.modes.fillMissing
          ? 'fill_missing'
          : null
        : t?.stale && input.modes.refreshStale
          ? 'refresh_stale'
          : null;
      if (!reason) continue;
      out.push({
        keyId: key.keyId,
        languageCode: lang,
        sourceText: key.sourceValue,
        sourceRevisionId: key.sourceRevisionId,
        reason,
      });
      if (out.length >= input.maxKeysPerJob) return out;
    }
  }
  return out;
}

// ─── createTranslateJob ─────────────────────────────────────────────────

/**
 * Create a TranslateJob, its items, and enqueue the first segment via outbox.
 *
 * Gate: rejects when the platform admin disabled AI.
 * Idempotent on `idempotencyKey` — repeat calls return the same job.
 */
export async function createTranslateJob(
  input: CreateTranslateJobInput,
): Promise<CreateTranslateJobResult> {
  // Gate on the platform kill-switch.
  const aiSettings = await getAiSettings();
  if (!aiSettings.enabled) {
    throw new Error('ai_disabled_by_platform_admin');
  }

  // Idempotency: same key → return the existing job untouched.
  const existing = await prisma.translateJob.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { _count: { select: { items: true } } },
  });
  if (existing) {
    return {
      jobId: existing.id,
      status: existing.status,
      itemCount: existing._count.items,
      targetLanguages: existing.targetLanguages,
      reused: true,
    };
  }

  const project = await prisma.project.findUniqueOrThrow({
    where: { id: input.projectId },
    select: {
      id: true,
      referenceLng: true,
      autoTranslateConfig: true,
      styleGuide: true,
      organizationId: true,
    },
  });
  if (project.organizationId !== input.organizationId) {
    throw new Error('project_not_in_org');
  }

  const policy = mergePolicy(
    parseAutoTranslateConfig(project.autoTranslateConfig),
    input.policyOverride,
  );

  // ED-11: a selection narrows keys and languages; pairs are matched exactly below.
  const pairSet = input.pairs
    ? new Set(input.pairs.map((p) => `${p.keyId}:${p.languageCode}`))
    : null;
  const keyFilter = input.pairs ? [...new Set(input.pairs.map((p) => p.keyId))] : input.keyIds;
  const requestedLangs = input.pairs
    ? [...new Set(input.pairs.map((p) => p.languageCode))]
    : input.languageCodes || input.targetLanguages || [];

  // Resolve target languages.
  const languageRows = await prisma.projectLanguage.findMany({
    where: { projectId: project.id },
    select: { code: true },
  });
  const translationLangs = await prisma.translation.findMany({
    where: { key: { namespace: { projectId: project.id } } },
    select: { languageCode: true },
    distinct: ['languageCode'],
  });
  // Union ProjectLanguage + observed translation codes + reference.
  // Never rely on ProjectLanguage alone (often missing the reference row).
  const projectLanguageCodes = Array.from(
    new Set([
      project.referenceLng,
      ...languageRows.map((r) => r.code),
      ...translationLangs.map((r) => r.languageCode),
      ...requestedLangs,
    ]),
  );

  // Always pass the FULL project language list (must include referenceLng)
  // into resolveTargetLanguages. Requested targets go on the policy so they
  // are intersected correctly. Passing only ['nl'] used to make
  // resolveTargetLanguages return [] because referenceLng ('en') was absent.
  const policyForTargets: typeof policy =
    requestedLangs.length > 0 ? { ...policy, targetLanguages: requestedLangs } : policy;
  const targetLanguages = resolveTargetLanguages(
    policyForTargets,
    projectLanguageCodes,
    project.referenceLng,
  );

  // Load active keys + current translations + source value, then ask the
  // pure selector which (key × lang) pairs actually need work.
  const keysRaw = await prisma.key.findMany({
    where: {
      namespace: { projectId: project.id },
      ...(keyFilter ? { id: { in: keyFilter } } : {}),
    },
    select: { id: true, identifier: true },
  });

  // Source value for each key = current reference translation.
  const referenceRows = await prisma.translation.findMany({
    where: {
      keyId: { in: keysRaw.map((k) => k.id) },
      languageCode: project.referenceLng,
    },
    select: { keyId: true, value: true, basedOnSourceRevisionId: true },
  });

  const sourceRows = keysRaw.map((k) => {
    const ref = referenceRows.find((r) => r.keyId === k.id);
    return {
      keyId: k.id,
      identifier: k.identifier,
      sourceValue: ref?.value ?? null,
      sourceRevisionId: ref?.basedOnSourceRevisionId ?? null,
    };
  });

  // For non-reference targets, gather translation rows.
  const targetTranslationRows =
    targetLanguages.length > 0
      ? await prisma.translation.findMany({
          where: {
            keyId: { in: keysRaw.map((k) => k.id) },
            languageCode: { in: targetLanguages },
          },
          select: { keyId: true, languageCode: true, value: true, stale: true },
        })
      : [];

  const selected = selectJobCandidates({
    referenceLng: project.referenceLng,
    targetLanguages,
    keys: sourceRows,
    translations: targetTranslationRows,
    modes: policy.modes,
    // An explicit selection is filtered first and capped by its own size.
    maxKeysPerJob: pairSet ? Number.MAX_SAFE_INTEGER : policy.maxKeysPerJob,
  });
  const candidates = pairSet
    ? selected.filter((c) => pairSet.has(`${c.keyId}:${c.languageCode}`))
    : selected;

  // Create the job + its items atomically.
  const job = await prisma.translateJob.create({
    data: {
      projectId: project.id,
      organizationId: input.organizationId,
      type: input.type || 'bulk',
      trigger: input.trigger || (input.type === 'auto' ? 'source_write' : 'api'),
      status: 'queued',
      policySnapshot: (input.writeAsDraft
        ? { ...policy, editorDraft: true }
        : policy) as unknown as Prisma.InputJsonValue,
      targetLanguages,
      itemCount: candidates.length,
      idempotencyKey: input.idempotencyKey,
      createdById: input.createdById ?? null,
    },
  });

  if (candidates.length > 0) {
    await prisma.translateJobItem.createMany({
      data: candidates.map((c) => ({
        jobId: job.id,
        keyId: c.keyId,
        languageCode: c.languageCode,
        sourceText: c.sourceText,
        sourceRevisionId: c.sourceRevisionId,
        status: 'pending',
        attempts: 0,
      })),
    });
  }

  // Enqueue the first segment (offset 0, configurable limit).
  const segmentLimit = input.segmentLimit ?? 250;
  if (candidates.length > 0) {
    await enqueueOutbox({
      type: 'translate.segment',
      projectId: project.id,
      aggregateType: 'TranslateJob',
      aggregateId: job.id,
      payload: { jobId: job.id, offset: 0, limit: segmentLimit },
      idempotencyKey: `translate.segment:${job.id}:0`,
    });
    // Best-effort inline progress; the durable outbox remains for retries.
    try {
      await processTranslateSegment({ jobId: job.id, offset: 0, limit: segmentLimit });
    } catch (error) {
      console.error('[translate-job] inline first segment failed', error);
    }
  }

  return {
    jobId: job.id,
    status: job.status,
    itemCount: candidates.length,
    targetLanguages,
    reused: false,
  };
}

// ─── processTranslateSegment ─────────────────────────────────────────────

export type ProcessSegmentResult = {
  processed: number;
  tmHit: number;
  provider: number;
  failed: number;
  quarantined: number;
  skipped: number;
  nextOffset: number | null;
  jobStatus: string;
};

/**
 * Process one segment (slice) of a TranslateJob's pending items.
 *
 * Order per item:
 * 1. TM exact → write with origin `memory`, confidence high.
 * 2. TM normalized → write with origin `memory`, confidence medium.
 * 3. Else collect for a provider batch.
 * 4. After batch: write origin `ai`.
 *
 * Always writes via `writeTranslationValue` so revisions/provenance
 * land correctly. Quarantines items when the provider raises a
 * non-transient error after max attempts.
 */
export async function processTranslateSegment(
  input: ProcessSegmentInput,
): Promise<ProcessSegmentResult> {
  const job = await prisma.translateJob.findUnique({
    where: { id: input.jobId },
    include: {
      project: { select: { referenceLng: true, styleGuide: true, autoTranslateConfig: true } },
    },
  });
  if (!job) throw new Error('job_not_found');
  if (job.status === 'cancelled' || job.status === 'completed') {
    return emptyResult(job.status);
  }

  // Concurrency guard: other running jobs for the org (exclude this job so
  // multi-segment continuation of the same job is never blocked).
  const orgRow = await prisma.organization.findUniqueOrThrow({
    where: { id: job.organizationId },
    select: { aiConcurrency: true },
  });
  if (job.status !== 'running') {
    const runningOthers = await prisma.translateJob.count({
      where: {
        organizationId: job.organizationId,
        status: 'running',
        id: { not: job.id },
      },
    });
    if (runningOthers >= Math.max(orgRow.aiConcurrency, 1)) {
      return { ...emptyResult(job.status), skipped: 1 };
    }
  }

  // Mark running on first segment. finishedAt is set when the job moves
  // to a terminal status below.
  if (job.status !== 'running') {
    await prisma.translateJob.update({
      where: { id: job.id },
      data: { status: 'running', startedAt: job.startedAt || new Date() },
    });
  }

  // Load the policy snapshot we stashed at job creation.
  const policy = parseAutoTranslateConfig(job.policySnapshot ?? DEFAULT_AUTO_TRANSLATE_CONFIG);
  const styleGuide = parseStyleGuide(job.project.styleGuide);
  const projectId = job.projectId;
  // ED-11: editor selections write Drafts.
  const contentStatus =
    (job.policySnapshot as { editorDraft?: unknown } | null)?.editorDraft === true
      ? ('draft' as const)
      : undefined;
  const referenceLng = job.project.referenceLng;
  // BUG-04: revisions written by this job are attributed to the user who
  // started it (Historie showed "onbekend"). System jobs keep a null actor.
  const actor = await jobActor(job.createdById);

  // Always pull the next pending batch from the front.
  // Do NOT skip by offset: after a segment writes items they leave `pending`,
  // so offset-skip would jump over still-pending rows (full-catalog bug).
  const items = await prisma.translateJobItem.findMany({
    where: { jobId: job.id, status: 'pending' },
    orderBy: { createdAt: 'asc' },
    take: input.limit,
  });

  let tmHit = 0;
  let providerCalls = 0;
  let failed = 0;
  let quarantined = 0;
  let written = 0;

  // Items that survived TM go to the provider batch.
  const providerBatch: typeof items = [];

  // 1 + 2. Try TM first for each item (Base jobs only — variant_generate rewrites
  // Base translations using variant terminology and must never read/pollute Base TM).
  if (job.variantId) {
    providerBatch.push(...items);
  } else {
    for (const it of items) {
      try {
        const tm = await lookupTm({
          organizationId: job.organizationId,
          projectId,
          sourceLanguage: referenceLng,
          targetLanguage: it.languageCode,
          sourceText: it.sourceText,
        });
        if (tm.row && tm.match) {
          await applyTmWrite({
            item: it,
            projectId,
            referenceLng,
            jobId: job.id,
            tmRow: tm.row,
            match: tm.match,
            contentStatus,
            actor,
          });
          await bumpTmHitCount(tm.row.id);
          tmHit += 1;
          written += 1;
          continue;
        }
        providerBatch.push(it);
      } catch (e) {
        // Mark failed; transient → next drain retries. Permanent →
        // quarantine after we decide via provider heuristic on next pass.
        const msg = e instanceof Error ? e.message : String(e);
        await prisma.translateJobItem.update({
          where: { id: it.id },
          data: { attempts: { increment: 1 }, lastError: msg },
        });
        failed += 1;
      }
    }
  }

  // 3 + 4. Provider batch — large JSON calls (nano + ~128k context).
  // Only the platform toggle and per-request limits (enforced by the
  // provider) gate AI translate.
  if (providerBatch.length > 0 && job.variantId) {
    const variantResult = await processVariantProviderBatch({
      jobId: job.id,
      projectId,
      variantId: job.variantId,
      referenceLng,
      styleGuide,
      items: providerBatch,
    });
    providerCalls += variantResult.providerCalls;
    written += variantResult.written;
    quarantined += variantResult.quarantined;
  } else if (providerBatch.length > 0) {
    const handled = new Set<string>();
    try {
      const groupByLang = new Map<string, typeof items>();
      for (const it of providerBatch) {
        const arr = groupByLang.get(it.languageCode) || [];
        arr.push(it);
        groupByLang.set(it.languageCode, arr);
      }
      // ED-7/ED-11: key context (identifier, namespace, description, maxLength).
      const keyRows = await prisma.key.findMany({
        where: { id: { in: [...new Set(providerBatch.map((it) => it.keyId))] } },
        select: {
          id: true,
          identifier: true,
          description: true,
          maxLength: true,
          namespace: { select: { name: true } },
        },
      });
      const contextByKey = new Map(
        keyRows.map((k) => [
          k.id,
          buildItemContext({
            identifier: k.identifier,
            namespace: k.namespace?.name,
            description: k.description,
            maxLength: k.maxLength,
          }),
        ]),
      );
      const order = resolveProviderOrder(policy);
      for (const [targetLang, group] of groupByLang) {
        const glossaryTerms = await loadGlossary(projectId, targetLang);
        const systemExtras = buildTranslateSystemExtras({
          styleGuide,
          glossaryTerms,
        });
        const outcome = await translateWithProviderOrder({
          order,
          items: group.map((it) => ({
            id: it.id,
            source: it.sourceText,
            context: contextByKey.get(it.keyId),
          })),
          sourceLang: referenceLng,
          targetLang,
          systemExtras: systemExtras || undefined,
          glossaryTerms,
          translate: (providerId, batch) =>
            getProvider(providerId).translate({
              items: batch,
              sourceLang: referenceLng,
              targetLang,
              systemExtras: systemExtras || undefined,
              glossaryTerms,
              metadata: { jobId: job.id },
            }),
          isTransient: (providerId, err) => getProvider(providerId).isTransientError(err),
        });
        providerCalls += outcome.calls;
        const byId = new Map(group.map((it) => [it.id, it]));
        for (const hit of outcome.accepted) {
          const it = byId.get(hit.id);
          if (!it) continue;
          await applyProviderWrite({
            item: it,
            projectId,
            referenceLng,
            jobId: job.id,
            providerId: hit.providerId,
            model: hit.model,
            resultText: hit.text,
            confidence: hit.confidence,
            styleGuideHash: styleGuideHash(styleGuide),
            glossaryTermIds: glossaryTerms.map((g) => g.id),
            providerSourceHash: hashSource(it.sourceText),
            contentStatus,
            actor,
            glossaryInflection: hit.glossaryInflection,
          });
          handled.add(it.id);
          written += 1;
        }
        for (const miss of outcome.rejected) {
          const it = byId.get(miss.id);
          if (!it) continue;
          handled.add(it.id);
          const attempts = it.attempts + 1;
          if (outcome.retry && attempts < 3) {
            await prisma.translateJobItem.update({
              where: { id: it.id },
              data: { attempts, lastError: outcome.retry.message },
            });
            continue;
          }
          await prisma.translateJobItem.update({
            where: { id: it.id },
            data: {
              status: 'quarantined',
              attempts,
              lastError: miss.reason,
              quarantineReason: outcome.retry ? 'retry_exhausted' : miss.reason,
            },
          });
          quarantined += 1;
        }
      }
    } catch (e) {
      const transient = await isProviderErrorTransient(policy.provider as ProviderId, e);
      const msg = redactSecrets(e instanceof Error ? e.message : String(e));
      for (const it of providerBatch) {
        if (handled.has(it.id)) continue;
        const attempts = it.attempts + 1;
        if (transient && attempts < 3) {
          await prisma.translateJobItem.update({
            where: { id: it.id },
            data: { attempts, lastError: msg },
          });
        } else {
          await prisma.translateJobItem.update({
            where: { id: it.id },
            data: {
              status: 'quarantined',
              attempts,
              lastError: msg,
              quarantineReason: transient ? 'retry_exhausted' : 'provider_error',
            },
          });
          quarantined += 1;
        }
      }
    }
  }

  // Counter reconciliation.
  const counts = await prisma.translateJobItem.groupBy({
    by: ['status'],
    where: { jobId: job.id },
    _count: { _all: true },
  });
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count._all]));
  const total = Object.values(byStatus).reduce((s, n) => s + n, 0);
  const pending = byStatus['pending'] || 0;
  const failedCount = byStatus['failed'] || 0;
  const quarantinedCount = byStatus['quarantined'] || 0;
  const doneCount = (byStatus['tm_hit'] || 0) + (byStatus['written'] || 0);

  const hasMorePending = pending > 0;
  // Sequence token for outbox idempotency (not a skip offset).
  const segmentSeq = doneCount + failedCount + quarantinedCount;

  let jobStatus: string = job.status;
  if (!hasMorePending) {
    if (quarantinedCount === 0 && failedCount === 0) {
      jobStatus = 'completed';
    } else if (doneCount > 0) {
      jobStatus = 'partial';
    } else {
      jobStatus = 'failed';
    }
  } else {
    jobStatus = 'running';
  }

  await prisma.translateJob.update({
    where: { id: job.id },
    data: {
      doneCount,
      tmHitCount: { increment: tmHit },
      providerCallCount: { increment: providerCalls },
      failedCount,
      quarantinedCount,
      status: jobStatus,
      finishedAt:
        jobStatus === 'completed' || jobStatus === 'partial' || jobStatus === 'failed'
          ? new Date()
          : null,
    },
  });

  if (jobStatus === 'completed' || jobStatus === 'partial' || jobStatus === 'failed') {
    void notifyJobFinished(job.id);
  }

  // Roll up into the org's TM after a successful provider run for
  // future auto-reuse. Best-effort, doesn't block the segment.
  if (providerCalls > 0 && !job.variantId) {
    void rollupTmForJob(job.id, projectId, referenceLng);
  }

  // Enqueue next segment if more items remain (offset always 0 — pending queue).
  if (hasMorePending) {
    await enqueueOutbox({
      type: 'translate.segment',
      projectId,
      aggregateType: 'TranslateJob',
      aggregateId: job.id,
      payload: { jobId: job.id, offset: 0, limit: input.limit },
      idempotencyKey: `translate.segment:${job.id}:seq:${segmentSeq}`,
    });
  }

  return {
    processed: items.length,
    tmHit,
    provider: providerCalls,
    failed,
    quarantined,
    skipped: 0,
    nextOffset: hasMorePending ? 0 : null,
    jobStatus,
  };
}

// ─── Run job to completion (dashboard / API full-catalog) ────────────────

export type RunJobToCompletionOpts = {
  /** Items per provider batch. Default 40. */
  segmentLimit?: number;
  /** Safety cap on segment loops. Default 500. */
  maxSegments?: number;
  /** Wall-clock budget in ms. Default 55_000 (under typical serverless limits). */
  maxMs?: number;
};

/**
 * Process pending segments until the job is terminal or the time/segment budget
 * is exhausted. Safe to call after `createTranslateJob` (which already runs the
 * first segment best-effort — this continues from remaining pending items).
 */
export async function runTranslateJobToCompletion(
  jobId: string,
  opts: RunJobToCompletionOpts = {},
): Promise<{
  jobId: string;
  jobStatus: string;
  segments: number;
  timedOut: boolean;
  pending: number;
  doneCount: number;
}> {
  const segmentLimit = opts.segmentLimit ?? 250;
  const maxSegments = opts.maxSegments ?? 500;
  const maxMs = opts.maxMs ?? 120_000;
  const started = Date.now();
  let segments = 0;
  let lastStatus = 'running';
  let timedOut = false;

  for (let i = 0; i < maxSegments; i++) {
    if (Date.now() - started > maxMs) {
      timedOut = true;
      break;
    }
    const job = await prisma.translateJob.findUnique({
      where: { id: jobId },
      select: { status: true },
    });
    if (!job) break;
    if (['completed', 'partial', 'failed', 'cancelled'].includes(job.status)) {
      lastStatus = job.status;
      break;
    }
    const pending = await prisma.translateJobItem.count({
      where: { jobId, status: 'pending' },
    });
    if (pending === 0) {
      // Finalize if still marked running.
      const counts = await prisma.translateJobItem.groupBy({
        by: ['status'],
        where: { jobId },
        _count: { _all: true },
      });
      const by = Object.fromEntries(counts.map((c) => [c.status, c._count._all]));
      const done = (by['tm_hit'] || 0) + (by['written'] || 0);
      const failed = by['failed'] || 0;
      const quarantined = by['quarantined'] || 0;
      lastStatus =
        quarantined === 0 && failed === 0 ? 'completed' : done > 0 ? 'partial' : 'failed';
      await prisma.translateJob.update({
        where: { id: jobId },
        data: { status: lastStatus, finishedAt: new Date(), doneCount: done },
      });
      void notifyJobFinished(jobId);
      break;
    }

    const result = await processTranslateSegment({
      jobId,
      offset: 0,
      limit: segmentLimit,
    });
    segments += 1;
    lastStatus = result.jobStatus;
    if (result.skipped) {
      // Concurrency skip — stop looping; outbox/cron will retry.
      break;
    }
    if (result.nextOffset === null && result.processed === 0) {
      break;
    }
  }

  const pendingLeft = await prisma.translateJobItem.count({
    where: { jobId, status: 'pending' },
  });
  const doneRow = await prisma.translateJob.findUnique({
    where: { id: jobId },
    select: { status: true, doneCount: true },
  });

  return {
    jobId,
    jobStatus: doneRow?.status || lastStatus,
    segments,
    timedOut: timedOut || pendingLeft > 0,
    pending: pendingLeft,
    doneCount: doneRow?.doneCount || 0,
  };
}

// ─── Source-write enqueue helper ─────────────────────────────────────────

/**
 * Called from the source-write hook in `lib/revisions.ts`. Decides
 * whether to enqueue an auto-translate job and creates it. Never throws
 * — failures are logged so the source write itself stays durable.
 */
export async function enqueueAutoTranslateForSourceRevision(opts: {
  projectId: string;
  sourceRevisionId: string;
}): Promise<{ enqueued: boolean; reason?: string; jobId?: string }> {
  try {
    const project = await prisma.project.findUniqueOrThrow({
      where: { id: opts.projectId },
      select: {
        id: true,
        organizationId: true,
        referenceLng: true,
        autoTranslateConfig: true,
      },
    });
    const policy = parseAutoTranslateConfig(project.autoTranslateConfig);
    if (!shouldEnqueueOnSourceWrite(policy, true)) {
      return { enqueued: false, reason: 'policy_disabled' };
    }
    const out = await createTranslateJob({
      organizationId: project.organizationId,
      projectId: project.id,
      type: 'auto',
      trigger: 'source_write',
      idempotencyKey: `auto:${project.id}:${opts.sourceRevisionId}`,
    });
    return { enqueued: !out.reused, jobId: out.jobId };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[i18n-intelligence] auto enqueue failed', e);
    return { enqueued: false, reason: 'exception' };
  }
}

/**
 * Best-effort TM rollup after a successful provider batch. Looks at
 * every just-written AI translation in the job and inserts/updates a
 * project-scoped TM entry so future runs hit memory.
 *
 * Errors are swallowed — TM growth is opportunistic, not required.
 */
export async function rollupTmForJob(
  jobId: string,
  projectId: string,
  referenceLng: string,
): Promise<void> {
  try {
    const items = await prisma.translateJobItem.findMany({
      where: { jobId, status: 'written', resultText: { not: null } },
      include: { job: { select: { organizationId: true } } },
    });
    for (const it of items) {
      await upsertTmFromApproved({
        organizationId: it.job.organizationId,
        projectId,
        sourceLanguage: referenceLng,
        targetLanguage: it.languageCode,
        sourceText: it.sourceText,
        targetText: it.resultText as string,
        approvedRevisionId: it.id,
      });
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[i18n-intelligence] tm rollup failed', e);
  }
}

// ─── Internal helpers ────────────────────────────────────────────────────

function emptyResult(status: string): ProcessSegmentResult {
  return {
    processed: 0,
    tmHit: 0,
    provider: 0,
    failed: 0,
    quarantined: 0,
    skipped: 0,
    nextOffset: null,
    jobStatus: status,
  };
}

type JobActor = { userId: string | null; email: string | null };

/** BUG-04: the user who started the job, for revision attribution. */
async function jobActor(createdById: string | null | undefined): Promise<JobActor> {
  if (!createdById) return { userId: null, email: null };
  try {
    const user = await prisma.user.findUnique({
      where: { id: createdById },
      select: { email: true },
    });
    return { userId: createdById, email: user?.email ?? null };
  } catch {
    return { userId: createdById, email: null };
  }
}

async function applyTmWrite(opts: {
  item: { id: string; languageCode: string; keyId: string; sourceRevisionId: string | null };
  projectId: string;
  referenceLng: string;
  jobId: string;
  tmRow: { id: string; targetText: string };
  match: 'exact' | 'normalized';
  contentStatus?: 'draft';
  actor?: JobActor;
}): Promise<void> {
  const confidence = opts.match === 'exact' ? 'high' : 'medium';
  await writeTranslationValue({
    projectId: opts.projectId,
    keyId: opts.item.keyId,
    languageCode: opts.item.languageCode,
    value: opts.tmRow.targetText,
    origin: 'memory',
    referenceLng: opts.referenceLng,
    actor: opts.actor ?? { userId: null, email: null },
    ...(opts.contentStatus ? { contentStatus: opts.contentStatus } : {}),
    provenance: {
      jobId: opts.jobId,
      jobItemId: opts.item.id,
      provider: 'tm',
      memoryEntryId: opts.tmRow.id,
      memoryMatch: opts.match,
      confidence,
    },
  });
  await prisma.translateJobItem.update({
    where: { id: opts.item.id },
    data: {
      status: 'tm_hit',
      resultText: opts.tmRow.targetText,
      confidence,
      provider: 'tm',
    },
  });
}

async function applyProviderWrite(opts: {
  item: { id: string; languageCode: string; keyId: string; sourceRevisionId: string | null };
  projectId: string;
  referenceLng: string;
  jobId: string;
  providerId: ProviderId;
  model: string | undefined;
  resultText: string;
  confidence: 'high' | 'medium' | 'low';
  styleGuideHash: string;
  glossaryTermIds: string[];
  providerSourceHash: string;
  contentStatus?: 'draft';
  /** Required terms present only in an inflected form: save, and flag for review. */
  glossaryInflection?: GlossaryInflection[];
  actor?: JobActor;
}): Promise<void> {
  await writeTranslationValue({
    projectId: opts.projectId,
    keyId: opts.item.keyId,
    languageCode: opts.item.languageCode,
    value: opts.resultText,
    origin: 'ai',
    referenceLng: opts.referenceLng,
    actor: opts.actor ?? { userId: null, email: null },
    aiSourceHash: opts.providerSourceHash,
    ...(opts.contentStatus ? { contentStatus: opts.contentStatus } : {}),
    provenance: {
      jobId: opts.jobId,
      jobItemId: opts.item.id,
      provider: opts.providerId,
      model: opts.model,
      confidence: opts.confidence,
      styleGuideHash: opts.styleGuideHash,
      glossaryTermIds: opts.glossaryTermIds,
      sourceRevisionId: opts.item.sourceRevisionId || undefined,
    },
  });
  await syncGlossaryInflectionIssue({
    projectId: opts.projectId,
    keyId: opts.item.keyId,
    languageCode: opts.item.languageCode,
    jobId: opts.jobId,
    providerId: opts.providerId,
    inflections: opts.glossaryInflection,
  });
  await prisma.translateJobItem.update({
    where: { id: opts.item.id },
    data: {
      status: 'written',
      resultText: opts.resultText,
      confidence: opts.confidence,
      provider: opts.providerId,
      model: opts.model,
      provenance: {
        provider: opts.providerId,
        model: opts.model,
        confidence: opts.confidence,
        ...(opts.glossaryInflection?.length ? { glossaryInflection: true } : {}),
      } as unknown as Prisma.InputJsonValue,
    },
  });
}

/**
 * The "check glossary term" review flag: one open QualityIssue per
 * key + language (code glossary_inflection, warning). A new machine write
 * for the same cell replaces it: flagged again when it is still inflected,
 * resolved when the new text uses the exact term.
 */
async function syncGlossaryInflectionIssue(opts: {
  projectId: string;
  keyId: string;
  languageCode: string;
  jobId: string;
  providerId: string;
  inflections: GlossaryInflection[] | undefined;
}): Promise<void> {
  const where = {
    projectId: opts.projectId,
    keyId: opts.keyId,
    languageCode: opts.languageCode,
    code: 'glossary_inflection',
    status: 'open',
  };
  if (!opts.inflections?.length) {
    await prisma.qualityIssue.updateMany({
      where,
      data: { status: 'resolved', resolvedAt: new Date() },
    });
    return;
  }
  const first = opts.inflections[0];
  const message = 'Check glossary term: "' + first.expected + '" → "' + first.found + '"';
  const meta = {
    jobId: opts.jobId,
    provider: opts.providerId,
    terms: opts.inflections,
  } as unknown as Prisma.InputJsonValue;
  const open = await prisma.qualityIssue.findFirst({ where, select: { id: true } });
  if (open) {
    await prisma.qualityIssue.update({ where: { id: open.id }, data: { message, meta } });
    return;
  }
  await prisma.qualityIssue.create({
    data: {
      projectId: opts.projectId,
      keyId: opts.keyId,
      languageCode: opts.languageCode,
      code: 'glossary_inflection',
      severity: 'warning',
      message,
      meta,
      status: 'open',
    },
  });
}

export async function loadGlossary(projectId: string, targetLang: string): Promise<GlossaryTerm[]> {
  const rows = await prisma.glossaryTerm.findMany({
    where: { projectId, enabled: true },
  });
  return filterGlossaryForLang(
    rows.map((r) => ({
      id: r.id,
      sourceTerm: r.sourceTerm,
      languageCode: r.languageCode,
      targetTerm: r.targetTerm,
      kind: r.kind as 'required' | 'preferred' | 'forbidden',
      caseSensitive: r.caseSensitive,
      notes: r.notes,
      enabled: r.enabled,
    })),
    targetLang,
  );
}

async function isProviderErrorTransient(providerId: ProviderId, err: unknown): Promise<boolean> {
  try {
    return getProvider(providerId).isTransientError(err);
  } catch {
    return false;
  }
}

function mergePolicy(
  base: AutoTranslateConfig,
  override: Partial<AutoTranslateConfig> | undefined,
): AutoTranslateConfig {
  if (!override) return base;
  return parseAutoTranslateConfig({ ...base, ...override });
}

// ─── Cancel helper ───────────────────────────────────────────────────────

export async function cancelTranslateJob(jobId: string): Promise<{ cancelled: boolean }> {
  const job = await prisma.translateJob.findUnique({ where: { id: jobId } });
  if (!job) return { cancelled: false };
  if (job.status === 'completed' || job.status === 'cancelled') {
    return { cancelled: false };
  }
  await prisma.translateJob.update({
    where: { id: jobId },
    data: { status: 'cancelled', finishedAt: new Date() },
  });
  // Drop pending items to skipped so they don't get retried forever.
  await prisma.translateJobItem.updateMany({
    where: { jobId, status: 'pending' },
    data: { status: 'skipped' },
  });
  return { cancelled: true };
}

export async function retryQuarantinedItems(jobId: string): Promise<{ retried: number }> {
  const items = await prisma.translateJobItem.findMany({
    where: { jobId, status: 'quarantined' },
    select: { id: true },
  });
  if (items.length === 0) return { retried: 0 };
  await prisma.translateJobItem.updateMany({
    where: { id: { in: items.map((i) => i.id) } },
    data: { status: 'pending', attempts: 0, lastError: null, quarantineReason: null },
  });
  await prisma.translateJob.update({
    where: { id: jobId },
    data: { status: 'queued', error: null, finishedAt: null },
  });
  await enqueueOutbox({
    type: 'translate.segment',
    projectId: undefined,
    aggregateType: 'TranslateJob',
    aggregateId: jobId,
    payload: { jobId, offset: 0, limit: 25 },
    idempotencyKey: `translate.segment:${jobId}:retry:${Date.now()}`,
  });
  return { retried: items.length };
}

/**
 * Execute one provider batch for a `variant_generate` TranslateJob (`job.variantId != null`).
 *
 * - Loads the target variant (plus parent if child) and merges enabled `VariantGlossaryTerm` rows.
 * - Sends each item's Base translation in `targetLang` (plus `referenceLng` source text in context)
 *   to the LLM provider with full-sentence grammatical rewrite instructions.
 * - Validates every response (placeholders, ICU/plurals, markup, glossary compliance with inflection
 *   tolerance) and quarantines failing items without writing any override.
 * - Writes passing items via `upsertVariantOverride` as `contentStatus: 'draft'`,
 *   `reviewStatus: 'unreviewed'`, `origin: 'ai'` — NEVER mutating Base `Translation` rows.
 */
async function processVariantProviderBatch(opts: {
  jobId: string;
  projectId: string;
  variantId: string;
  referenceLng: string;
  styleGuide: StyleGuide;
  items: Array<{
    id: string;
    keyId: string;
    languageCode: string;
    sourceText: string;
    sourceRevisionId: string | null;
    attempts: number;
  }>;
}): Promise<{ providerCalls: number; written: number; quarantined: number }> {
  const { jobId, projectId, variantId, referenceLng, styleGuide, items } = opts;
  let providerCalls = 0;
  let written = 0;
  let quarantined = 0;

  const variant = await prisma.variant.findUnique({
    where: { id: variantId },
    include: {
      glossaryTerms: { where: { enabled: true } },
      parent: {
        include: {
          glossaryTerms: { where: { enabled: true } },
        },
      },
    },
  });

  if (!variant || variant.projectId !== projectId || variant.archivedAt !== null) {
    const reason =
      !variant || variant.projectId !== projectId ? 'variant_not_found' : 'variant_archived';
    for (const it of items) {
      await prisma.translateJobItem.update({
        where: { id: it.id },
        data: {
          status: 'quarantined',
          attempts: it.attempts + 1,
          lastError: reason,
          quarantineReason: reason,
        },
      });
      quarantined += 1;
    }
    return { providerCalls, written, quarantined };
  }

  const parentTerms =
    variant.parent && variant.parent.archivedAt === null ? variant.parent.glossaryTerms : [];
  const mergedGlossary = mergeVariantGlossaryTerms(variant.glossaryTerms, parentTerms);

  const keyIds = [...new Set(items.map((it) => it.keyId))];
  const [keyRows, sourceRows] = await Promise.all([
    prisma.key.findMany({
      where: { id: { in: keyIds } },
      select: {
        id: true,
        identifier: true,
        description: true,
        maxLength: true,
        namespace: { select: { name: true } },
      },
    }),
    prisma.translation.findMany({
      where: { keyId: { in: keyIds }, languageCode: referenceLng },
      select: { keyId: true, value: true },
    }),
  ]);

  const keyById = new Map(keyRows.map((k) => [k.id, k]));
  const sourceByKeyId = new Map(sourceRows.map((r) => [r.keyId, r.value]));

  const groupByLang = new Map<string, typeof items>();
  for (const it of items) {
    const arr = groupByLang.get(it.languageCode) || [];
    arr.push(it);
    groupByLang.set(it.languageCode, arr);
  }

  const provider = getProvider(OPENAI_COMPATIBLE_PROVIDER_ID);

  for (const [targetLang, group] of groupByLang) {
    const glossaryTerms = filterVariantGlossaryForLang(mergedGlossary, targetLang);
    const systemExtras = buildVariantRewriteSystemExtras({
      variantName: variant.name,
      variantSlug: variant.slug,
      targetLang,
      referenceLng,
      terminologyInstruction: variant.terminologyInstruction,
      parentVariantName:
        variant.parent && variant.parent.archivedAt === null ? variant.parent.name : null,
      parentTerminologyInstruction:
        variant.parent && variant.parent.archivedAt === null
          ? variant.parent.terminologyInstruction
          : null,
      styleGuide,
      glossaryTerms,
    });

    const batchItems = group.map((it) => {
      const k = keyById.get(it.keyId);
      const sourceValue = sourceByKeyId.get(it.keyId) ?? null;
      return {
        id: it.id,
        source: it.sourceText,
        context: k
          ? buildVariantItemContext({
              identifier: k.identifier,
              namespace: k.namespace?.name,
              description: k.description,
              maxLength: k.maxLength,
              targetLang,
              referenceLng,
              sourceValue,
            })
          : undefined,
      };
    });

    let res;
    try {
      res = await provider.translate({
        items: batchItems,
        sourceLang: targetLang,
        targetLang,
        systemExtras: systemExtras || undefined,
        glossaryTerms,
        metadata: {
          jobId,
          variantId: variant.id,
          variantSlug: variant.slug,
          mode: 'variant_generate',
        },
      });
      providerCalls += 1;
    } catch (e) {
      const transient = provider.isTransientError(e);
      const msg = redactSecrets(e instanceof Error ? e.message : String(e));
      for (const it of group) {
        const attempts = it.attempts + 1;
        if (transient && attempts < 3) {
          await prisma.translateJobItem.update({
            where: { id: it.id },
            data: { attempts, lastError: msg },
          });
        } else {
          await prisma.translateJobItem.update({
            where: { id: it.id },
            data: {
              status: 'quarantined',
              attempts,
              lastError: msg,
              quarantineReason: transient ? 'retry_exhausted' : 'provider_error',
            },
          });
          quarantined += 1;
        }
      }
      continue;
    }

    const byId = new Map(res.items.map((row) => [row.id, row]));
    for (const it of group) {
      const row = byId.get(it.id);
      if (!row?.text) {
        await prisma.translateJobItem.update({
          where: { id: it.id },
          data: {
            status: 'quarantined',
            attempts: it.attempts + 1,
            lastError: 'provider_returned_no_result',
            quarantineReason: 'provider_returned_no_result',
          },
        });
        quarantined += 1;
        continue;
      }

      const sourceLangText =
        targetLang === referenceLng
          ? it.sourceText
          : (sourceByKeyId.get(it.keyId) ?? it.sourceText);
      const check = checkVariantTranslation({
        baseValue: it.sourceText,
        sourceLangText,
        resultText: row.text,
        glossaryTerms,
      });

      if (check.reason) {
        await prisma.translateJobItem.update({
          where: { id: it.id },
          data: {
            status: 'quarantined',
            attempts: it.attempts + 1,
            lastError: check.reason,
            quarantineReason: check.reason,
          },
        });
        quarantined += 1;
        continue;
      }

      await upsertVariantOverride(projectId, variant.slug, {
        keyId: it.keyId,
        languageCode: it.languageCode,
        value: row.text,
        contentStatus: 'draft',
        reviewStatus: 'unreviewed',
        origin: 'ai',
      });

      await prisma.translateJobItem.update({
        where: { id: it.id },
        data: {
          status: 'written',
          resultText: row.text,
          confidence: row.confidence,
          provider: res.provider || OPENAI_COMPATIBLE_PROVIDER_ID,
          model: res.model,
          provenance: {
            provider: res.provider || OPENAI_COMPATIBLE_PROVIDER_ID,
            model: res.model,
            confidence: row.confidence,
            variantId: variant.id,
            variantSlug: variant.slug,
            contentStatus: 'draft',
            ...(check.glossaryInflection.length ? { glossaryInflection: true } : {}),
          } as unknown as Prisma.InputJsonValue,
        },
      });
      written += 1;
    }
  }

  return { providerCalls, written, quarantined };
}
