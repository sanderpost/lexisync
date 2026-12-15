import { describe, expect, it, vi } from 'vitest';
import type { TranslateResult } from './provider';
import { translateWithProviderOrder, type MtOrderItem } from './mt-order';

const items: MtOrderItem[] = [
  { id: 'a', source: 'Hello {{name}}' },
  { id: 'b', source: 'Click Checkout' },
];

function result(provider: string, rows: { id: string; text: string }[]): TranslateResult {
  return {
    provider,
    model: provider,
    items: rows.map((row) => ({ ...row, confidence: 'medium' as const })),
  };
}

describe('translateWithProviderOrder', () => {
  it('keeps a valid DeepL result and asks Google only for the broken one', async () => {
    const translate = vi.fn(async (providerId: string, batch: MtOrderItem[]) => {
      if (providerId === 'deepl') {
        return result('deepl', [
          { id: 'a', text: 'Hallo' },
          { id: 'b', text: 'Klik op Afrekenen' },
        ]);
      }
      return result(
        'google',
        batch.map((item) => ({ id: item.id, text: `G ${item.source}` })),
      );
    });
    const out = await translateWithProviderOrder({
      order: ['deepl', 'google'],
      items,
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [
        {
          id: 'g',
          sourceTerm: 'Checkout',
          targetTerm: 'Afrekenen',
          kind: 'required',
          caseSensitive: false,
        },
      ],
      translate,
      isTransient: () => false,
    });
    expect(out.accepted).toEqual([
      {
        id: 'b',
        text: 'Klik op Afrekenen',
        providerId: 'deepl',
        model: 'deepl',
        confidence: 'medium',
      },
      {
        id: 'a',
        text: 'G Hello {{name}}',
        providerId: 'google',
        model: 'google',
        confidence: 'medium',
      },
    ]);
    expect(out.rejected).toEqual([]);
    expect(out.retry).toBeNull();
    expect(out.calls).toBe(2);
    expect(translate.mock.calls[1][1].map((item: MtOrderItem) => item.id)).toEqual(['a']);
    expect(JSON.stringify(out)).not.toContain('secret');
  });

  it('does not accept a glossary violation or a missing ICU other', async () => {
    const translate = vi.fn(async () =>
      result('deepl', [
        { id: 'a', text: 'Hallo {{name}}' },
        { id: 'b', text: 'Klik hier' },
      ]),
    );
    const out = await translateWithProviderOrder({
      order: ['deepl'],
      items,
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [
        {
          id: 'g',
          sourceTerm: 'Checkout',
          targetTerm: 'Afrekenen',
          kind: 'required',
        },
      ],
      translate,
      isTransient: () => true,
    });
    expect(out.accepted.map((row) => row.id)).toEqual(['a']);
    expect(out.rejected).toEqual([{ id: 'b', reason: 'glossary' }]);
    expect(out.retry).toBeNull();
  });

  it('skips a provider with no key and uses the next one', async () => {
    const translate = vi.fn(async (providerId: string) => {
      if (providerId === 'deepl') throw new Error('deepl_not_configured');
      return result('google', [{ id: 'a', text: 'Hallo {{name}}' }]);
    });
    const out = await translateWithProviderOrder({
      order: ['deepl', 'google'],
      items: [items[0]],
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [],
      translate,
      isTransient: () => true,
    });
    expect(out.accepted.map((row) => row.providerId)).toEqual(['google']);
    expect(out.rejected).toEqual([]);
    expect(out.retry).toBeNull();
    expect(out.calls).toBe(1);
  });

  it('retries when every configured provider throws a transient error', async () => {
    const secret = 'super-secret-key-zzzz';
    const translate = vi.fn(async () => {
      throw Object.assign(new Error(`DeepL-Auth-Key ${secret} failed`), { status: 503 });
    });
    const out = await translateWithProviderOrder({
      order: ['deepl'],
      items: [items[0]],
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [],
      translate,
      isTransient: () => true,
    });
    expect(out.accepted).toEqual([]);
    expect(out.rejected[0].reason).toBe('DeepL-Auth-Key [redacted] failed');
    expect(out.rejected[0].reason).not.toContain(secret);
    expect(out.retry).toEqual({ message: 'DeepL-Auth-Key [redacted] failed' });
    expect(out.calls).toBe(0);
  });

  it('does not retry a permanent provider error or an empty result', async () => {
    const translate = vi.fn(async (providerId: string) => {
      if (providerId === 'deepl') throw new Error('deepl_http');
      return result('google', []);
    });
    const out = await translateWithProviderOrder({
      order: ['deepl', 'google'],
      items: [items[0]],
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [],
      translate,
      isTransient: () => false,
    });
    expect(out.accepted).toEqual([]);
    expect(out.rejected).toEqual([{ id: 'a', reason: 'provider_returned_no_result' }]);
    expect(out.retry).toBeNull();
  });

  it('quarantines a missing ICU plural without saving it', async () => {
    const translate = vi.fn(async () =>
      result('ai-gateway', [{ id: 'c', text: '{count, plural, one {# item}}' }]),
    );
    const out = await translateWithProviderOrder({
      order: ['ai-gateway'],
      items: [{ id: 'c', source: '{count, plural, one {# item} other {# items}}' }],
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [],
      translate,
      isTransient: () => false,
    });
    expect(out.accepted).toEqual([]);
    expect(out.rejected).toEqual([{ id: 'c', reason: 'missing_plural_form' }]);
  });
});

