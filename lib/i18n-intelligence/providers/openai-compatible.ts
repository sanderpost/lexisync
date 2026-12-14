/**
 * OpenAI-compatible provider: large JSON batches, chunked by the platform per-request limits.
 */
import { AI_MODEL, aiTranslateBatch, chunkTranslateItems, type AiUsage } from '@/lib/ai-translate';
import { getAiSettings } from '@/lib/ai-settings';
import type { TranslateRequest, TranslateResult, TranslationProvider } from '../provider';
import { isTransientError } from '../provider';

/**
 * Stored provider id. Kept as `ai-gateway` because existing job rows and
 * translation provenance already carry this value.
 */
export const OPENAI_COMPATIBLE_PROVIDER_ID = 'ai-gateway' as const;
/** @deprecated Use OPENAI_COMPATIBLE_PROVIDER_ID. */
export const AI_GATEWAY_PROVIDER_ID = OPENAI_COMPATIBLE_PROVIDER_ID;

function emptyUsage(model = AI_MODEL): AiUsage {
  return { inputTokens: 0, outputTokens: 0, model };
}

function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    model: b.model || a.model,
  };
}

export const OpenAiCompatibleProvider: TranslationProvider = {
  id: OPENAI_COMPATIBLE_PROVIDER_ID,

  async translate(req: TranslateRequest): Promise<TranslateResult> {
    if (!req.items.length) {
      return { provider: this.id, model: AI_MODEL, items: [], usage: {} };
    }

    const settings = await getAiSettings();
    if (!settings.enabled) {
      throw new Error('AI translate is disabled by platform admin');
    }

    const chunks = chunkTranslateItems(
      req.items.map((it) => ({ key: it.id, source: it.source, context: it.context })),
      {
        maxKeys: settings.maxKeysPerRequest,
        charBudget: settings.charBudgetPerRequest,
      },
    );

    const translations: Record<string, string> = {};
    let usage = emptyUsage(settings.model);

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
      model: usage.model || settings.model || AI_MODEL,
      items,
      usage: {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      },
    };
  },

  isTransientError,
};

/** @deprecated Use OpenAiCompatibleProvider. */
export const AiGatewayProvider = OpenAiCompatibleProvider;
