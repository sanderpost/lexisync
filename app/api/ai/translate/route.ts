import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requireOrgFromApiKey } from '@/lib/auth';
import { PLANS, isUnlimited } from '@/lib/plans';
import { rateLimit } from '@/lib/rate-limit';
import { createTranslateJob, runTranslateJobToCompletion } from '@/lib/i18n-intelligence/jobs';
import { AI_TRANSLATE_COOLDOWN_MS, AI_TRANSLATE_MAX_KEYS, hashSource } from '@/lib/ai-translate';

/** Provider batch size (not catalog cap). */
const AI_SEGMENT_SIZE = 250;
/** Hard ceiling for one job — full catalog for typical Pro plans. */
const AI_FULL_CATALOG_CAP = 50_000;

async function resolveOrg(req: Request) {
  const org = await requireOrgFromApiKey(req);
  if (org) {
    const { getOrgEffectivePlan } = await import('@/lib/billing');
    const { planId } = await getOrgEffectivePlan(org.id);
    return { orgId: org.id, userId: null as string | null, plan: planId };
  }
  const session = await getSession();
  if (!session.organizationId) return null;
  const { getOrgEffectivePlan } = await import('@/lib/billing');
  const { planId } = await getOrgEffectivePlan(session.organizationId);
  return { orgId: session.organizationId, userId: session.userId || null, plan: planId };
}

