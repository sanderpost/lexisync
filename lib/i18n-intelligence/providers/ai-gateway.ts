/**
 * AI Gateway provider — large JSON batches + real token usage for ledger.
 */
import { AI_MODEL, aiTranslateBatch, chunkTranslateItems, type AiUsage } from '@/lib/ai-translate';
import type { TranslateRequest, TranslateResult, TranslationProvider } from '../provider';
import { isTransientError } from '../provider';

export const AI_GATEWAY_PROVIDER_ID = 'ai-gateway' as const;

function emptyUsage(): AiUsage {
  return { inputTokens: 0, outputTokens: 0, costCents: 0, model: AI_MODEL };
}

function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    costCents: a.costCents + b.costCents,
    model: b.model || a.model,
  };
}

export const AiGatewayProvider: TranslationProvider = {
  id: AI_GATEWAY_PROVIDER_ID,

  async translate(req: TranslateRequest): Promise<TranslateResult> {
    if (!req.items.length) {
      return { provider: this.id, model: AI_MODEL, items: [], usage: {} };
    }

    const chunks = chunkTranslateItems(req.items.map((it) => ({ key: it.id, source: it.source })));

    const translations: Record<string, string> = {};
    let usage = emptyUsage();

    for (const chunk of chunks) {
      const res = await aiTranslateBatch({
        items: chunk,
        sourceLang: req.sourceLang,
        targetLang: req.targetLang,
        productContext: req.systemExtras || undefined,
      });
      Object.assign(translations, res.translations);
      usage = addUsage(usage, res.usage);
    }

    const items = req.items
      .map((it) => {
        const text = translations[it.id];
        if (typeof text !== 'string' || !text.length) return null;
        return { id: it.id, text, confidence: 'medium' as const };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      provider: this.id,
      model: usage.model || AI_MODEL,
      items,
      usage: {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costCents: usage.costCents,
      },
    };
  },

  isTransientError,
};
