/**
 * Google Cloud Translation API v2 (P2-06).
 *
 * The API key is sent as the `X-Goog-Api-Key` header, never as a query
 * parameter, so it cannot land in a URL log. v2 has no glossary resource:
 * required and preferred terms that occur in the source are protected with
 * tokens and restored afterwards. Errors never include the API key.
 */
import { findTermRanges } from '@/lib/editor-v2/glossary';
import type { GlossaryTerm } from '../types';
import type { TranslateRequest, TranslateResult, TranslationProvider } from '../provider';
import { isTransientError, redactSecrets } from '../provider';
import { getMtProviderKey } from '../mt-keys';
import { MtHttpError, networkError } from './mt-http';

export const GOOGLE_PROVIDER_ID = 'google' as const;
const ENDPOINT = 'https://translation.googleapis.com/language/translate/v2';
const MAX_TEXTS = 50;
const MAX_CHARS = 100_000;

export function toGoogleLang(code: string): string {
  const parts = code.trim().replace(/_/g, '-').split('-').filter(Boolean);
  if (!parts.length) return 'en';
  return parts
    .map((part, index) => {
      if (index === 0) return part.toLowerCase();
      if (part.length === 2) return part.toUpperCase();
      if (part.length === 4) return part[0].toUpperCase() + part.slice(1).toLowerCase();
      return part;
    })
    .join('-');
}

/** Decode the entities Google returns even for `format: text`. Ampersand last. */
export function decodeGoogleText(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

type Slot = { token: string; target: string };

/**
 * Replace glossary source terms with `{lxgN}` tokens. Longer matches win.
 * Forbidden terms are not replaced (they are rejected after translation).
 */
export function protectGlossary(
  text: string,
  terms: GlossaryTerm[],
): { text: string; slots: Slot[] } {
  const applicable = terms.filter(
    (term) => term.kind !== 'forbidden' && !!term.targetTerm?.trim() && !!term.sourceTerm.trim(),
  );
  const ranges = findTermRanges(
    text,
    applicable.map((term) => ({
      id: term.id,
      sourceTerm: term.sourceTerm,
      targetTerm: term.targetTerm ?? null,
      kind: term.kind,
      caseSensitive: term.caseSensitive === true,
      languageCode: term.languageCode ?? null,
    })),
  );
  if (!ranges.length) return { text, slots: [] };
  const slots: Slot[] = [];
  let out = '';
  let at = 0;
  for (const range of ranges) {
    const target = range.term.targetTerm?.trim();
    if (!target) continue;
    let token = `{lxg${slots.length}}`;
    while (text.includes(token) || out.includes(token))
      token = `{lxg${slots.length}x${token.length}}`;
    slots.push({ token, target });
    out += text.slice(at, range.from) + token;
    at = range.to;
  }
  out += text.slice(at);
  return { text: out, slots };
}

export function restoreGlossary(text: string, slots: Slot[]): string {
  let out = text;
  for (const slot of slots) out = out.split(slot.token).join(slot.target);
  return out;
}

type FetchImpl = typeof fetch;

function chunkIndexed<T extends { text: string }>(items: T[]): T[][] {
  const chunks: T[][] = [];
  let cur: T[] = [];
  let chars = 0;
  for (const item of items) {
    const overflow =
      cur.length > 0 && (cur.length >= MAX_TEXTS || chars + item.text.length > MAX_CHARS);
    if (overflow) {
      chunks.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(item);
    chars += item.text.length;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

async function googleCall(
  apiKey: string,
  body: unknown,
  fetchImpl: FetchImpl,
): Promise<{ data?: { translations?: { translatedText?: unknown }[] } }> {
  let res: Response;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
      },
      body: JSON.stringify(body),
    });
  } catch (cause) {
    throw networkError('google', cause);
  }
  const raw = await res.text();
  if (!res.ok) {
    let detail = 'google_http';
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: unknown } };
      if (typeof parsed.error?.message === 'string' && parsed.error.message.trim()) {
        detail = redactSecrets(parsed.error.message, [apiKey]);
      }
    } catch {
      /* ignore a non-JSON error body */
    }
    throw new MtHttpError(detail, res.status);
  }
  try {
    return JSON.parse(raw) as { data?: { translations?: { translatedText?: unknown }[] } };
  } catch {
    throw new MtHttpError('google_bad_response', res.status);
  }
}

export async function googleTranslate(
  req: TranslateRequest,
  apiKey: string,
  fetchImpl: FetchImpl = fetch,
): Promise<TranslateResult> {
  if (!req.items.length) {
    return { provider: GOOGLE_PROVIDER_ID, model: 'google-translate-v2', items: [], usage: {} };
  }
  const prepared = req.items.map((item, index) => {
    const protectedText = protectGlossary(item.source, req.glossaryTerms || []);
    return { index, text: protectedText.text, slots: protectedText.slots, id: item.id };
  });
  const translated = new Map<number, string>();
  for (const chunk of chunkIndexed(prepared)) {
    const payload = await googleCall(
      apiKey,
      {
        q: chunk.map((item) => item.text),
        source: toGoogleLang(req.sourceLang),
        target: toGoogleLang(req.targetLang),
        format: 'text',
      },
      fetchImpl,
    );
    const rows = payload.data?.translations;
    if (!Array.isArray(rows) || rows.length !== chunk.length) {
      throw new MtHttpError('google_bad_response', 502);
    }
    chunk.forEach((item, i) => {
      const raw = rows[i]?.translatedText;
      if (typeof raw !== 'string') throw new MtHttpError('google_bad_response', 502);
      translated.set(item.index, decodeGoogleText(restoreGlossary(raw, item.slots)));
    });
  }
  const items = prepared
    .map((item) => {
      const text = translated.get(item.index);
      if (!text) return null;
      return { id: item.id, text, confidence: 'medium' as const };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  return { provider: GOOGLE_PROVIDER_ID, model: 'google-translate-v2', items, usage: {} };
}

export const GoogleProvider: TranslationProvider = {
  id: GOOGLE_PROVIDER_ID,
  async translate(req) {
    const apiKey = await getMtProviderKey('google');
    if (!apiKey) throw new MtHttpError('google_not_configured', 400);
    return googleTranslate(req, apiKey);
  },
  isTransientError,
};
