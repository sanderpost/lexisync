/**
 * Try machine-translation providers in project order (P2-06).
 *
 * A result that fails the placeholder, ICU or glossary check is not
 * accepted. The next provider is tried for that item. Nothing here writes
 * a translation: the job engine saves only `accepted` rows.
 */
import type { GlossaryTerm } from './types';
import type { TranslateResult } from './provider';
import { machineTranslationRejectReason, redactSecrets } from './provider';

export type MtOrderItem = { id: string; source: string; context?: string };

export type MtAccepted = {
  id: string;
  text: string;
  providerId: string;
  model?: string;
  confidence: 'high' | 'medium' | 'low';
};

export type MtOrderResult = {
  accepted: MtAccepted[];
  rejected: { id: string; reason: string }[];
  /**
   * Set when every configured provider threw and the last error should be
   * retried. A validation failure is not retried: the text was produced
   * and refused.
   */
  retry: { message: string } | null;
  calls: number;
};

const NOT_CONFIGURED = new Set(['deepl_not_configured', 'google_not_configured']);

const VALIDATION = new Set([
  'empty',
  'placeholder_mismatch',
  'invalid_message_syntax',
  'missing_plural_form',
  'glossary',
  'provider_returned_no_result',
]);

function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return redactSecrets(raw);
}

export async function translateWithProviderOrder(opts: {
  order: string[];
  items: MtOrderItem[];
  sourceLang: string;
  targetLang: string;
  systemExtras?: string;
  glossaryTerms: GlossaryTerm[];
  translate: (providerId: string, items: MtOrderItem[]) => Promise<TranslateResult>;
  isTransient: (providerId: string, err: unknown) => boolean;
}): Promise<MtOrderResult> {
  let pending = opts.items;
  const reasons = new Map<string, string>();
  const accepted: MtAccepted[] = [];
  let calls = 0;
  let lastTransient: string | null = null;
  let sawValidation = false;

  for (const providerId of opts.order) {
    if (!pending.length) break;
    let res: TranslateResult;
    try {
      res = await opts.translate(providerId, pending);
    } catch (err) {
      const message = errorMessage(err);
      if (NOT_CONFIGURED.has(message)) {
        // A missing key is not a failure of a provider that already ran.
        for (const item of pending) {
          if (!reasons.has(item.id)) reasons.set(item.id, message);
        }
        continue;
      }
      for (const item of pending) reasons.set(item.id, message);
      lastTransient = opts.isTransient(providerId, err) ? message : null;
      continue;
    }
    calls += 1;
    lastTransient = null;
    const byId = new Map(res.items.map((row) => [row.id, row]));
    const still: MtOrderItem[] = [];
    for (const item of pending) {
      const row = byId.get(item.id);
      if (!row?.text) {
        reasons.set(item.id, 'provider_returned_no_result');
        sawValidation = true;
        still.push(item);
        continue;
      }
      const reason = machineTranslationRejectReason(item.source, row.text, opts.glossaryTerms);
      if (reason) {
        reasons.set(item.id, reason);
        sawValidation = true;
        still.push(item);
        continue;
      }
      accepted.push({
        id: item.id,
        text: row.text,
        providerId: res.provider || providerId,
        model: res.model,
        confidence: row.confidence,
      });
    }
    pending = still;
  }

  const rejected = pending.map((item) => ({
    id: item.id,
    reason: reasons.get(item.id) || 'provider_returned_no_result',
  }));
  const retry =
    !sawValidation &&
    accepted.length === 0 &&
    rejected.length > 0 &&
    rejected.every((row) => !VALIDATION.has(row.reason)) &&
    lastTransient
      ? { message: lastTransient }
      : null;
  return { accepted, rejected, retry, calls };
}
