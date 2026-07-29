/**
 * AI Gateway provider adapter (Phase 3).
 *
 * Wraps the existing `lib/ai-translate.ts` `aiTranslateBatch` so the legacy
 * `/api/ai/translate` route keeps working unchanged. The route still imports
 * `aiTranslateBatch` / `hashSource` from `@/lib/ai-translate`; this adapter
 * adds the TranslationProvider interface on top of that.
 *
 * No `response_format` is sent — Vercel AI Gateway rejects it for several
 * models with 400 (param: response_format).
 */
import { AI_MODEL, aiTranslateBatch, hashSource } from '@/lib/ai-translate';
import type {
  TranslateRequest,
  TranslateResult,
  TranslationProvider,
} from '../provider';
import { isTransientError } from '../provider';

export const AI_GATEWAY_PROVIDER_ID = 'ai-gateway' as const;

export const AiGatewayProvider: TranslationProvider = {
  id: AI_GATEWAY_PROVIDER_ID,

  async translate(req: TranslateRequest): Promise<TranslateResult> {
    if (!req.items.length) {
      return { provider: this.id, model: AI_MODEL, items: [] };
    }

    const map = await aiTranslateBatch({
      items: req.items.map((it) => ({ key: it.id, source: it.source })),
      sourceLang: req.sourceLang,
      targetLang: req.targetLang,
      productContext: req.systemExtras || undefined,
    });

    const items = req.items
      .map((it) => {
        const text = map[it.id];
        if (typeof text !== 'string' || !text.length) return null;
        return {
          id: it.id,
          text,
          // Provider returns no native confidence — default to 'low' via classifier.
          confidence: 'low' as const,
          raw: undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      provider: this.id,
      model: AI_MODEL,
      items,
    };
  },

  isTransientError,
};

export { hashSource };