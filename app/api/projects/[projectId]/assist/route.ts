export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { getAiSettings } from '@/lib/ai-settings';
import { tmSuggestions } from '@/lib/assist-tm';
import { numberSuggestions, tmScore, wordDiff, type Suggestion } from '@/lib/editor-v2/assist';
import { glossaryHits, termsForLanguage } from '@/lib/editor-v2/glossary';

/**
 * GET /api/projects/:projectId/assist?keyId&lng — Editor v2 Assist (ED-9):
 * numbered suggestions for one key × language: TM exact (100), normalized
 * (99), fuzzy (pg_trgm score) and glossary hits for terms in the source.
 */
export async function GET(req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId);
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const params = new URL(req.url).searchParams;
  const keyId = params.get('keyId') || '';
  const lng = params.get('lng')?.trim() || '';
  if (!keyId || !lng) {
    return NextResponse.json({ error: 'keyId and lng required' }, { status: 400 });
  }
  const started = Date.now();
  try {
    const project = await prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { referenceLng: true },
    });
    const ref = project.referenceLng || 'en';
    const key = await prisma.key.findFirst({
      where: { id: keyId, namespace: { projectId } },
      select: {
        id: true,
        translations: { where: { languageCode: ref }, select: { value: true } },
      },
    });
    if (!key) return NextResponse.json({ error: 'Key not found' }, { status: 404 });
    const source = key.translations[0]?.value ?? '';

    const list: Omit<Suggestion, 'n'>[] = [];
    let fuzzyAvailable = true;
    if (source.trim() && lng !== ref) {
      const tm = await tmSuggestions({
        organizationId: auth.organizationId,
        projectId,
        sourceLanguage: ref,
        targetLanguage: lng,
        sourceText: source,
      });
      fuzzyAvailable = tm.fuzzyAvailable;
      for (const h of tm.hits) {
        const score = tmScore(h.match, h.similarity);
        list.push({
          kind: 'tm',
          text: h.targetText,
          score,
          label: `TM ${score}%`,
          matchSource: h.sourceText,
          diff: h.match === 'fuzzy' ? wordDiff(h.sourceText, source) : undefined,
          pick: { kind: 'tm', entryId: h.id, match: h.match, score },
        });
      }
    }

    const terms = await prisma.glossaryTerm.findMany({
      where: { projectId, enabled: true },
      select: {
        id: true,
        sourceTerm: true,
        targetTerm: true,
        kind: true,
        caseSensitive: true,
        languageCode: true,
        notes: true,
      },
    });
    const hits = lng === ref ? [] : glossaryHits(source, termsForLanguage(terms, lng));
    for (const g of hits) {
      if (g.kind === 'forbidden' || !g.targetTerm) continue;
      list.push({
        kind: 'glossary',
        text: g.targetTerm,
        score: 0,
        label: `Glossary: ${g.sourceTerm}`,
        pick: { kind: 'glossary', termId: g.id },
      });
    }

    return NextResponse.json({
      keyId,
      lng,
      source,
      suggestions: numberSuggestions(list),
      glossary: hits,
      fuzzyAvailable,
      // ED-10: the AI action is hidden when the platform toggle is off.
      aiEnabled: lng !== ref && (await getAiSettings()).enabled,
      ms: Date.now() - started,
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
