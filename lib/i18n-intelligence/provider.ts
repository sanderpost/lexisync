/**
 * Translation provider abstraction (Phase 3).
 *
 * Pure interface + transient-error heuristic so adapters (ai-gateway, MT, …)
 * can be tested without spinning up Prisma.
 */
import type { ProviderId, Confidence } from './types';

export type TranslateRequestItem = {
  id: string;
  source: string;
  context?: string;
};

export type TranslateRequest = {
  items: TranslateRequestItem[];
  sourceLang: string;
  targetLang: string;
  /** Already-built system-prompt extras (glossary + style block). */
  systemExtras?: string;
  metadata?: Record<string, unknown>;
};

export type TranslateResultItem = {
  id: string;
  text: string;
  confidence: Confidence;
  raw?: unknown;
};

export type TranslateUsage = {
  inputTokens?: number;
  outputTokens?: number;
  costCents?: number;
};

export type TranslateResult = {
  provider: ProviderId;
  model?: string;
  items: TranslateResultItem[];
  usage?: TranslateUsage;
};

export interface TranslationProvider {
  id: ProviderId;
  translate(req: TranslateRequest): Promise<TranslateResult>;
  isTransientError(err: unknown): boolean;
}

/** Default heuristic for retry-or-quarantine decisions across providers. */
export function isTransientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;

  const e = err as {
    status?: number;
    code?: string;
    message?: string;
    name?: string;
  };

  const status = typeof e.status === 'number' ? e.status : undefined;
  if (status === 429 || status === 503) return true;
  if (typeof status === 'number' && status >= 500 && status < 600) return true;

  const code = typeof e.code === 'string' ? e.code : '';
  if (code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ECONNREFUSED') return true;
  if (code === 'ENOTFOUND') return false; // DNS — not retried

  const msg = `${e.message ?? ''} ${e.name ?? ''}`.toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out')) return true;
  if (msg.includes('econnreset') || msg.includes('econnrefused')) return true;

  return false;
}
