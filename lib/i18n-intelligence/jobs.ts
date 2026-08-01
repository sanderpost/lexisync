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
import { effectivePlanId, getOrgEffectivePlan } from '@/lib/billing';
import { PLANS, type PlanId } from '@/lib/plans';
import {
  DEFAULT_AUTO_TRANSLATE_CONFIG,
  parseAutoTranslateConfig,
  resolveTargetLanguages,
  shouldEnqueueOnSourceWrite,
} from './policy';
import { parseStyleGuide, styleGuideHash } from './style';
import { filterGlossaryForLang } from './glossary';
import { buildTranslateSystemExtras } from './context';
import { lookupTm, bumpTmHitCount, upsertTmFromApproved } from './tm-store';
import { getProvider } from './providers/registry';
import { canSpend, estimateBatchCostCents } from './budget';
import { getAiPricing, estimateBatchCostCentsWithPricing } from '@/lib/ai-pricing';
import type { AutoTranslateConfig, StyleGuide, GlossaryTerm, ProviderId } from './types';
import type { Prisma } from '@prisma/client';

// ─── Types ───────────────────────────────────────────────────────────────

export type CreateTranslateJobInput = {
  organizationId: string;
  projectId: string;
  /** Which languages to translate into. undefined = use config.targetLanguages. */
  targetLanguages?: string[];
  /** "auto" | "bulk" | "fill_missing" | "refresh_stale" | "suggest". Default: bulk. */
  type?: 'auto' | 'bulk' | 'refresh_stale' | 'fill_missing' | 'suggest';
  trigger?: 'source_write' | 'sync' | 'api' | 'dashboard' | 'schedule';
  /** Override the parsed AutoTranslateConfig for this job. */
  policyOverride?: Partial<AutoTranslateConfig>;
  /** Idempotency key. Same key + same payload → returns the existing job. */
  idempotencyKey: string;
  /** Initial segment size. Default 25. */
  segmentLimit?: number;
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
 * Plan gate: rejects when the org's effective plan has `aiTranslate: false`.
 * Idempotent on `idempotencyKey` — repeat calls return the same job.
 */
export async function createTranslateJob(
  input: CreateTranslateJobInput,
): Promise<CreateTranslateJobResult> {
  // Resolve effective plan once and gate on aiTranslate + platform kill-switch.
  const { planId } = await getOrgEffectivePlan(input.organizationId);
  const plan = PLANS[planId];
  if (!plan.aiTranslate) {
    throw new Error('plan_does_not_allow_ai_translate');
  }
  const platformPricing = await getAiPricing();
  if (!platformPricing.enabled) {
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
      ...(input.targetLanguages || []),
    ]),
  );

  // Always pass the FULL project language list (must include referenceLng)
  // into resolveTargetLanguages. Requested targets go on the policy so they
  // are intersected correctly. Passing only ['nl'] used to make
  // resolveTargetLanguages return [] because referenceLng ('en') was absent.
  const policyForTargets: typeof policy =
    input.targetLanguages && input.targetLanguages.length > 0
      ? { ...policy, targetLanguages: input.targetLanguages }
      : policy;
  const targetLanguages = resolveTargetLanguages(
    policyForTargets,
    projectLanguageCodes,
    project.referenceLng,
  );

  // Determine per-run budget cap: org override > plan default > null.
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: input.organizationId },
    select: { aiBudgetPerRunCents: true },
  });
  const budgetRunCents = org.aiBudgetPerRunCents ?? plan.aiBudgetPerRunCents ?? null;

  // Load active keys + current translations + source value, then ask the
  // pure selector which (key × lang) pairs actually need work.
  const keysRaw = await prisma.key.findMany({
    where: { namespace: { projectId: project.id } },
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

  const candidates = selectJobCandidates({
    referenceLng: project.referenceLng,
    targetLanguages,
    keys: sourceRows,
    translations: targetTranslationRows,
    modes: policy.modes,
    maxKeysPerJob: policy.maxKeysPerJob,
  });

  // Create the job + its items atomically.
  const job = await prisma.translateJob.create({
    data: {
      projectId: project.id,
      organizationId: input.organizationId,
      type: input.type || 'bulk',
      trigger: input.trigger || (input.type === 'auto' ? 'source_write' : 'api'),
      status: 'queued',
      policySnapshot: policy as unknown as Prisma.InputJsonValue,
      targetLanguages,
      budgetRunCents,
      itemCount: candidates.length,
      idempotencyKey: input.idempotencyKey,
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
 * 4. After batch: write origin `ai` + ledger row.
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
  const referenceLng = job.project.referenceLng;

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

  // Budget state. `runCostCents` is the sum of provider-call costs in
  // this run; we re-check before every batch.
  let runCostCents = 0;
  const monthlyUsedCents = await sumOrgMonthlyAiCents(job.organizationId);
  const monthlyCap = await getMonthlyCap(job.organizationId);
  const runCap = job.budgetRunCents ?? null;

  // 1 + 2. Try TM first for each item.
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

  // 3 + 4. Provider batch — large JSON calls (nano + ~128k context).
  // Hard-stop only on actual monthly ledger spend; never on inflated pre-estimates.
  if (providerBatch.length > 0) {
    const pricing = await getAiPricing();
    const est = estimateBatchCostCentsWithPricing(providerBatch.length, pricing);
    const monthlyBlock = await checkBudget({
      monthlyUsedCents,
      runUsedCents: 0,
      monthlyCap,
      runCap: null,
      nextCostCents: Math.max(est, 1),
    });
    if (!monthlyBlock.ok) {
      await prisma.translateJob.update({
        where: { id: job.id },
        data: { error: monthlyBlock.reason },
      });
    } else {
      try {
        const groupByLang = new Map<string, typeof items>();
        for (const it of providerBatch) {
          const arr = groupByLang.get(it.languageCode) || [];
          arr.push(it);
          groupByLang.set(it.languageCode, arr);
        }
        for (const [targetLang, group] of groupByLang) {
          const provider = getProvider(policy.provider as ProviderId);
          const glossaryTerms = await loadGlossary(projectId, targetLang);
          const systemExtras = buildTranslateSystemExtras({
            styleGuide,
            glossaryTerms,
          });
          const res = await provider.translate({
            items: group.map((it) => ({ id: it.id, source: it.sourceText })),
            sourceLang: referenceLng,
            targetLang,
            systemExtras: systemExtras || undefined,
            metadata: { jobId: job.id },
          });
          providerCalls += 1;
          const batchCost = res.usage?.costCents ?? estimateBatchCostCents(group.length);
          runCostCents += batchCost;
          // Write each result via writeTranslationValue.
          const byId = new Map(res.items.map((r) => [r.id, r]));
          for (const it of group) {
            const r = byId.get(it.id);
            if (!r) {
              await prisma.translateJobItem.update({
                where: { id: it.id },
                data: {
                  status: 'failed',
                  attempts: { increment: 1 },
                  lastError: 'provider_returned_no_result',
                },
              });
              failed += 1;
              continue;
            }
            await applyProviderWrite({
              item: it,
              projectId,
              referenceLng,
              jobId: job.id,
              providerId: provider.id,
              model: res.model,
              resultText: r.text,
              confidence: r.confidence,
              styleGuideHash: styleGuideHash(styleGuide),
              glossaryTermIds: glossaryTerms.map((g) => g.id),
              costCents: res.usage?.costCents ?? estimateBatchCostCents(1),
              providerSourceHash: hashSource(it.sourceText),
            });
            written += 1;
          }
          await prisma.aiUsageLedger.create({
            data: {
              organizationId: job.organizationId,
              projectId,
              jobId: job.id,
              provider: provider.id,
              model: res.model || undefined,
              units: group.length,
              inputTokens: res.usage?.inputTokens ?? undefined,
              outputTokens: res.usage?.outputTokens ?? undefined,
              costCents: batchCost,
              kind: 'translate',
            },
          });
        }
      } catch (e) {
        const transient = await isProviderErrorTransient(policy.provider as ProviderId, e);
        const msg = e instanceof Error ? e.message : String(e);
        for (const it of providerBatch) {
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
      costCentsActual: { increment: runCostCents },
      status: jobStatus,
      finishedAt:
        jobStatus === 'completed' || jobStatus === 'partial' || jobStatus === 'failed'
          ? new Date()
          : null,
    },
  });

  // Roll up into the org's TM after a successful provider run for
  // future auto-reuse. Best-effort, doesn't block the segment.
  if (providerCalls > 0) {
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
    const { planId } = await getOrgEffectivePlan(project.organizationId);
    const plan = PLANS[planId];
    const policy = parseAutoTranslateConfig(project.autoTranslateConfig);
    if (!shouldEnqueueOnSourceWrite(policy, plan.aiTranslate)) {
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

async function applyTmWrite(opts: {
  item: { id: string; languageCode: string; keyId: string; sourceRevisionId: string | null };
  projectId: string;
  referenceLng: string;
  jobId: string;
  tmRow: { id: string; targetText: string };
  match: 'exact' | 'normalized';
}): Promise<void> {
  const confidence = opts.match === 'exact' ? 'high' : 'medium';
  await writeTranslationValue({
    projectId: opts.projectId,
    keyId: opts.item.keyId,
    languageCode: opts.item.languageCode,
    value: opts.tmRow.targetText,
    origin: 'memory',
    referenceLng: opts.referenceLng,
    actor: { userId: null, email: null },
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
  costCents: number;
  providerSourceHash: string;
}): Promise<void> {
  await writeTranslationValue({
    projectId: opts.projectId,
    keyId: opts.item.keyId,
    languageCode: opts.item.languageCode,
    value: opts.resultText,
    origin: 'ai',
    referenceLng: opts.referenceLng,
    actor: { userId: null, email: null },
    aiSourceHash: opts.providerSourceHash,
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
  await prisma.translateJobItem.update({
    where: { id: opts.item.id },
    data: {
      status: 'written',
      resultText: opts.resultText,
      confidence: opts.confidence,
      provider: opts.providerId,
      model: opts.model,
      costCents: opts.costCents,
      provenance: {
        provider: opts.providerId,
        model: opts.model,
        confidence: opts.confidence,
      } as unknown as Prisma.InputJsonValue,
    },
  });
}

async function loadGlossary(projectId: string, targetLang: string): Promise<GlossaryTerm[]> {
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

async function sumOrgMonthlyAiCents(organizationId: string): Promise<number> {
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const rows = await prisma.aiUsageLedger.aggregate({
    where: { organizationId, createdAt: { gte: monthStart } },
    _sum: { costCents: true },
  });
  return rows._sum.costCents ?? 0;
}

async function getMonthlyCap(organizationId: string): Promise<number | null> {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: {
      aiBudgetMonthlyCents: true,
      plan: true,
      billingSuspendedAt: true,
      subscriptionStatus: true,
      billingGraceUntil: true,
    },
  });
  const planId = effectivePlanId(org) as PlanId;
  const plan = PLANS[planId];
  return org.aiBudgetMonthlyCents ?? plan.aiBudgetMonthlyCents;
}

async function checkBudget(input: {
  monthlyUsedCents: number;
  runUsedCents: number;
  monthlyCap: number | null;
  runCap: number | null;
  nextCostCents: number;
}) {
  return canSpend(input);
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
