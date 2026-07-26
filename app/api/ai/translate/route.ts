import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requireOrgFromApiKey } from '@/lib/auth';
import { PLANS, type PlanId, normalizePlanId } from '@/lib/plans';
import { assertValueSize, sumOrgSourceWords } from '@/lib/subscription';
import {
  AI_TRANSLATE_COOLDOWN_MS,
  AI_TRANSLATE_MAX_KEYS,
  aiTranslateBatch,
  hashSource,
} from '@/lib/ai-translate';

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
    // Source language drives AI: translate FROM project.sourceLanguage
    // (kept aligned with what saveMissing writes into). Falling back to
    // referenceLng ensures backwards compat with older projects.
    const sourceLng = project.sourceLanguage || project.referenceLng || 'en';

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

/** POST: AI-translate dirty keys for one target language. */
export async function POST(req: Request) {
  try {
    const auth = await resolveOrg(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const projectId = body.projectId as string | undefined;
    const languageCode = (body.languageCode as string | undefined)?.toLowerCase();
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

    // Source language drives AI: translate FROM project.sourceLanguage
    // (kept aligned with what saveMissing writes into). Falling back to
    // referenceLng ensures backwards compat with older projects.
    const sourceLng = project.sourceLanguage || project.referenceLng || 'en';
    if (languageCode === sourceLng) {
      return NextResponse.json(
        { error: 'Cannot AI-translate the source language' },
        { status: 400 },
      );
    }

    // Cooldown
    const last = await prisma.aiTranslateRun.findFirst({
      where: { projectId, languageCode },
      orderBy: { createdAt: 'desc' },
    });
    if (last) {
      const until = last.createdAt.getTime() + AI_TRANSLATE_COOLDOWN_MS;
      const left = until - Date.now();
      if (left > 0) {
        return NextResponse.json(
          {
            error: 'Regeneration cooldown active',
            cooldownMs: left,
            cooldownUntil: new Date(until).toISOString(),
          },
          { status: 429 },
        );
      }
    }

    // Ensure language registered
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: languageCode } },
      create: { projectId, code: languageCode, name: languageCode, isSource: false },
      update: {},
    });

    const namespaces = await prisma.namespace.findMany({
      where: { projectId },
      include: {
        keys: {
          include: {
            translations: {
              where: { languageCode: { in: [sourceLng, languageCode] } },
            },
          },
          orderBy: { identifier: 'asc' },
        },
      },
    });

    type Job = {
      keyId: string;
      namespace: string;
      identifier: string;
      source: string;
      sourceHash: string;
    };
    const jobs: Job[] = [];

    for (const ns of namespaces) {
      for (const key of ns.keys) {
        const src = key.translations.find((t) => t.languageCode === sourceLng)?.value;
        if (!src?.trim()) continue;
        const h = hashSource(src);
        const tgt = key.translations.find((t) => t.languageCode === languageCode);
        // skip if target filled and either never AI'd (manual) or AI hash still matches
        if (tgt?.value?.trim()) {
          if (!tgt.aiSourceHash) continue; // manual — leave alone
          if (tgt.aiSourceHash === h) continue; // AI still in sync
        }
        jobs.push({
          keyId: key.id,
          namespace: ns.name,
          identifier: key.identifier,
          source: src,
          sourceHash: h,
        });
      }
    }

    if (!jobs.length) {
      return NextResponse.json({
        ok: true,
        translated: 0,
        message: 'No dirty keys — source unchanged since last AI translate',
        cooldownMs: 0,
      });
    }

    const batch = jobs.slice(0, AI_TRANSLATE_MAX_KEYS);
    // composite key namespace::identifier for uniqueness across namespaces
    const items = batch.map((j) => ({
      key: `${j.namespace}::${j.identifier}`,
      source: j.source,
    }));

    const translated = await aiTranslateBatch({
      items,
      sourceLang: sourceLng,
      targetLang: languageCode,
      productContext: `App: LexiSync project “${project.name}”. UI/product copy.`,
    });

    let saved = 0;
    const { writeTranslationValue } = await import('@/lib/revisions');
    for (const j of batch) {
      const val = translated[`${j.namespace}::${j.identifier}`];
      if (typeof val !== 'string') continue;
      const sizeErr = assertValueSize(val, auth.plan);
      if (sizeErr) continue;
      await writeTranslationValue({
        projectId,
        keyId: j.keyId,
        languageCode,
        value: val,
        origin: 'ai',
        referenceLng: sourceLng,
        aiSourceHash: j.sourceHash,
        actor: { userId: auth.userId, email: null },
      });
      saved += 1;
    }

    const run = await prisma.aiTranslateRun.create({
      data: {
        projectId,
        languageCode,
        userId: auth.userId,
        keysTranslated: saved,
      },
    });

    const cooldownUntil = new Date(
      run.createdAt.getTime() + AI_TRANSLATE_COOLDOWN_MS,
    ).toISOString();

    // Source-word quota is informational here (AI doesn't add source words)
    const sourceWords = await sumOrgSourceWords(auth.orgId);

    return NextResponse.json({
      ok: true,
      translated: saved,
      skipped: batch.length - saved,
      remainingDirty: Math.max(0, jobs.length - batch.length),
      cooldownMs: AI_TRANSLATE_COOLDOWN_MS,
      cooldownUntil,
      sourceWords,
      maxSourceWords: plan.maxSourceWords,
    });
  } catch (e) {
    console.error('[ai/translate]', e);
    const msg = e instanceof Error ? e.message : 'AI translate failed';
    // Surface gateway/config errors clearly (not opaque 500 body-less)
    const status = /not configured/i.test(msg)
      ? 503
      : /cooldown/i.test(msg)
        ? 429
        : /Gateway error|Invalid input|401|403/i.test(msg)
          ? 502
          : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
