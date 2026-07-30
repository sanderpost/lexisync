/**
 * AI Gateway provider — large JSON batches + platform token pricing for ledger.
 */
import { AI_MODEL, aiTranslateBatch, chunkTranslateItems, type AiUsage } from '@/lib/ai-translate';
import { getAiPricing } from '@/lib/ai-pricing';
import type { TranslateRequest, TranslateResult, TranslationProvider } from '../provider';
import { isTransientError } from '../provider';

export const AI_GATEWAY_PROVIDER_ID = 'ai-gateway' as const;

function emptyUsage(model = AI_MODEL): AiUsage {
  return { inputTokens: 0, outputTokens: 0, costCents: 0, model };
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

    const pricing = await getAiPricing();
    if (!pricing.enabled) {
      throw new Error('AI translate is disabled by platform admin');
    }

    const chunks = chunkTranslateItems(
      req.items.map((it) => ({ key: it.id, source: it.source })),
      {
        maxKeys: pricing.maxKeysPerRequest,
        charBudget: pricing.charBudgetPerRequest,
      },
    );

    const translations: Record<string, string> = {};
    let usage = emptyUsage(pricing.model);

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
      model: usage.model || pricing.model || AI_MODEL,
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
