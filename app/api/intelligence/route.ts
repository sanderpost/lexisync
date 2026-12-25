export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { forbidden, loadAccess, type Access } from '@/lib/authz';
import {
  parseAutoTranslateConfig,
  DEFAULT_AUTO_TRANSLATE_CONFIG,
} from '@/lib/i18n-intelligence/policy';
import { parseStyleGuide } from '@/lib/i18n-intelligence/style';
import { parseQualityConfig, reviewRequiredFor } from '@/lib/quality-config';
import type { QualityConfig } from '@/lib/quality-config';
import { computeGetToCdnSteps } from '@/lib/get-to-cdn';
import {
  createTranslateJob,
  processTranslateSegment,
  cancelTranslateJob,
  retryQuarantinedItems,
} from '@/lib/i18n-intelligence/jobs';
import { drainOutbox } from '@/lib/outbox';
import { rateLimit } from '@/lib/rate-limit';

/**
 * Session-authenticated dashboard API for Phase 3 intelligence:
 *   policy · style guide · glossary · translate jobs · outbox drain.
 *
 * Single JSON envelope, action dispatch — mirrors the Phase 2 /api/quality
 * style so the dashboard doesn't need to learn per-action routes. All
 * writes go through the existing engine (writeTranslationValue is invoked
 * from inside the job processor — we never upsert translations here).
 */

type JobListItem = {
  id: string;
  type: string;
  status: string;
  trigger: string;
  targetLanguages: string[];
  itemCount: number;
  doneCount: number;
  tmHitCount: number;
  providerCallCount: number;
  failedCount: number;
  quarantinedCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  error: string | null;
};

function serializeJob(job: {
  id: string;
  type: string;
  status: string;
  trigger: string;
  targetLanguages: string[];
  itemCount: number;
  doneCount: number;
  tmHitCount: number;
  providerCallCount: number;
  failedCount: number;
  quarantinedCount: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  error: string | null;
}): JobListItem {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    trigger: job.trigger,
    targetLanguages: job.targetLanguages,
    itemCount: job.itemCount,
    doneCount: job.doneCount,
    tmHitCount: job.tmHitCount,
    providerCallCount: job.providerCallCount,
    failedCount: job.failedCount,
    quarantinedCount: job.quarantinedCount,
    startedAt: job.startedAt ? job.startedAt.toISOString() : null,
    finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
    error: job.error,
  };
}

type ProjectWithExtras = {
  id: string;
  organizationId: string;
  autoTranslateConfig: unknown;
  styleGuide: unknown;
  qualityConfig?: unknown;
  updatedAt?: Date;
};

// ─── GET (read-only views) ───────────────────────────────────────────────

