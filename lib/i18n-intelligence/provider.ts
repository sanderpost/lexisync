/**
 * Translation provider abstraction (Phase 3).
 *
 * Pure interface + transient-error heuristic so adapters (OpenAI-compatible, MT, …)
 * can be tested without spinning up Prisma.
 */
import { checkTranslationPair } from '@/lib/quality-checks';
import { classifyGlossaryCompliance, type GlossaryInflection } from './glossary';
import type { ProviderId, Confidence, GlossaryTerm } from './types';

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
  /**
   * Project glossary for this target language. Prompt providers already see
   * it inside `systemExtras`. DeepL turns required and preferred terms into
   * a DeepL glossary. Google protects those terms so the engine keeps them.
   */
  glossaryTerms?: GlossaryTerm[];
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

/** Why a machine-translation result must not be saved. Null when it may be saved. */
export type MtRejectReason =
  'empty' | 'placeholder_mismatch' | 'invalid_message_syntax' | 'missing_plural_form' | 'glossary';

const BLOCKING_CODES = [
  'placeholder_mismatch',
  'invalid_message_syntax',
  'missing_plural_form',
] as const;

/**
 * Placeholders and ICU (unbalanced message syntax, missing plural `other`)
 * are errors. Glossary required/forbidden violations are errors too.
 * Warnings (markup, a missing non-`other` plural category, whitespace) do
 * not block a save.
 */
export function machineTranslationRejectReason(
  source: string,
  text: string,
  terms: GlossaryTerm[] = [],
): MtRejectReason | null {
  const check = checkMachineTranslation(source, text, terms);
  if (check.reason) return check.reason;
  return check.glossaryInflection.length ? 'glossary' : null;
}

/**
 * Same checks as machineTranslationRejectReason, except for one case: when
 * the only glossary problem is a required term that appears in an inflected
 * form (see classifyGlossaryCompliance), the text is not rejected. The
 * inflections come back so the caller can save it with a "check glossary
 * term" review flag. Placeholder and ICU errors are always a reason.
 */
export function checkMachineTranslation(
  source: string,
  text: string,
  terms: GlossaryTerm[] = [],
): { reason: MtRejectReason | null; glossaryInflection: GlossaryInflection[] } {
  if (!text.trim()) return { reason: 'empty', glossaryInflection: [] };
  const findings = checkTranslationPair(source, text);
  for (const code of BLOCKING_CODES) {
    if (findings.some((finding) => finding.severity === 'error' && finding.code === code)) {
      return { reason: code, glossaryInflection: [] };
    }
  }
  const verdict = classifyGlossaryCompliance(text, terms, source);
  if (verdict.kind === 'violation') return { reason: 'glossary', glossaryInflection: [] };
  if (verdict.kind === 'inflection')
    return { reason: null, glossaryInflection: verdict.inflections };
  return { reason: null, glossaryInflection: [] };
}

/**
 * Remove API keys from a string before it is logged, stored, or returned.
 * Short fragments (under 4 characters) are left alone so ordinary words
 * are not eaten. Header and query forms are always stripped.
 */
export function redactSecrets(
  message: string,
  secrets: Array<string | null | undefined> = [],
): string {
  let out = message;
  for (const secret of secrets) {
    if (!secret || secret.length < 4) continue;
    out = out.split(secret).join('[redacted]');
  }
  return out
    .replace(/DeepL-Auth-Key\s+\S+/gi, 'DeepL-Auth-Key [redacted]')
    .replace(/X-Goog-Api-Key:\s*\S+/gi, 'X-Goog-Api-Key: [redacted]')
    .replace(/([?&]key=)[^&\s'"]+/gi, '$1[redacted]');
}