describe('inflection-only glossary mismatch', () => {
  const term = {
    id: 'g',
    sourceTerm: 'Checkout',
    targetTerm: 'Afrekenen',
    kind: 'required' as const,
    caseSensitive: true,
  };
  const one: MtOrderItem[] = [{ id: 'b', source: 'Click Checkout' }];

  it('accepts the first provider result with a flag and does not call the next provider', async () => {
    const translate = vi.fn(async (providerId: string) =>
      result(providerId, [{ id: 'b', text: 'Klik op Afrekening' }]),
    );
    const out = await translateWithProviderOrder({
      order: ['deepl', 'google'],
      items: one,
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [term],
      translate,
      isTransient: () => false,
    });
    expect(translate).toHaveBeenCalledTimes(1);
    expect(out.rejected).toEqual([]);
    expect(out.accepted).toHaveLength(1);
    expect(out.accepted[0]).toMatchObject({
      id: 'b',
      text: 'Klik op Afrekening',
      providerId: 'deepl',
    });
    expect(out.accepted[0].glossaryInflection).toEqual([
      { termId: 'g', term: 'Checkout', expected: 'Afrekenen', found: 'Afrekening' },
    ]);
  });

  it('gives an exact match no flag', async () => {
    const translate = vi.fn(async () => result('deepl', [{ id: 'b', text: 'Klik op Afrekenen' }]));
    const out = await translateWithProviderOrder({
      order: ['deepl'],
      items: one,
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [term],
      translate,
      isTransient: () => false,
    });
    expect(out.accepted[0]).not.toHaveProperty('glossaryInflection');
  });

  it('still falls through when the term is missing, not just inflected', async () => {
    const translate = vi.fn(async (providerId: string) =>
      result(providerId, [
        { id: 'b', text: providerId === 'deepl' ? 'Klik op de kassa' : 'Klik op Afrekenen' },
      ]),
    );
    const out = await translateWithProviderOrder({
      order: ['deepl', 'google'],
      items: one,
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [term],
      translate,
      isTransient: () => false,
    });
    expect(translate).toHaveBeenCalledTimes(2);
    expect(out.accepted[0]).toMatchObject({ providerId: 'google', text: 'Klik op Afrekenen' });
    expect(out.accepted[0]).not.toHaveProperty('glossaryInflection');
  });

  it('keeps a placeholder failure a hard failure even when the term is inflected', async () => {
    const translate = vi.fn(async (providerId: string) =>
      result(providerId, [{ id: 'b', text: 'Hallo Afrekening' }]),
    );
    const out = await translateWithProviderOrder({
      order: ['deepl', 'google'],
      items: [{ id: 'b', source: 'Hello {{name}}, Checkout' }],
      sourceLang: 'en',
      targetLang: 'nl',
      glossaryTerms: [term],
      translate,
      isTransient: () => false,
    });
    expect(translate).toHaveBeenCalledTimes(2);
    expect(out.accepted).toEqual([]);
    expect(out.rejected).toEqual([{ id: 'b', reason: 'placeholder_mismatch' }]);
  });
});
