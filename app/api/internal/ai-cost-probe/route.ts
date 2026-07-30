import { NextResponse } from 'next/server';
import {
  AI_MODEL,
  aiTranslateBatch,
  aiTranslateBatchMulti,
  chunkTranslateItems,
  estimateCostCents,
} from '@/lib/ai-translate';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * POST /api/internal/ai-cost-probe
 * Auth: Bearer CRON_SECRET | INTERNAL_JOB_SECRET
 *
 * Empirically measure Vercel AI Gateway token usage / estimated $ for nano batches.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET || process.env.INTERNAL_JOB_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'Internal secret not configured' }, { status: 503 });
  }
  const auth = req.headers.get('authorization') || '';
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    mode?: 'single' | 'multi';
    targetLang?: string;
    targetLangs?: string[];
    items?: { key: string; source: string }[];
    count?: number;
  };

  const count = Math.min(Math.max(body.count ?? 40, 1), 400);
  const items =
    body.items && body.items.length
      ? body.items.slice(0, 400)
      : Array.from({ length: count }, (_, i) => ({
          key: `probe.key_${i}`,
          source:
            i % 5 === 0
              ? `Welcome back, {{name}}. You have {count} open tasks.`
              : i % 3 === 0
                ? `Save changes`
                : `This is sample UI string number ${i} for localization cost probing.`,
        }));

  const chunks = chunkTranslateItems(items);
  const mode = body.mode === 'multi' ? 'multi' : 'single';
  const started = Date.now();

  try {
    if (mode === 'multi') {
      const langs = body.targetLangs?.length ? body.targetLangs : ['nl', 'de', 'fr'];
      let inputTokens = 0;
      let outputTokens = 0;
      let costCents = 0;
      let keysOk = 0;
      for (const chunk of chunks) {
        const res = await aiTranslateBatchMulti({
          items: chunk,
          sourceLang: 'en',
          targetLangs: langs,
        });
        inputTokens += res.usage.inputTokens;
        outputTokens += res.usage.outputTokens;
        costCents += res.usage.costCents;
        keysOk += Object.keys(res.translations).length;
      }
      return NextResponse.json({
        ok: true,
        mode,
        model: AI_MODEL,
        itemCount: items.length,
        chunks: chunks.length,
        targetLangs: langs,
        keysReturned: keysOk,
        usage: { inputTokens, outputTokens, costCents },
        estimatedUsd: costCents / 100,
        ms: Date.now() - started,
        note: 'costCents from token rates; compare with Vercel AI Gateway dashboard.',
      });
    }

    const lang = (body.targetLang || 'nl').toLowerCase();
    let inputTokens = 0;
    let outputTokens = 0;
    let costCents = 0;
    let keysOk = 0;
    for (const chunk of chunks) {
      const res = await aiTranslateBatch({
        items: chunk,
        sourceLang: 'en',
        targetLang: lang,
      });
      inputTokens += res.usage.inputTokens;
      outputTokens += res.usage.outputTokens;
      costCents += res.usage.costCents;
      keysOk += Object.keys(res.translations).length;
    }
    return NextResponse.json({
      ok: true,
      mode,
      model: AI_MODEL,
      itemCount: items.length,
      chunks: chunks.length,
      targetLang: lang,
      keysReturned: keysOk,
      usage: { inputTokens, outputTokens, costCents },
      estimatedUsd: costCents / 100,
      centsPerKey: items.length ? costCents / items.length : 0,
      ms: Date.now() - started,
      formulaCheck: estimateCostCents(inputTokens, outputTokens),
      note: 'Prefer fewer large JSON calls. Compare with Gateway analytics.',
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e), ms: Date.now() - started },
      { status: 500 },
    );
  }
}
