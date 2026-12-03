import { describe, expect, it } from 'vitest';
import {
  findOccurrences,
  findTermRanges,
  glossaryHits,
  termsForLanguage,
  type EditorGlossaryTerm,
} from './glossary';

const t = (id: string, sourceTerm: string, extra: Partial<EditorGlossaryTerm> = {}) =>
  ({
    id,
    sourceTerm,
    targetTerm: `${sourceTerm}-nl`,
    kind: 'required',
    caseSensitive: false,
    languageCode: null,
    ...extra,
  }) as EditorGlossaryTerm;

describe('glossary matching', () => {
  it('matches on word boundaries and honours caseSensitive', () => {
    expect(findOccurrences('Cart, cart and carts', 'cart', false)).toEqual([0, 6]);
    expect(findOccurrences('Cart, cart and carts', 'Cart', true)).toEqual([0]);
    expect(findOccurrences('Ünïcode café', 'café', false)).toEqual([8]);
    expect(findOccurrences('x', '  ', false)).toEqual([]);
    expect(findOccurrences('a (b) c', '(b)', false)).toEqual([2]);
  });
  it('longer terms win overlaps; hits are unique and ordered', () => {
    const terms = [
      t('1', 'shopping cart'),
      t('2', 'cart'),
      t('3', 'Checkout', { caseSensitive: true }),
    ];
    const r = findTermRanges('Your shopping cart: checkout or cart', terms);
    expect(r.map((x) => [x.from, x.to, x.term.id])).toEqual([
      [5, 18, '1'],
      [32, 36, '2'],
    ]);
    expect(glossaryHits('cart cart shopping cart', terms).map((x) => x.id)).toEqual(['2', '1']);
    expect(glossaryHits('shopping cart', [t('1', 'shopping cart'), t('0', 'shopping')])[0].id).toBe(
      '1',
    );
  });
  it('filters terms per language', () => {
    const terms = [
      t('1', 'a'),
      t('2', 'b', { languageCode: 'nl' }),
      t('3', 'c', { languageCode: 'de' }),
    ];
    expect(termsForLanguage(terms, 'nl').map((x) => x.id)).toEqual(['1', '2']);
  });
});
