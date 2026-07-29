import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requireOrgFromApiKey } from '@/lib/auth';
import { PLANS } from '@/lib/plans';
import { rateLimit } from '@/lib/rate-limit';
import { createTranslateJob } from '@/lib/i18n-intelligence/jobs';
import { AI_TRANSLATE_COOLDOWN_MS, AI_TRANSLATE_MAX_KEYS, hashSource } from '@/lib/ai-translate';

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
    // Reference language (Locize-style) drives AI: translate FROM referenceLng.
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
      maxKeysPerRun: AI_TRANSLATE_MAX_KEYS,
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
      // Missing/empty target → needs translation
      if (!tgt || !tgt.value?.trim()) {
        dirty += 1;
        continue;
      }
      // Manual translation (never AI'd) is clean — don't count as dirty
      if (!tgt.aiSourceHash) continue;
      // AI'd before, but source text changed since → dirty again
      if (tgt.aiSourceHash !== hashSource(src)) dirty += 1;
    }
  }
  return dirty;
}

/** POST: enqueue dirty keys through the single Phase-3 translate-job pipeline. */
export async function POST(req: Request) {
  try {
    const auth = await resolveOrg(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!rateLimit({ key: `ai:${auth.orgId}`, limit: 30, windowMs: 3_600_000 }).ok) {
      return NextResponse.json({ error: 'Too many AI translate requests' }, { status: 429 });
    }
    const body = await req.json();
    const projectId = body.projectId as string | undefined;
    const languageCode = (body.languageCode as string | undefined)?.toLowerCase();
    if (!projectId || !languageCode)
      return NextResponse.json({ error: 'projectId and languageCode required' }, { status: 400 });
    const plan = PLANS[auth.plan] ?? PLANS.free;
    if (!plan.aiTranslate)
      return NextResponse.json(
        { error: 'AI translate is a Pro feature. Upgrade to unlock.' },
        { status: 403 },
      );
    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: auth.orgId },
    });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const sourceLng = project.referenceLng || 'en';
    if (languageCode === sourceLng)
      return NextResponse.json(
        { error: 'Cannot AI-translate the source language' },
        { status: 400 },
      );
    const last = await prisma.aiTranslateRun.findFirst({
      where: { projectId, languageCode },
      orderBy: { createdAt: 'desc' },
    });
    if (last) {
      const left = last.createdAt.getTime() + AI_TRANSLATE_COOLDOWN_MS - Date.now();
      if (left > 0)
        return NextResponse.json(
          { error: 'Regeneration cooldown active', cooldownMs: left },
          { status: 429 },
        );
    }
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: languageCode } },
      create: { projectId, code: languageCode, name: languageCode, isSource: false },
      update: {},
    });
    const before = await countDirtyKeys(projectId, sourceLng, languageCode);
    if (!before)
      return NextResponse.json({
        ok: true,
        translated: 0,
        remainingDirty: 0,
        cooldownMs: 0,
        jobId: null,
      });
    const out = await createTranslateJob({
      organizationId: auth.orgId,
      projectId,
      type: 'fill_missing',
      trigger: 'dashboard',
      targetLanguages: [languageCode],
      segmentLimit: AI_TRANSLATE_MAX_KEYS,
      policyOverride: {
        modes: { fillMissing: true, refreshStale: true, suggestOnly: false },
        maxKeysPerJob: AI_TRANSLATE_MAX_KEYS,
      },
      idempotencyKey: `ai:${projectId}:${languageCode}:${Date.now()}`,
    });
    await prisma.aiTranslateRun.create({
      data: {
        projectId,
        languageCode,
        userId: auth.userId,
        keysTranslated: Math.min(before, out.itemCount),
      },
    });
    const remainingDirty = await countDirtyKeys(projectId, sourceLng, languageCode);
    return NextResponse.json({
      ok: true,
      translated: Math.max(0, before - remainingDirty),
      remainingDirty,
      cooldownMs: AI_TRANSLATE_COOLDOWN_MS,
      jobId: out.jobId,
    });
  } catch (e) {
    console.error('[ai/translate]', e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'AI translate failed' },
      { status: 500 },
    );
  }
}
