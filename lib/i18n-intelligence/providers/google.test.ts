import { beforeEach, describe, expect, it, vi } from 'vitest';

const getMtProviderKey = vi.fn(async () => null as string | null);
vi.mock('../mt-keys', () => ({
  getMtProviderKey: () => getMtProviderKey(),
}));

import { isTransientError } from '../provider';
import type { GlossaryTerm } from '../types';
import {
  GOOGLE_PROVIDER_ID,
  GoogleProvider,
  decodeGoogleText,
  googleTranslate,
  protectGlossary,
  restoreGlossary,
  toGoogleLang,
} from './google';

const KEY = 'google-test-key-9f3a';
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

describe('Google helpers', () => {
  it('normalises BCP-47 codes and falls back when empty', () => {
    expect(toGoogleLang('nl')).toBe('nl');
    expect(toGoogleLang('ZH_hant')).toBe('zh-Hant');
    expect(toGoogleLang('en_us')).toBe('en-US');
    expect(toGoogleLang('  ')).toBe('en');
    expect(toGoogleLang('zh-Hans-CN')).toBe('zh-Hans-CN');
  });

  it('decodes the entities Google inserts', () => {
    expect(decodeGoogleText('A &amp; B &lt; C &gt; &#39;x&#39; &quot;y&quot; &#65; &#x42;')).toBe(
      'A & B < C > \'x\' "y" A B',
    );
  });

  it('protects glossary terms that occur and restores them', () => {
    const protectedText = protectGlossary('Click Checkout now', [
      term(),
      term({ id: 'f', kind: 'forbidden', sourceTerm: 'now', targetTerm: 'nu' }),
      term({ id: 'z', sourceTerm: 'Zebra', targetTerm: 'Zebra' }),
    ]);
    expect(protectedText.text).toBe('Click {lxg0} now');
    expect(protectedText.slots).toEqual([{ token: '{lxg0}', target: 'Afrekenen' }]);
    expect(restoreGlossary('Klik op {lxg0} nu', protectedText.slots)).toBe('Klik op Afrekenen nu');
    expect(protectGlossary('Hello', [term()]).slots).toEqual([]);
  });

  it('picks a token that is not already in the source', () => {
    const protectedText = protectGlossary('Keep {lxg0} and Checkout', [term()]);
    expect(protectedText.text).not.toContain('Checkout');
    expect(protectedText.slots[0].token).not.toBe('{lxg0}');
    expect(protectedText.text).toContain(protectedText.slots[0].token);
  });
});

describe('googleTranslate', () => {
  it('sends the key as a header, not in the URL, and restores glossary tokens', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ data: { translations: [{ translatedText: 'Klik op {lxg0} &#39;nu&#39;' }] } }),
    );
    const res = await googleTranslate(
      {
        items: [{ id: 'a', source: 'Click Checkout now' }],
        sourceLang: 'en',
        targetLang: 'nl',
        glossaryTerms: [term()],
      },
      KEY,
      fetchMock,
    );
    expect(res).toEqual({
      provider: GOOGLE_PROVIDER_ID,
      model: 'google-translate-v2',
      items: [{ id: 'a', text: "Klik op Afrekenen 'nu'", confidence: 'medium' }],
      usage: {},
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://translation.googleapis.com/language/translate/v2');
    expect(url).not.toContain(KEY);
    expect(init.headers['X-Goog-Api-Key']).toBe(KEY);
    expect(JSON.parse(init.body)).toEqual({
      q: ['Click {lxg0} now'],
      source: 'en',
      target: 'nl',
      format: 'text',
    });
    expect(JSON.stringify({ url, body: init.body })).not.toContain(KEY);
  });

  it('chunks 51 texts', async () => {
    const items = Array.from({ length: 51 }, (_, i) => ({ id: `i${i}`, source: `Hello ${i}` }));
    fetchMock
      .mockResolvedValueOnce(
        json({
          data: {
            translations: items.slice(0, 50).map((item) => ({ translatedText: item.source })),
          },
        }),
      )
      .mockResolvedValueOnce(json({ data: { translations: [{ translatedText: 'Hello 50' }] } }));
    const res = await googleTranslate(
      { items, sourceLang: 'en', targetLang: 'de' },
      KEY,
      fetchMock,
    );
    expect(res.items).toHaveLength(51);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).q).toHaveLength(50);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).q).toEqual(['Hello 50']);
  });

  it('returns nothing for an empty batch', async () => {
    const res = await googleTranslate(
      { items: [], sourceLang: 'en', targetLang: 'nl' },
      KEY,
      fetchMock,
    );
    expect(res.items).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('redacts the key from an error and never logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(json({ error: { message: `bad ${KEY}` } }, 403));
    await expect(
      googleTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'bad [redacted]', status: 403 });
    expect(log).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    log.mockRestore();
    info.mockRestore();
  });

  it('reports bad payloads, non-JSON errors, DNS and other network failures', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { translations: [] } }));
    await expect(
      googleTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'google_bad_response', status: 502 });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(json({ data: { translations: [{ translatedText: 1 }] } }));
    await expect(
      googleTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'google_bad_response' });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response('not-json', { status: 200 }));
    await expect(
      googleTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'google_bad_response' });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 401 }));
    await expect(
      googleTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'google_http', status: 401 });

    fetchMock.mockReset();
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('dns'), { code: 'ENOTFOUND' }));
    await expect(
      googleTranslate(
        { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
        KEY,
        fetchMock,
      ),
    ).rejects.toMatchObject({ message: 'google_dns', status: 400 });

    fetchMock.mockReset();
    const cause = { cause: { code: 'ECONNRESET' } };
    fetchMock.mockRejectedValueOnce(cause);
    const err = await googleTranslate(
      { items: [{ id: 'a', source: 'Hi' }], sourceLang: 'en', targetLang: 'nl' },
      KEY,
      fetchMock,
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ message: 'google_network', status: 503 });
    expect(isTransientError(err)).toBe(true);
    expect(String((err as Error).message)).not.toContain(KEY);
  });
});

describe('GoogleProvider', () => {
  it('refuses to call Google when no key is stored', async () => {
    await expect(
      GoogleProvider.translate({
        items: [{ id: 'a', source: 'Hi' }],
        sourceLang: 'en',
        targetLang: 'nl',
      }),
    ).rejects.toMatchObject({ message: 'google_not_configured', status: 400 });
  });

  it('translates with the stored key', async () => {
    getMtProviderKey.mockResolvedValue(KEY);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ data: { translations: [{ translatedText: 'Hallo' }] } })),
    );
    try {
      const res = await GoogleProvider.translate({
        items: [{ id: 'a', source: 'Hello' }],
        sourceLang: 'en',
        targetLang: 'nl',
      });
      expect(res.items[0].text).toBe('Hallo');
      expect(res.provider).toBe(GOOGLE_PROVIDER_ID);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
