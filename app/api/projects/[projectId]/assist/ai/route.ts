export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { languageForbidden } from '@/lib/authz';
import { getAiSettings } from '@/lib/ai-settings';
import { aiTranslateSingle } from '@/lib/ai-translate';
import { rateLimit } from '@/lib/rate-limit';
import { buildTranslateSystemExtras } from '@/lib/i18n-intelligence/context';
import { loadGlossary } from '@/lib/i18n-intelligence/jobs';
import { parseAutoTranslateConfig, resolveProviderOrder } from '@/lib/i18n-intelligence/policy';
import { getProvider } from '@/lib/i18n-intelligence/providers/registry';
import { parseStyleGuide } from '@/lib/i18n-intelligence/style';
import {
  aiSuggestion,
  buildSingleKeyPrompt,
  parseSingleTranslation,
} from '@/lib/editor-v2/ai-assist';
import { ASSIST_AI_LIMIT } from '@/lib/editor-v2/limits';

/**
 * POST /api/projects/:projectId/assist/ai {keyId, lng} — Editor v2 (ED-10).
 * One AI suggestion for one key × language using the platform AI settings
 * (BYOK key, model, enabled toggle, max chars per request). Nothing is
 * written: the suggestion is returned for the Assist panel.
 */
export async function POST(req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'translate');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const settings = await getAiSettings();
  if (!settings.enabled) {
    return NextResponse.json({ error: 'ai_disabled_by_platform_admin' }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as { keyId?: unknown; lng?: unknown } | null;
  const keyId = typeof body?.keyId === 'string' ? body.keyId : '';
  const lng = typeof body?.lng === 'string' ? body.lng.trim() : '';
  if (!keyId || !lng) {
    return NextResponse.json({ error: 'keyId and lng required' }, { status: 400 });
  }
  if (!auth.access.can('translate', lng)) return languageForbidden(lng);
  const who = auth.actor.userId || auth.session.email || auth.organizationId;
  if (
    !(await rateLimit({ key: `assist-ai:${who}`, limit: ASSIST_AI_LIMIT, windowMs: 60_000 })).ok
  ) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }
  try {
    const project = await prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { referenceLng: true, autoTranslateConfig: true },
    });
    const ref = project.referenceLng || 'en';
    if (lng === ref) {
      return NextResponse.json({ error: 'lng is the source language' }, { status: 400 });
    }
    const key = await prisma.key.findFirst({
      where: { id: keyId, namespace: { projectId } },
      select: {
        id: true,
        identifier: true,
        description: true,
        maxLength: true,
        namespaceId: true,
        namespace: { select: { name: true } },
        translations: { where: { languageCode: ref }, select: { value: true } },
      },
    });
    if (!key) return NextResponse.json({ error: 'Key not found' }, { status: 404 });
    const source = key.translations[0]?.value ?? '';
    if (!source.trim()) {
      return NextResponse.json({ error: 'empty_source' }, { status: 400 });
    }
    const near = (where: object, dir: 'asc' | 'desc') =>
      prisma.key.findFirst({
        where: { namespaceId: key.namespaceId, ...where },
        orderBy: [{ identifier: dir }],
        select: {
          identifier: true,
          translations: { where: { languageCode: ref }, select: { value: true } },
        },
      });
    const [before, after] = await Promise.all([
      near({ identifier: { lt: key.identifier } }, 'desc'),
      near({ identifier: { gt: key.identifier } }, 'asc'),
    ]);
    const neighbors = [before, after]
      .filter((k): k is NonNullable<typeof k> => !!k && !!k.translations[0]?.value)
      .map((k) => ({ identifier: k.identifier, source: k.translations[0].value }));

    const glossaryTerms = await loadGlossary(projectId, lng);
    const systemExtras = buildTranslateSystemExtras({
      styleGuide: parseStyleGuide(auth.project.styleGuide),
      glossaryTerms,
    });
    const userPrompt = buildSingleKeyPrompt({
      sourceLang: ref,
      targetLang: lng,
      source,
      identifier: key.identifier,
      namespace: key.namespace.name,
      description: key.description,
      maxLength: key.maxLength,
      neighbors,
    });
    if (userPrompt.length + systemExtras.length > settings.charBudgetPerRequest) {
      return NextResponse.json({ error: 'too_long' }, { status: 413 });
    }
    const order = resolveProviderOrder(parseAutoTranslateConfig(project.autoTranslateConfig));
    const suggestions = [];
    for (const providerId of order) {
      try {
        if (providerId === 'ai-gateway') {
          const { content, usage } = await aiTranslateSingle({
            userPrompt,
            systemExtras: systemExtras || undefined,
          });
          const text = parseSingleTranslation(content);
          if (!text) continue;
          suggestions.push(
            aiSuggestion({
              text,
              source,
              model: usage.model,
              provider: 'ai-gateway',
              maxLength: key.maxLength,
            }),
          );
          continue;
        }
        const res = await getProvider(providerId).translate({
          items: [{ id: keyId, source }],
          sourceLang: ref,
          targetLang: lng,
          systemExtras: systemExtras || undefined,
          glossaryTerms,
        });
        const text = res.items[0]?.text;
        if (!text || (providerId !== 'deepl' && providerId !== 'google')) continue;
        suggestions.push(
          aiSuggestion({
            text,
            source,
            model: res.model || providerId,
            provider: providerId,
            maxLength: key.maxLength,
          }),
        );
      } catch {
        // One provider failing still leaves the others. The error is not
        // returned: it can carry a redacted fragment, and Assist shows
        // whatever did succeed.
      }
    }
    if (!suggestions.length) return NextResponse.json({ error: 'ai_failed' }, { status: 502 });
    return NextResponse.json({
      keyId,
      lng,
      suggestion: suggestions[0],
      suggestions,
    });
  } catch {
    return NextResponse.json({ error: 'ai_failed' }, { status: 502 });
  }
}
