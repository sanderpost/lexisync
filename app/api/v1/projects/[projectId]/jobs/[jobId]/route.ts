import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import prisma from '@/lib/prisma';
import {
  cancelTranslateJob,
  retryQuarantinedItems,
} from '@/lib/i18n-intelligence/jobs';

export const runtime = 'nodejs';

export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string; jobId: string }> };

/**
 * GET — fetch a single translate job with progress + recent items.
 *
 * The job must belong to the project; otherwise we return 404 (avoids
 * leaking job ids across projects).
 *
 * Query params:
 *   itemsLimit  default 100, max 500 — cap on recent items returned.
 */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, jobId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const job = await prisma.translateJob.findFirst({
    where: { id: jobId, projectId: project.id },
    select: {
      id: true,
      type: true,
      trigger: true,
      status: true,
      targetLanguages: true,
      itemCount: true,
      doneCount: true,
      tmHitCount: true,
      providerCallCount: true,
      failedCount: true,
      quarantinedCount: true,
      costCentsActual: true,
      costCentsEstimated: true,
      budgetRunCents: true,
      createdAt: true,
      startedAt: true,
      finishedAt: true,
      error: true,
      policySnapshot: true,
      idempotencyKey: true,
    },
  });
  if (!job) return apiError('not_found', 'Job not found', 404);

  // Item status counts come from a groupBy so the dashboard can show
  // progress (pending / written / quarantined / failed / tm_hit).
  const grouped = await prisma.translateJobItem.groupBy({
    by: ['status'],
    where: { jobId: job.id },
    _count: { _all: true },
  });
  const itemCounts: Record<string, number> = {};
  for (const g of grouped) itemCounts[g.status] = g._count._all;

  const { searchParams } = new URL(req.url);
  const itemsLimit = Math.min(
    Math.max(parseInt(searchParams.get('itemsLimit') || '100', 10) || 100, 1),
    500,
  );

  const items = await prisma.translateJobItem.findMany({
    where: { jobId: job.id },
    orderBy: { createdAt: 'asc' },
    take: itemsLimit,
    select: {
      id: true,
      keyId: true,
      languageCode: true,
      status: true,
      sourceText: true,
      resultText: true,
      confidence: true,
      provider: true,
      model: true,
      attempts: true,
      lastError: true,
      quarantineReason: true,
      sourceRevisionId: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return apiOk({
    id: job.id,
    type: job.type,
    trigger: job.trigger,
    status: job.status,
    targetLanguages: job.targetLanguages,
    progress: {
      total: job.itemCount,
      done: job.doneCount,
      tmHits: job.tmHitCount,
      providerCalls: job.providerCallCount,
      failed: job.failedCount,
      quarantined: job.quarantinedCount,
    },
    itemCounts,
    costCentsActual: job.costCentsActual,
    costCentsEstimated: job.costCentsEstimated,
    budgetRunCents: job.budgetRunCents,
    policySnapshot: job.policySnapshot,
    idempotencyKey: job.idempotencyKey,
    error: job.error,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    items: items.map((it) => ({
      id: it.id,
      keyId: it.keyId,
      languageCode: it.languageCode,
      status: it.status,
      sourceText: it.sourceText,
      resultText: it.resultText,
      confidence: it.confidence,
      provider: it.provider,
      model: it.model,
      attempts: it.attempts,
      lastError: it.lastError,
      quarantineReason: it.quarantineReason,
      sourceRevisionId: it.sourceRevisionId,
      createdAt: it.createdAt,
      updatedAt: it.updatedAt,
    })),
  });
}

type JobActionBody = { action?: string };

/**
 * POST — act on a translate job.
 *
 * Body: { action: 'cancel' | 'retry_quarantined' }
 *
 * - 'cancel'             → cancelTranslateJob (writes cancelled + finishedAt;
 *                           pending items → skipped).
 * - 'retry_quarantined'  → retryQuarantinedItems (flips quarantined → pending,
 *                           resets attempts, re-enqueues a segment).
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId, jobId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  // Confirm the job exists under this project before mutating.
  const exists = await prisma.translateJob.findFirst({
    where: { id: jobId, projectId: project.id },
    select: { id: true },
  });
  if (!exists) return apiError('not_found', 'Job not found', 404);

  let body: JobActionBody = {};
  try {
    body = (await req.json()) as JobActionBody;
  } catch {
    /* empty body */
  }

  switch (body.action) {
    case 'cancel': {
      const out = await cancelTranslateJob(jobId);
      if (!out.cancelled) {
        return apiError(
          'invalid_state',
          'Job is already in a terminal state (completed or cancelled).',
          409,
        );
      }
      return apiOk({ jobId, action: 'cancel', status: 'cancelled' });
    }
    case 'retry_quarantined': {
      const out = await retryQuarantinedItems(jobId);
      return apiOk({
        jobId,
        action: 'retry_quarantined',
        retried: out.retried,
        status: out.retried > 0 ? 'queued' : 'no_change',
      });
    }
    default:
      return apiError(
        'invalid_action',
        "action must be 'cancel' or 'retry_quarantined'.",
        400,
      );
  }
}