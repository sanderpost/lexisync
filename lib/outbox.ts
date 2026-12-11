import prisma from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';

export type OutboxType =
  'publish.artifacts' | 'quality.validate' | 'translate.segment' | 'usage.aggregate';

type Tx = Prisma.TransactionClient;

export async function enqueueOutbox(
  data: {
    type: OutboxType;
    projectId?: string | null;
    aggregateType?: string | null;
    aggregateId?: string | null;
    payload: Prisma.InputJsonValue;
    idempotencyKey: string;
  },
  tx?: Tx,
) {
  const db = tx || prisma;
  return db.outboxEvent.upsert({
    where: { idempotencyKey: data.idempotencyKey },
    create: {
      type: data.type,
      projectId: data.projectId || null,
      aggregateType: data.aggregateType || null,
      aggregateId: data.aggregateId || null,
      payload: data.payload,
      idempotencyKey: data.idempotencyKey,
      status: 'pending',
    },
    update: {},
  });
}

/** Process a single outbox row idempotently. Safe to call multiple times. */
export async function processOutboxEvent(eventId: string) {
  const event = await prisma.outboxEvent.findUnique({ where: { id: eventId } });
  if (!event) return { ok: false as const, reason: 'not_found' };
  if (event.status === 'processed') return { ok: true as const, reason: 'already_processed' };

  await prisma.outboxEvent.update({
    where: { id: eventId },
    data: { status: 'processing', attempts: { increment: 1 } },
  });

  try {
    if (event.type === 'publish.artifacts') {
      const payload = event.payload as { manifestId?: string };
      if (!payload.manifestId) throw new Error('manifestId missing in outbox payload');
      const { materializeManifestArtifacts } = await import('@/lib/publish-manifest');
      await materializeManifestArtifacts(payload.manifestId);
    } else if (event.type === 'quality.validate') {
      const payload = event.payload as { projectId?: string; languages?: string[] };
      const pid = payload.projectId || event.projectId;
      if (!pid) throw new Error('projectId missing in quality.validate payload');
      const { validateProject } = await import('@/lib/quality');
      const { dispatchWebhooks } = await import('@/lib/webhooks');
      const report = await validateProject(pid, {
        languages: payload.languages,
        persist: true,
      });
      await dispatchWebhooks(pid, 'issue', {
        action: 'quality.validate',
        ready: report.ready,
        checked: report.checked,
        byCode: report.byCode,
        blocking: report.blocking.length,
      });
      await dispatchWebhooks(pid, 'job', {
        action: 'quality.validate',
        ready: report.ready,
        checked: report.checked,
      });
    } else if (event.type === 'translate.segment') {
      const payload = event.payload as {
        jobId?: string;
        offset?: number;
        limit?: number;
      };
      if (!payload.jobId) throw new Error('jobId missing in translate.segment payload');
      const { processTranslateSegment } = await import('@/lib/i18n-intelligence/jobs');
      await processTranslateSegment({
        jobId: payload.jobId,
        offset: typeof payload.offset === 'number' ? payload.offset : 0,
        limit: typeof payload.limit === 'number' ? payload.limit : 25,
      });
    } else if (event.type === 'usage.aggregate') {
      // Placeholder for monthly usage rollup. The actual aggregation can
      // run inline or via a scheduled job; outbox only needs to ack.
      // Keeping the branch here so the outbox dispatcher never throws
      // `Unknown outbox type` for it.
    } else {
      throw new Error(`Unknown outbox type: ${event.type}`);
    }

    await prisma.outboxEvent.update({
      where: { id: eventId },
      data: { status: 'processed', processedAt: new Date(), lastError: null },
    });
    return { ok: true as const, reason: 'processed' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.outboxEvent.update({
      where: { id: eventId },
      data: { status: 'failed', lastError: msg },
    });
    return { ok: false as const, reason: 'failed', error: msg };
  }
}

/** Drain pending/failed publish events (retry). */
export async function drainOutbox(limit = 20) {
  const rows = await prisma.outboxEvent.findMany({
    where: { status: { in: ['pending', 'failed'] }, attempts: { lt: 8 } },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  const results = [];
  for (const r of rows) {
    results.push({ id: r.id, ...(await processOutboxEvent(r.id)) });
  }
  return results;
}
