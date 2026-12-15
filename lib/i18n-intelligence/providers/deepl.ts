/**
 * DeepL machine translation (P2-06).
 *
 * Auth header only (`DeepL-Auth-Key`). Free keys (suffix `:fx`) use
 * api-free.deepl.com. When the project glossary has required or preferred
 * terms, they are uploaded as a DeepL glossary for that call and deleted
 * afterwards. Errors never include the API key.
 */
import { findOccurrences } from '@/lib/editor-v2/glossary';
import type { GlossaryTerm } from '../types';
import type { TranslateRequest, TranslateResult, TranslationProvider } from '../provider';
import { isTransientError, redactSecrets } from '../provider';
import { getMtProviderKey } from '../mt-keys';
import { MtHttpError, networkError } from './mt-http';

export const DEEPL_PROVIDER_ID = 'deepl' as const;

const MAX_TEXTS = 50;
const MAX_CHARS = 100_000;

export function deeplBaseUrl(apiKey: string): string {
  return apiKey.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
}

/**
 * DeepL language codes. Source and glossary languages are the base code
 * (`EN`). English, Portuguese and Chinese targets need a variant.
 */
export function toDeeplLang(code: string, role: 'source' | 'target' | 'glossary'): string {
  const parts = code.trim().replace(/_/g, '-').split('-').filter(Boolean);
  const base = (parts[0] || 'en').toUpperCase();
  const region = (parts[1] || '').toUpperCase();
  if (role === 'source' || role === 'glossary') return base === 'ZH' ? 'ZH' : base;
  if (base === 'EN') return region === 'GB' ? 'EN-GB' : 'EN-US';
  if (base === 'PT') return region === 'BR' ? 'PT-BR' : 'PT-PT';
  if (base === 'ZH') {
    if (region === 'HANT' || region === 'TW' || region === 'HK') return 'ZH-HANT';
    return 'ZH-HANS';
  }
  return base;
}

/** TSV entries for a DeepL glossary. Forbidden terms are not entries. */
export function deeplGlossaryTsv(terms: GlossaryTerm[]): string {
  const ranked = [...terms].sort((a, b) => rank(a) - rank(b));
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const term of ranked) {
    if (term.kind === 'forbidden') continue;
    const source = cleanCell(term.sourceTerm);
    const target = cleanCell(term.targetTerm || '');
    if (!source || !target) continue;
    const key = term.caseSensitive ? source : source.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`${source}\t${target}`);
  }
  return lines.join('\n');
}

function rank(term: GlossaryTerm): number {
  return term.kind === 'required' ? 0 : 1;
}

function cleanCell(value: string): string {
  return value.replace(/[\t\r\n]/g, ' ').trim();
}

type FetchImpl = typeof fetch;

async function deeplCall(
  apiKey: string,
  path: string,
  init: { method: string; body?: unknown },
  fetchImpl: FetchImpl,
): Promise<unknown> {
  const url = `${deeplBaseUrl(apiKey)}${path}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: init.method,
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch (cause) {
    throw networkError('deepl', cause);
  }
  const raw = await res.text();
  if (!res.ok) {
    let detail = 'deepl_http';
    try {
      const parsed = JSON.parse(raw) as { message?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        detail = redactSecrets(parsed.message, [apiKey]);
      }
    } catch {
      /* ignore a non-JSON error body */
    }
    throw new MtHttpError(detail, res.status);
  }
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new MtHttpError('deepl_bad_response', res.status);
  }
}

function chunkTexts(texts: string[]): string[][] {
  const chunks: string[][] = [];
  let cur: string[] = [];
  let chars = 0;
  for (const text of texts) {
    const overflow = cur.length > 0 && (cur.length >= MAX_TEXTS || chars + text.length > MAX_CHARS);
    if (overflow) {
      chunks.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(text);
    chars += text.length;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/** Terms that actually occur in at least one source, so the glossary stays relevant. */
function termsInUse(texts: string[], terms: GlossaryTerm[]): GlossaryTerm[] {
  return terms.filter((term) => {
    if (term.kind === 'forbidden' || !term.targetTerm?.trim()) return false;
    return texts.some(
      (text) => findOccurrences(text, term.sourceTerm, term.caseSensitive === true).length > 0,
    );
  });
}

export async function deeplTranslate(
  req: TranslateRequest,
  apiKey: string,
  fetchImpl: FetchImpl = fetch,
): Promise<TranslateResult> {
  if (!req.items.length) {
    return { provider: DEEPL_PROVIDER_ID, model: 'deepl', items: [], usage: {} };
  }
  const sourceLang = toDeeplLang(req.sourceLang, 'source');
  const targetLang = toDeeplLang(req.targetLang, 'target');
  const glossaryLang = toDeeplLang(req.targetLang, 'glossary');
  const texts = req.items.map((item) => item.source);
  const entries = deeplGlossaryTsv(termsInUse(texts, req.glossaryTerms || []));
  let glossaryId: string | undefined;
  try {
    if (entries) {
      const created = (await deeplCall(
        apiKey,
        '/v2/glossaries',
        {
          method: 'POST',
          body: {
            name: `lexisync-${sourceLang}-${glossaryLang}-${Date.now()}`,
            source_lang: sourceLang,
            target_lang: glossaryLang,
            entries,
            entries_format: 'tsv',
          },
        },
        fetchImpl,
      )) as { glossary_id?: unknown };
      if (typeof created?.glossary_id !== 'string' || !created.glossary_id) {
        throw new MtHttpError('deepl_glossary', 502);
      }
      glossaryId = created.glossary_id;
    }
    const translated: string[] = [];
    for (const chunk of chunkTexts(texts)) {
      const body: Record<string, unknown> = {
        text: chunk,
        source_lang: sourceLang,
        target_lang: targetLang,
      };
      if (glossaryId) body.glossary_id = glossaryId;
      const payload = (await deeplCall(
        apiKey,
        '/v2/translate',
        { method: 'POST', body },
        fetchImpl,
      )) as {
        translations?: { text?: unknown }[];
      };
      const rows = payload?.translations;
      if (!Array.isArray(rows) || rows.length !== chunk.length) {
        throw new MtHttpError('deepl_bad_response', 502);
      }
      for (const row of rows) {
        if (typeof row?.text !== 'string') throw new MtHttpError('deepl_bad_response', 502);
        translated.push(row.text);
      }
    }
    const items = req.items
      .map((item, index) => {
        const text = translated[index];
        if (!text) return null;
        return { id: item.id, text, confidence: 'medium' as const };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    return { provider: DEEPL_PROVIDER_ID, model: 'deepl', items, usage: {} };
  } finally {
    if (glossaryId) {
      try {
        await deeplCall(
          apiKey,
          `/v2/glossaries/${encodeURIComponent(glossaryId)}`,
          { method: 'DELETE' },
          fetchImpl,
        );
      } catch {
        /* a leftover glossary must not fail a translation that already succeeded */
      }
    }
  }
}

export const DeepLProvider: TranslationProvider = {
  id: DEEPL_PROVIDER_ID,
  async translate(req) {
    const apiKey = await getMtProviderKey('deepl');
    if (!apiKey) throw new MtHttpError('deepl_not_configured', 400);
    return deeplTranslate(req, apiKey);
  },
  isTransientError,
};
