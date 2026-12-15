import { beforeEach, describe, expect, it, vi } from 'vitest';

const getMtProviderKey = vi.fn(async () => null as string | null);
vi.mock('../mt-keys', () => ({
  getMtProviderKey: () => getMtProviderKey(),
}));

import { isTransientError } from '../provider';
import type { GlossaryTerm } from '../types';
import {
  DEEPL_PROVIDER_ID,
  DeepLProvider,
  deeplBaseUrl,
  deeplGlossaryTsv,
  deeplTranslate,
  toDeeplLang,
} from './deepl';

const KEY = 'deepl-test-key-9f3a';
const FREE = 'deepl-test-key-9f3a:fx';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  getMtProviderKey.mockReset();
  getMtProviderKey.mockResolvedValue(null);
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function term(partial: Partial<GlossaryTerm> = {}): GlossaryTerm {
  return {
    id: 'g1',
    sourceTerm: 'Checkout',
    targetTerm: 'Afrekenen',
    kind: 'required',
    caseSensitive: false,
    languageCode: null,
    ...partial,
  };
}

describe('DeepL language and glossary helpers', () => {
  it('picks the free endpoint only for keys that end in :fx', () => {
    expect(deeplBaseUrl(KEY)).toBe('https://api.deepl.com');
    expect(deeplBaseUrl(FREE)).toBe('https://api-free.deepl.com');
  });

  it('maps source, glossary and target codes', () => {
    expect(toDeeplLang('en', 'source')).toBe('EN');
    expect(toDeeplLang('nl-NL', 'glossary')).toBe('NL');
    expect(toDeeplLang('en', 'target')).toBe('EN-US');
    expect(toDeeplLang('en-gb', 'target')).toBe('EN-GB');
    expect(toDeeplLang('pt', 'target')).toBe('PT-PT');
    expect(toDeeplLang('pt-BR', 'target')).toBe('PT-BR');
    expect(toDeeplLang('zh', 'target')).toBe('ZH-HANS');
    expect(toDeeplLang('zh-Hant', 'target')).toBe('ZH-HANT');
    expect(toDeeplLang('zh-TW', 'target')).toBe('ZH-HANT');
    expect(toDeeplLang('zh', 'source')).toBe('ZH');
    expect(toDeeplLang('de', 'target')).toBe('DE');
    expect(toDeeplLang('  ', 'target')).toBe('EN-US');
  });

  it('builds TSV with required before preferred and skips forbidden and blanks', () => {
    const tsv = deeplGlossaryTsv([
      term({ id: 'p', kind: 'preferred', sourceTerm: 'File', targetTerm: 'Bestand' }),
      term({ id: 'f', kind: 'forbidden', sourceTerm: 'Foo', targetTerm: null }),
      term({ id: 'r', kind: 'required', sourceTerm: 'Checkout', targetTerm: 'Afrekenen' }),
      term({ id: 'dup', kind: 'preferred', sourceTerm: 'checkout', targetTerm: 'Kassa' }),
      term({ id: 'blank', kind: 'required', sourceTerm: '  ', targetTerm: 'X' }),
      term({
        id: 'ws',
        kind: 'required',
        sourceTerm: 'Tab\there',
        targetTerm: 'Tab\tdaar',
      }),
    ]);
    expect(tsv.split('\n')[0]).toBe('Checkout\tAfrekenen');
    expect(tsv).toContain('File\tBestand');
    expect(tsv).toContain('Tab here\tTab daar');
    expect(tsv).not.toContain('Foo');
    expect(tsv).not.toContain('Kassa');
  });
});