/** GET status: dirty key count + cooldown remaining for a target language. */
export async function GET(req: Request) {
  try {
    const auth = await resolveOrg(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    const languageCode = searchParams.get('language')?.toLowerCase();
    if (!projectId || !languageCode) {
      return NextResponse.json({ error: 'projectId and language required' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: auth.orgId },
    });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const plan = PLANS[auth.plan] ?? PLANS.free;
    const sourceLng = project.referenceLng || 'en';

    if (languageCode === sourceLng) {
      return NextResponse.json({
        enabled: plan.aiTranslate,
        isSource: true,
        dirty: 0,
        cooldownMs: 0,
        cooldownUntil: null,
      });
    }

    const dirty = await countDirtyKeys(projectId, sourceLng, languageCode);

    const last = await prisma.aiTranslateRun.findFirst({
      where: { projectId, languageCode },
      orderBy: { createdAt: 'desc' },
    });
    let cooldownMs = 0;
    let cooldownUntil: string | null = null;
    if (last) {
      const until = last.createdAt.getTime() + AI_TRANSLATE_COOLDOWN_MS;
      const left = until - Date.now();
      if (left > 0) {
        cooldownMs = left;
        cooldownUntil = new Date(until).toISOString();
      }
    }

    return NextResponse.json({
      enabled: plan.aiTranslate,
      isSource: false,
      dirty,
      cooldownMs,
      cooldownUntil,
      /** @deprecated batch hint — POST now processes the full dirty set */
      maxKeysPerRun: AI_FULL_CATALOG_CAP,
      fullCatalog: true,
      plan: plan.id,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

async function countDirtyKeys(projectId: string, sourceLng: string, targetLng: string) {
  const namespaces = await prisma.namespace.findMany({
    where: { projectId },
    include: {
      keys: {
        include: {
          translations: {
            where: { languageCode: { in: [sourceLng, targetLng] } },
          },
        },
      },
    },
  });

  let dirty = 0;
  for (const ns of namespaces) {
    for (const key of ns.keys) {
      const src = key.translations.find((t) => t.languageCode === sourceLng)?.value;
      if (!src?.trim()) continue;
      const tgt = key.translations.find((t) => t.languageCode === targetLng);
      if (!tgt || !tgt.value?.trim()) {
        dirty += 1;
        continue;
      }
      if (!tgt.aiSourceHash) continue;
      if (tgt.aiSourceHash !== hashSource(src)) dirty += 1;
    }
  }
  return dirty;
}

/**
 * POST: translate the full dirty set for one target language.
 * Creates a Phase-3 job with all candidates and drains segments until done
 * (or serverless time budget). Client may call again if remainingDirty > 0.
 */
export async function POST(req: Request) {
  try {
    const auth = await resolveOrg(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const projectId = body.projectId as string | undefined;
    const languageCode = (body.languageCode as string | undefined)?.toLowerCase();
    const continueJobId = body.jobId as string | undefined;

    // Per-org per-isolate rate limit. Continue-job calls bucket under their own
    // jobId so resuming an in-flight job doesn't double-count against fresh
    // starts. Idempotency keys on createTranslateJob already prevent duplicate
    // jobs, and the provider's real cost cap is the actual gate — this only
    // throttles abuse, so the limit sits comfortably above expected traffic.
    const rateKey = continueJobId
      ? `ai:${auth.orgId}:continue:${continueJobId}`
      : `ai:${auth.orgId}`;
    if (!rateLimit({ key: rateKey, limit: 120, windowMs: 3_600_000 }).ok) {
      return NextResponse.json({ error: 'Too many AI translate requests' }, { status: 429 });
    }

    if (!projectId || !languageCode) {
      return NextResponse.json({ error: 'projectId and languageCode required' }, { status: 400 });
    }

    const plan = PLANS[auth.plan] ?? PLANS.free;
    if (!plan.aiTranslate) {
      return NextResponse.json(
        { error: 'AI translate is a Pro feature. Upgrade to unlock.' },
        { status: 403 },
      );
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: auth.orgId },
    });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const sourceLng = project.referenceLng || 'en';
    if (languageCode === sourceLng) {
      return NextResponse.json(
        { error: 'Cannot AI-translate the source language' },
        { status: 400 },
      );
    }

    // Cooldown only on fresh starts (not continue of an in-flight job).
    if (!continueJobId) {
      const last = await prisma.aiTranslateRun.findFirst({
        where: { projectId, languageCode },
        orderBy: { createdAt: 'desc' },
      });
      if (last) {
        const left = last.createdAt.getTime() + AI_TRANSLATE_COOLDOWN_MS - Date.now();
        if (left > 0) {
          return NextResponse.json(
            { error: 'Regeneration cooldown active', cooldownMs: left },
            { status: 429 },
          );
        }
      }
    }

    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: languageCode } },
      create: { projectId, code: languageCode, name: languageCode, isSource: false },
      update: {},
    });

    const before = await countDirtyKeys(projectId, sourceLng, languageCode);
    if (!before && !continueJobId) {
      return NextResponse.json({
        ok: true,
        translated: 0,
        remainingDirty: 0,
        cooldownMs: 0,
        jobId: null,
        complete: true,
      });
    }

    const catalogCap = isUnlimited(plan.maxKeys)
      ? AI_FULL_CATALOG_CAP
      : Math.min(Math.max(plan.maxKeys, 500), AI_FULL_CATALOG_CAP);

    let jobId = continueJobId || null;

    if (jobId) {
      const existing = await prisma.translateJob.findFirst({
        where: { id: jobId, projectId, organizationId: auth.orgId },
      });
      if (!existing) {
        return NextResponse.json({ error: 'Job not found' }, { status: 404 });
      }
    } else {
      const out = await createTranslateJob({
        organizationId: auth.orgId,
        projectId,
        type: 'fill_missing',
        trigger: 'dashboard',
        targetLanguages: [languageCode],
        // First segment still runs inside create; full drain follows.
        segmentLimit: AI_SEGMENT_SIZE,
        policyOverride: {
          modes: { fillMissing: true, refreshStale: true, suggestOnly: false },
          maxKeysPerJob: catalogCap,
          maxProviderCallsPerJob: catalogCap,
        },
        idempotencyKey: `ai:${projectId}:${languageCode}:${Date.now()}`,
      });
      jobId = out.jobId;
    }

    const run = await runTranslateJobToCompletion(jobId, {
      segmentLimit: AI_SEGMENT_SIZE,
      maxSegments: 500,
      maxMs: 120_000,
    });

    const remainingDirty = await countDirtyKeys(projectId, sourceLng, languageCode);
    const translated = Math.max(0, before - remainingDirty);
    const complete = remainingDirty === 0 && run.pending === 0;

    await prisma.aiTranslateRun.create({
      data: {
        projectId,
        languageCode,
        userId: auth.userId,
        keysTranslated: translated,
      },
    });

    // Debug payload when nothing moved — helps diagnose empty candidate sets / provider fails.
    let debug: Record<string, unknown> | undefined;
    if (translated === 0 && (before > 0 || remainingDirty > 0)) {
      const job = await prisma.translateJob.findUnique({
        where: { id: jobId! },
        select: {
          itemCount: true,
          targetLanguages: true,
          status: true,
          error: true,
          doneCount: true,
        },
      });
      const byStatus = await prisma.translateJobItem.groupBy({
        by: ['status'],
        where: { jobId: jobId! },
        _count: { _all: true },
      });
      const failedSample = await prisma.translateJobItem.findMany({
        where: {
          jobId: jobId!,
          OR: [{ status: 'failed' }, { status: 'quarantined' }, { lastError: { not: null } }],
        },
        take: 5,
        select: { status: true, lastError: true, languageCode: true },
      });
      debug = {
        itemCount: job?.itemCount,
        targetLanguages: job?.targetLanguages,
        jobStatus: job?.status,
        jobError: job?.error,
        itemStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
        failedSample,
        referenceLng: sourceLng,
      };
    }

    return NextResponse.json({
      ok: true,
      translated,
      remainingDirty,
      /** Keep a short cooldown only when fully done; allow immediate continue otherwise. */
      cooldownMs: complete ? AI_TRANSLATE_COOLDOWN_MS : 0,
      jobId,
      complete,
      jobStatus: run.jobStatus,
      segments: run.segments,
      timedOut: run.timedOut,
      pendingItems: run.pending,
      doneCount: run.doneCount,
      ...(debug ? { debug } : {}),
    });
  } catch (e) {
    console.error('[ai/translate]', e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'AI translate failed' },
      { status: 500 },
    );
  }
}