// BUG-01: org-wide job list (Operations Center). Session-scoped, no projectId.
async function listOrgJobs(sp: URLSearchParams) {
  const status = sp.get('status') || undefined;
  const limit = Math.max(1, Math.min(100, Number(sp.get('limit') || 30)));
  const cursor = sp.get('cursor')?.trim() || '';
  const jobCursor = cursor ? { id: cursor } : undefined;
  const { getSession } = await import('@/lib/session');
  const session = await getSession();
  if (!session.isLoggedIn || !session.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const orgId = session.organizationId as string;
  // BUG-05: same rule as POST cancel_job (translate in every language), so the
  // Operations Center can show read-only instead of a Cancel button that fails.
  const access = session.userId ? await loadAccess(session.userId as string, orgId) : null;
  const canCancelJobs = !!access && access.can('translate') && access.canAll('translate');
  const orgJobs = await prisma.translateJob.findMany({
    where: { organizationId: orgId, ...(status ? { status } : {}) },
    orderBy: [{ id: 'desc' }],
    ...(jobCursor ? { cursor: jobCursor, skip: 1 } : {}),
    take: limit + 1,
    include: { project: { select: { id: true, name: true } } },
  });
  const grouped = await prisma.translateJob.groupBy({
    by: ['status'],
    where: { organizationId: orgId },
    _count: { _all: true },
  });
  const statusCounts: Record<string, number> = {};
  for (const g of grouped) statusCounts[g.status] = g._count._all;
  let nextCursor: string | null = null;
  let visible = orgJobs;
  if (orgJobs.length > limit) {
    visible = orgJobs.slice(0, limit);
    const last = visible[visible.length - 1];
    nextCursor = last ? last.id : null;
  }
  return NextResponse.json({
    jobs: visible.map((j) => ({
      ...serializeJob(j),
      // Slice I — Operations Center shows jobs across many projects.
      // We piggyback project name on each row so the FAB drawer can
      // badge the source project without a second round trip.
      projectId: j.projectId,
      projectName: j.project?.name ?? null,
    })),
    statusCounts,
    total: grouped.reduce((s, g) => s + g._count._all, 0),
    nextCursor,
    canCancelJobs,
  });
}

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const projectId = sp.get('projectId');
    const action = sp.get('action');
    if (!action) return NextResponse.json({ error: 'action required' }, { status: 400 });
    // BUG-01: scope=org has no projectId; it was rejected with 400 before reaching its branch.
    if (action === 'list_jobs' && sp.get('scope') === 'org') return await listOrgJobs(sp);
    if (!projectId) return NextResponse.json({ error: 'projectId required' }, { status: 400 });

    const auth = await requireSessionProject(projectId, 'read');
    if (!('project' in auth)) {
      const err = auth as { error?: string; status?: number };
      return NextResponse.json({ error: err.error }, { status: err.status ?? 401 });
    }
    const { project } = auth as {
      project: {
        id: string;
        organizationId: string;
        autoTranslateConfig: unknown;
        styleGuide: unknown;
        qualityConfig?: unknown;
        updatedAt?: Date;
      };
    };

    const projectUpdatedAt = (project as { updatedAt?: Date }).updatedAt;
    if (action === 'get_to_cdn') {
      const langs = await prisma.projectLanguage.findMany({
        where: { projectId },
        select: { code: true, name: true, isSource: true },
        orderBy: { code: 'asc' },
      });
      const referenceLng = (project as { referenceLng?: string }).referenceLng ?? 'en';
      const { qualityStatusSummaryFast } = await import('@/lib/quality');
      const fast = await qualityStatusSummaryFast(projectId);
      // Map fast.languages[] → perLanguage rows (errors sometimes absent → 0 fallback).
      // LanguageStatus: { language, isReference, keys, filled, empty, stale, unapproved, errors, warnings, ready }
      // `keys` is the total key count for that language in the project.
      const perLanguage = (fast.languages ?? []).map((l) => ({
        languageCode: l.language,
        total: l.keys ?? 0,
        filled: l.filled ?? 0,
        empty: l.empty ?? 0,
        stale: l.stale ?? 0,
        unapproved: l.unapproved ?? 0,
        errorCount: l.errors ?? 0,
      }));
      const projectLanguages = (langs ?? []).map((l) => ({
        code: l.code,
        name: l.name ?? undefined,
        isSource: l.isSource || l.code === referenceLng,
      }));
      const config = (project.qualityConfig ?? null) as unknown as QualityConfig | null;
      const reviewRequiredForLang = (lang: string, origin: string) => {
        if (!config) return false;
        try {
          return reviewRequiredFor({
            config: parseQualityConfig(
              config as unknown as Parameters<typeof parseQualityConfig>[0],
            ),
            languageCode: lang,
            origin,
            publishVersion: 'production',
          });
        } catch {
          return false;
        }
      };
      const steps = computeGetToCdnSteps({
        referenceLng,
        projectLanguages,
        qualityConfig: config,
        perLanguage,
        reviewRequiredForLang,
        defaultOrigin: 'human',
      });
      const body = JSON.stringify(steps);
      const etag =
        '"' + require('crypto').createHash('sha1').update(body).digest('hex').slice(0, 16) + '"';
      const ifNoneMatch = req.headers.get('if-none-match');
      if (ifNoneMatch && ifNoneMatch === etag) {
        return new NextResponse(null, {
          status: 304,
          headers: {
            ETag: etag,
            'Cache-Control': 'private, max-age=0, must-revalidate',
          },
        });
      }
      return new NextResponse(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          ETag: etag,
          'Cache-Control': 'private, max-age=5, stale-while-revalidate=30',
        },
      });
    }
    if (action === 'get_policy' || action === 'get_style') {
      const payload =
        action === 'get_policy'
          ? {
              policy: parseAutoTranslateConfig(project.autoTranslateConfig),
              defaultPolicy: DEFAULT_AUTO_TRANSLATE_CONFIG,
            }
          : { styleGuide: parseStyleGuide(project.styleGuide) };
      const etag = projectUpdatedAt
        ? '"p-' + new Date(projectUpdatedAt).getTime().toString(36) + '"'
        : null;
      if (etag) {
        const ifNoneMatch = req.headers.get('if-none-match');
        if (ifNoneMatch && ifNoneMatch === etag) {
          return new NextResponse(null, {
            status: 304,
            headers: {
              ETag: etag,
              'Cache-Control': 'private, max-age=0, must-revalidate',
            },
          });
        }
      }
      return NextResponse.json(payload, {
        headers: {
          ...(etag ? { ETag: etag } : {}),
          'Cache-Control': 'private, max-age=30, stale-while-revalidate=300',
        },
      });
    }

    if (action === 'list_glossary') {
      const terms = await prisma.glossaryTerm.findMany({
        where: { projectId },
        orderBy: [{ enabled: 'desc' }, { sourceTerm: 'asc' }],
      });
      return NextResponse.json({
        terms: terms.map((t) => ({
          id: t.id,
          sourceTerm: t.sourceTerm,
          languageCode: t.languageCode,
          targetTerm: t.targetTerm,
          kind: t.kind,
          caseSensitive: t.caseSensitive,
          notes: t.notes,
          enabled: t.enabled,
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
        })),
      });
    }

    if (action === 'list_jobs') {
      const status = sp.get('status') || undefined;
      // Slice E — cursor pagination on jobs (default 30, max 100). We keep
      // `total` (status groupBy aggregate) so existing dashboards don't break.
      const limit = Math.max(1, Math.min(100, Number(sp.get('limit') || 30)));
      const cursor = sp.get('cursor')?.trim() || '';
      const jobCursor = cursor ? { id: cursor } : undefined;
      const jobs = await prisma.translateJob.findMany({
        where: { projectId, ...(status ? { status } : {}) },
        orderBy: [{ id: 'desc' }],
        ...(jobCursor ? { cursor: jobCursor, skip: 1 } : {}),
        take: limit + 1,
      });
      // Status counts (separate aggregate — kept independent of limit).
      const grouped = await prisma.translateJob.groupBy({
        by: ['status'],
        where: { projectId },
        _count: { _all: true },
      });
      const statusCounts: Record<string, number> = {};
      for (const g of grouped) statusCounts[g.status] = g._count._all;
      let nextCursor: string | null = null;
      let visible = jobs;
      if (jobs.length > limit) {
        visible = jobs.slice(0, limit);
        const last = visible[visible.length - 1];
        nextCursor = last ? last.id : null;
      }
      return NextResponse.json({
        jobs: visible.map(serializeJob),
        statusCounts,
        total: grouped.reduce((s, g) => s + g._count._all, 0),
        nextCursor,
      });
    }

    if (action === 'get_job') {
      const id = sp.get('id');
      if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
      // Slice E — items cursor pagination replaces the old `take: 500`
      // so job-detail pages no longer risk serializing a runaway item list.
      // itemLimit default 100, itemCursor keyed on item id; nextItemCursor
      // returned alongside statusCounts so the panel can "Load more".
      const itemLimit = Math.max(1, Math.min(500, Number(sp.get('itemLimit') || 100)));
      const itemCursor = sp.get('itemCursor')?.trim() || '';
      const job = await prisma.translateJob.findFirst({
        where: { id, projectId },
        include: {
          items: {
            orderBy: [{ id: 'asc' }],
            ...(itemCursor ? { cursor: { id: itemCursor }, skip: 1 } : {}),
            take: itemLimit + 1,
          },
        },
      });
      if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
      let nextItemCursor: string | null = null;
      let visibleItems = job.items;
      if (job.items.length > itemLimit) {
        visibleItems = job.items.slice(0, itemLimit);
        const last = visibleItems[visibleItems.length - 1];
        nextItemCursor = last ? last.id : null;
      }
      return NextResponse.json({
        job: serializeJob(job),
        items: visibleItems.map((it) => ({
          id: it.id,
          keyId: it.keyId,
          languageCode: it.languageCode,
          status: it.status,
          sourceText: it.sourceText,
          resultText: it.resultText,
          confidence: it.confidence,
          provider: it.provider,
          attempts: it.attempts,
          lastError: it.lastError,
          quarantineReason: it.quarantineReason,
        })),
        statusCounts: visibleItems.reduce<Record<string, number>>((acc, it) => {
          acc[it.status] = (acc[it.status] || 0) + 1;
          return acc;
        }, {}),
        nextItemCursor,
      });
    }

    return NextResponse.json({ error: `Unknown action ${action}` }, { status: 400 });
  } catch (e) {
    console.error('[api/intelligence GET]', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

// ─── POST (writes + triggers) ────────────────────────────────────────────

type PostBody = {
  projectId?: string;
  action?: string;
  // policy
  policy?: Record<string, unknown>;
  // style
  styleGuide?: {
    tone?: string;
    formality?: string;
    capitalization?: string;
    uiRules?: string[];
    customNotes?: string;
  };
  // glossary
  termId?: string;
  sourceTerm?: string;
  targetTerm?: string | null;
  kind?: string;
  languageCode?: string | null;
  caseSensitive?: boolean;
  notes?: string | null;
  enabled?: boolean;
  // jobs
  jobType?: 'auto' | 'bulk' | 'fill_missing' | 'refresh_stale' | 'suggest';
  jobId?: string;
  drainLimit?: number;
};

export async function POST(req: Request) {
  try {
    let body: PostBody;
    try {
      body = (await req.json()) as PostBody;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }
    const projectId = String(body.projectId || '');
    const action = String(body.action || '');
    if (!projectId || !action) {
      return NextResponse.json({ error: 'projectId and action required' }, { status: 400 });
    }

    const auth = await requireSessionProject(
      projectId,
      ['set_policy', 'set_style', 'upsert_glossary_term', 'delete_glossary_term'].includes(action)
        ? 'project.manage'
        : 'translate',
    );
    if (!('project' in auth)) {
      const err = auth as { error?: string; status?: number };
      return NextResponse.json({ error: err.error }, { status: err.status ?? 401 });
    }
    const { project, organizationId } = auth as {
      project: {
        id: string;
        organizationId: string;
        autoTranslateConfig: unknown;
        styleGuide: unknown;
        qualityConfig?: unknown;
        updatedAt?: Date;
      };
      organizationId: string;
    };

    // Jobs write translations in every language of the project: not for translators (P2-02).
    if (
      !['set_policy', 'set_style', 'upsert_glossary_term', 'delete_glossary_term'].includes(
        action,
      ) &&
      !(auth as unknown as { access: Access }).access.canAll('translate')
    ) {
      return forbidden();
    }

    // ─── Policy ─────────────────────────────────────────────────────────
    if (action === 'set_policy') {
      const incoming = body.policy;
      if (!incoming || typeof incoming !== 'object') {
        return NextResponse.json({ error: 'policy object required' }, { status: 400 });
      }
      // Defensive: merge through parse so storage is always normalized.
      const normalized = parseAutoTranslateConfig(incoming);
      const updated = await prisma.project.update({
        where: { id: projectId },
        data: { autoTranslateConfig: normalized },
        select: { autoTranslateConfig: true },
      });
      return NextResponse.json({ policy: parseAutoTranslateConfig(updated.autoTranslateConfig) });
    }

    // ─── Style guide ────────────────────────────────────────────────────
    if (action === 'set_style') {
      const incoming = body.styleGuide;
      if (!incoming || typeof incoming !== 'object') {
        return NextResponse.json({ error: 'styleGuide object required' }, { status: 400 });
      }
      const normalized = parseStyleGuide(incoming);
      const updated = await prisma.project.update({
        where: { id: projectId },
        data: { styleGuide: normalized },
        select: { styleGuide: true },
      });
      return NextResponse.json({ styleGuide: parseStyleGuide(updated.styleGuide) });
    }

    // ─── Glossary ───────────────────────────────────────────────────────
    if (action === 'upsert_glossary_term') {
      const sourceTerm = String(body.sourceTerm || '').trim();
      const kind = String(body.kind || '');
      if (!sourceTerm) return NextResponse.json({ error: 'sourceTerm required' }, { status: 400 });
      if (!['required', 'preferred', 'forbidden'].includes(kind)) {
        return NextResponse.json(
          { error: 'kind must be required|preferred|forbidden' },
          { status: 400 },
        );
      }
      if (kind !== 'forbidden' && !String(body.targetTerm || '').trim()) {
        return NextResponse.json(
          { error: 'targetTerm required for required|preferred' },
          { status: 400 },
        );
      }
      const languageCode = body.languageCode ? String(body.languageCode).trim() : null;
      const targetTerm = body.targetTerm ?? null;
      const caseSensitive = typeof body.caseSensitive === 'boolean' ? body.caseSensitive : false;
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;
      const notes = body.notes ?? null;

      // Upsert keyed on (projectId, sourceTerm, languageCode).
      const existing = await prisma.glossaryTerm.findFirst({
        where: { projectId, sourceTerm, languageCode },
      });
      let row;
      if (existing) {
        row = await prisma.glossaryTerm.update({
          where: { id: existing.id },
          data: { targetTerm, kind, caseSensitive, notes, enabled },
        });
      } else {
        row = await prisma.glossaryTerm.create({
          data: {
            projectId,
            sourceTerm,
            languageCode,
            targetTerm,
            kind,
            caseSensitive,
            notes,
            enabled,
          },
        });
      }
      return NextResponse.json({
        term: {
          id: row.id,
          sourceTerm: row.sourceTerm,
          languageCode: row.languageCode,
          targetTerm: row.targetTerm,
          kind: row.kind,
          caseSensitive: row.caseSensitive,
          notes: row.notes,
          enabled: row.enabled,
        },
      });
    }

    if (action === 'delete_glossary_term') {
      const id = String(body.termId || '');
      if (!id) return NextResponse.json({ error: 'termId required' }, { status: 400 });
      await prisma.glossaryTerm.deleteMany({ where: { id, projectId } });
      return NextResponse.json({ ok: true });
    }

    // ─── Jobs ───────────────────────────────────────────────────────────
    if (action === 'start_job') {
      if (
        !(await rateLimit({ key: `intel:${organizationId}`, limit: 120, windowMs: 3_600_000 })).ok
      ) {
        return NextResponse.json({ error: 'Too many intelligence operations' }, { status: 429 });
      }
      const jobType = (body.jobType || 'fill_missing') as
        'auto' | 'bulk' | 'fill_missing' | 'refresh_stale' | 'suggest';
      // Per-type policy override keeps the stored config safe while still
      // letting a "fill missing" dashboard button ignore refreshStale etc.
      const basePolicy = parseAutoTranslateConfig(project.autoTranslateConfig);
      const policyOverride =
        jobType === 'refresh_stale'
          ? { modes: { fillMissing: false, refreshStale: true, suggestOnly: false } }
          : jobType === 'fill_missing'
            ? { modes: { fillMissing: true, refreshStale: false, suggestOnly: false } }
            : jobType === 'suggest'
              ? {
                  modes: { fillMissing: false, refreshStale: false, suggestOnly: true },
                  writeMode: 'suggest' as const,
                }
              : undefined;

      // Idempotency: include timestamp + nonce so repeated clicks get the
      // same job within a window. The engine handles true idempotency via
      // its own key but we want fresh jobs on distinct clicks.
      const idempotencyKey = `dashboard:${projectId}:${jobType}:${Date.now()}:${randomBytes(4).toString('hex')}`;
      try {
        const result = await createTranslateJob({
          organizationId,
          projectId,
          type: jobType,
          trigger: 'dashboard',
          idempotencyKey,
          policyOverride,
          createdById: (auth as { actor?: { userId?: string | null } }).actor?.userId ?? null,
        });
        return NextResponse.json({
          jobId: result.jobId,
          status: result.status,
          itemCount: result.itemCount,
          targetLanguages: result.targetLanguages,
          reused: result.reused,
        });
      } catch (e) {
        return NextResponse.json(
          { error: e instanceof Error ? e.message : 'Failed to start job' },
          { status: 400 },
        );
      }
    }

    if (action === 'cancel_job') {
      const jobId = String(body.jobId || '');
      if (!jobId) return NextResponse.json({ error: 'jobId required' }, { status: 400 });
      const job = await prisma.translateJob.findFirst({ where: { id: jobId, projectId } });
      if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
      const result = await cancelTranslateJob(jobId);
      return NextResponse.json({ cancelled: result.cancelled });
    }

    if (action === 'retry_quarantined') {
      const jobId = String(body.jobId || '');
      if (!jobId) return NextResponse.json({ error: 'jobId required' }, { status: 400 });
      const job = await prisma.translateJob.findFirst({ where: { id: jobId, projectId } });
      if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
      const result = await retryQuarantinedItems(jobId);
      return NextResponse.json({ retried: result.retried });
    }

    if (action === 'process_segment') {
      // Internal hook used by the dashboard "Drain outbox" button so jobs
      // can advance without the cron running.
      const jobId = String(body.jobId || '');
      const offset = typeof body.drainLimit === 'number' ? Math.max(0, body.drainLimit) : 0;
      const limit = typeof body.drainLimit === 'number' ? body.drainLimit : 25;
      if (!jobId) return NextResponse.json({ error: 'jobId required' }, { status: 400 });
      const job = await prisma.translateJob.findFirst({ where: { id: jobId, projectId } });
      if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
      const result = await processTranslateSegment({ jobId, offset, limit });
      return NextResponse.json(result);
    }

    if (action === 'drain') {
      if (
        !(await rateLimit({ key: `intel:${organizationId}`, limit: 120, windowMs: 3_600_000 })).ok
      ) {
        return NextResponse.json({ error: 'Too many intelligence operations' }, { status: 429 });
      }
      // Drain global outbox — used by the dashboard to advance any
      // queued translate.segment events for this project without waiting
      // for cron. Best-effort: caps at 20 to avoid runaway calls.
      const drainLimit = Math.max(1, Math.min(20, Number(body.drainLimit || 10)));
      const results = await drainOutbox(drainLimit);
      const summary = {
        attempted: results.length,
        processed: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
      };
      return NextResponse.json({ results, summary });
    }

    return NextResponse.json({ error: `Unknown action ${action}` }, { status: 400 });
  } catch (e) {
    console.error('[api/intelligence POST]', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