describe('deeplTranslate', () => {
  const req = {
    items: [
      { id: 'a', source: 'Click Checkout' },
      { id: 'b', source: 'Hello' },
    ],
    sourceLang: 'en',
    targetLang: 'nl',
    glossaryTerms: [term(), term({ id: 'unused', sourceTerm: 'Zebra', targetTerm: 'Zebra' })],
  };

  it('uploads a glossary, translates, and deletes the glossary', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ glossary_id: 'gl-1' }))
      .mockResolvedValueOnce(
        json({ translations: [{ text: 'Klik op Afrekenen' }, { text: 'Hallo' }] }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const res = await deeplTranslate(req, KEY, fetchMock);
    expect(res).toEqual({
      provider: DEEPL_PROVIDER_ID,
      model: 'deepl',
      items: [
        { id: 'a', text: 'Klik op Afrekenen', confidence: 'medium' },
        { id: 'b', text: 'Hallo', confidence: 'medium' },
      ],
      usage: {},
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [glossaryUrl, glossaryInit] = fetchMock.mock.calls[0];
    expect(glossaryUrl).toBe('https://api.deepl.com/v2/glossaries');
    expect(glossaryInit.headers.Authorization).toBe(`DeepL-Auth-Key ${KEY}`);
    const glossaryBody = JSON.parse(glossaryInit.body);
    expect(glossaryBody).toMatchObject({
      source_lang: 'EN',
      target_lang: 'NL',
      entries_format: 'tsv',
      entries: 'Checkout\tAfrekenen',
    });
    const [translateUrl, translateInit] = fetchMock.mock.calls[1];
    expect(translateUrl).toBe('https://api.deepl.com/v2/translate');
    expect(JSON.parse(translateInit.body)).toMatchObject({
      text: ['Click Checkout', 'Hello'],
      source_lang: 'EN',
      target_lang: 'NL',
      glossary_id: 'gl-1',
    });
    expect(fetchMock.mock.calls[2][0]).toBe('https://api.deepl.com/v2/glossaries/gl-1');
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE');
  });

  it('uses the free host and skips the glossary when no term occurs', async () => {
    fetchMock.mockResolvedValueOnce(json({ translations: [{ text: 'Hallo' }] }));
    const res = await deeplTranslate(
      { items: [{ id: 'a', source: 'Hello' }], sourceLang: 'en', targetLang: 'nl' },
      FREE,
      fetchMock,
    );
    expect(res.items).toEqual([{ id: 'a', text: 'Hallo', confidence: 'medium' }]);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api-free.deepl.com/v2/translate');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).glossary_id).toBeUndefined();
  });

  it('chunks more than 50 texts and still deletes one glossary', async () => {
    const items = Array.from({ length: 51 }, (_, i) => ({ id: `i${i}`, source: `Checkout ${i}` }));
    fetchMock
      .mockResolvedValueOnce(json({ glossary_id: 'gl-2' }))
      .mockResolvedValueOnce(
        json({ translations: items.slice(0, 50).map((item) => ({ text: item.source })) }),
      )
      .mockResolvedValueOnce(json({ translations: [{ text: 'Checkout 50' }] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const res = await deeplTranslate(
      { items, sourceLang: 'en', targetLang: 'de', glossaryTerms: [term()] },
      KEY,
      fetchMock,
    );
    expect(res.items).toHaveLength(51);
    expect(fetchMock.mock.calls[1][0]).toContain('/v2/translate');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).text).toHaveLength(50);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).text).toEqual(['Checkout 50']);
  });

  it('returns nothing for an empty batch without calling the network', async () => {
    const res = await deeplTranslate(
      { items: [], sourceLang: 'en', targetLang: 'nl' },
      KEY,
      fetchMock,
    );
    expect(res.items).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops an empty translation and keeps the others', async () => {
    fetchMock.mockResolvedValueOnce(json({ translations: [{ text: '' }, { text: 'Hallo' }] }));
    const res = await deeplTranslate(
      {
        items: [
          { id: 'a', source: 'Hi' },
          { id: 'b', source: 'Hello' },
        ],
        sourceLang: 'en',
        targetLang: 'nl',
      },
      KEY,
      fetchMock,
    );
    expect(res.items).toEqual([{ id: 'b', text: 'Hallo', confidence: 'medium' }]);
  });

  it('redacts the key from an error body and does not translate after a glossary failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(json({ message: `invalid key ${KEY}` }, 403));
    await expect(deeplTranslate(req, KEY, fetchMock)).rejects.toMatchObject({
      message: 'invalid key [redacted]',
      status: 403,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('deletes the glossary when translate fails, and ignores a delete failure after success', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ glossary_id: 'gl-3' }))
      .mockResolvedValueOnce(json({ message: 'unavailable' }, 503));
    await expect(deeplTranslate(req, KEY, fetchMock)).rejects.toMatchObject({
      status: 503,
      message: 'unavailable',
    });
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE');

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(json({ glossary_id: 'gl-4' }))
      .mockResolvedValueOnce(
        json({ translations: [{ text: 'Klik op Afrekenen' }, { text: 'Hallo' }] }),
      )
      .mockRejectedValueOnce(new Error(`delete blew up ${KEY}`));
    const res = await deeplTranslate(req, KEY, fetchMock);
    expect(res.items).toHaveLength(2);
  });

  it('rejects a glossary response without an id, a bad payload, and a network failure', async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    await expect(deeplTranslate(req, KEY, fetchMock)).rejects.toMatchObject({
      message: 'deepl_glossary',
      status: 502,
    });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(json({ translations: [{ text: 'only one' }] }));
    await expect(
      deeplTranslate(
        {
          items: [
            { id: 'a', source: 'Hi' },
            { id: 'b', source: 'Ho' },
          ],
          sourceLang: 'en',
          targetLang: 'nl',
        },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'deepl_bad_response' });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response('not-json', { status: 200 }));
    await expect(
      deeplTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'deepl_bad_response' });

    fetchMock.mockReset();
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }));
    await expect(
      deeplTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'deepl_dns', status: 400 });

    fetchMock.mockReset();
    fetchMock.mockRejectedValueOnce(new Error('socket hang up'));
    const netErr = await deeplTranslate(
      { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
      KEY,
      fetchMock,
    ).catch((e: unknown) => e);
    expect(netErr).toMatchObject({ message: 'deepl_network', status: 503 });
    expect(isTransientError(netErr)).toBe(true);
    expect(String((netErr as Error).message)).not.toContain(KEY);
  });

  it('uses a non-JSON error status without copying the body', async () => {
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 401 }));
    await expect(
      deeplTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'deepl_http', status: 401 });
  });
});

describe('DeepLProvider', () => {
  it('refuses to call DeepL when no key is stored', async () => {
    await expect(
      DeepLProvider.translate({
        items: [{ id: 'a', source: 'Hi' }],
        sourceLang: 'en',
        targetLang: 'nl',
      }),
    ).rejects.toMatchObject({ message: 'deepl_not_configured', status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('translates with the stored key', async () => {
    getMtProviderKey.mockResolvedValue(KEY);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ translations: [{ text: 'Hallo' }] })),
    );
    try {
      const res = await DeepLProvider.translate({
        items: [{ id: 'a', source: 'Hello' }],
        sourceLang: 'en',
        targetLang: 'nl',
      });
      expect(res.items[0].text).toBe('Hallo');
      expect(res.provider).toBe(DEEPL_PROVIDER_ID);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
