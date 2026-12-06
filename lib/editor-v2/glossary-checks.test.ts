import { describe, expect, it } from 'vitest';
import {
  glossaryFindings,
  glossarySegments,
  quickAddTerm,
  termHint,
  type EditorGlossaryTerm,
} from './glossary';
import { findingMessage } from './i18n/format';
import { makeT } from './test/i18n';

const nl = makeT('nl');
const en = makeT('en');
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

describe('ED-13 glossary checks', () => {
  it('required: warns when the source has the term and the target lacks it', () => {
    const terms = [t('1', 'cart', { targetTerm: 'winkelwagen' })];
    expect(glossaryFindings('Open cart', 'Open mandje', terms)).toEqual([
      {
        code: 'glossary_required',
        severity: 'warning',
        params: { source: 'cart', target: 'winkelwagen' },
      },
    ]);
    expect(glossaryFindings('Open cart', 'Open Winkelwagen', terms)).toEqual([]);
    expect(glossaryFindings('Open basket', 'Open mandje', terms)).toEqual([]);
    expect(glossaryFindings(undefined, 'Open mandje', terms)).toEqual([]);
    // Empty values are not checked.
    expect(glossaryFindings('Open cart', '  ', terms)).toEqual([]);
  });

  it('respects the caseSensitive flag for required terms (source and target)', () => {
    const cs = [t('1', 'Cart', { targetTerm: 'Winkelwagen', caseSensitive: true })];
    // Source "cart" does not match case-sensitive "Cart": no requirement.
    expect(glossaryFindings('open cart', 'open mandje', cs)).toEqual([]);
    // Source matches; lower-case "winkelwagen" does not satisfy "Winkelwagen".
    expect(glossaryFindings('Open Cart', 'Open winkelwagen', cs)).toHaveLength(1);
    expect(glossaryFindings('Open Cart', 'Open Winkelwagen', cs)).toEqual([]);
    // Case-insensitive: any casing matches on both sides.
    const ci = [t('1', 'Cart', { targetTerm: 'Winkelwagen' })];
    expect(glossaryFindings('open cart', 'open winkelwagen', ci)).toEqual([]);
    expect(glossaryFindings('open cart', 'open mandje', ci)).toHaveLength(1);
  });

  it('forbidden: warns when the translation uses the term, honouring caseSensitive', () => {
    const f = [t('1', 'Checkout', { kind: 'forbidden', targetTerm: null, caseSensitive: true })];
    expect(glossaryFindings('', 'Naar Checkout', f)).toEqual([
      {
        code: 'glossary_forbidden',
        severity: 'warning',
        params: { source: 'Checkout' },
      },
    ]);
    expect(glossaryFindings('', 'Naar checkout', f)).toEqual([]);
    const ci = [t('1', 'checkout', { kind: 'forbidden', targetTerm: 'afrekenen' })];
    const [alt] = glossaryFindings('', 'Naar CHECKOUT', ci);
    expect(findingMessage(nl, alt)).toBe(
      'Glossary: "checkout" niet gebruiken, gebruik "afrekenen"',
    );
    expect(findingMessage(en, alt)).toBe('Glossary: do not use "checkout", use "afrekenen"');
  });

  it('ignores preferred terms, required without target, and dedupes equal warnings', () => {
    const terms = [
      t('1', 'cart', { kind: 'preferred' }),
      t('2', 'cart', { targetTerm: null }),
      t('3', 'cart', { targetTerm: 'wagen', languageCode: 'nl' }),
      t('4', 'cart', { targetTerm: 'wagen' }),
      t('5', 'bad', { kind: 'forbidden' }),
      t('6', 'bad', { kind: 'forbidden', languageCode: 'nl' }),
    ];
    expect(glossaryFindings('cart', 'bad mandje', terms).map((f) => f.code)).toEqual([
      'glossary_required',
      'glossary_forbidden',
    ]);
  });

  it('splits a source text into plain parts and terms (all entries per term)', () => {
    const terms = [
      t('1', 'cart', { languageCode: 'nl' }),
      t('2', 'Cart', { languageCode: 'de', targetTerm: 'Warenkorb', caseSensitive: true }),
      t('3', 'save'),
    ];
    const segs = glossarySegments('Your cart. Save', terms);
    expect(segs.map((s) => [s.text, s.terms.map((x) => x.id)])).toEqual([
      ['Your ', []],
      ['cart', ['1']],
      ['. ', []],
      ['Save', ['3']],
    ]);
    expect(glossarySegments('Cart', terms).map((s) => s.terms.map((x) => x.id))).toEqual([
      ['1', '2'],
    ]);
    expect(glossarySegments('', terms)).toEqual([{ text: '', terms: [] }]);
    expect(glossarySegments('none', terms)).toEqual([{ text: 'none', terms: [] }]);
  });

  it('describes a term in the UI language', () => {
    expect(termHint(nl, t('1', 'cart', { targetTerm: 'winkelwagen', languageCode: 'nl' }))).toBe(
      'nl: "winkelwagen" (verplicht)',
    );
    expect(termHint(nl, t('1', 'cart', { kind: 'preferred', notes: 'UI' }))).toBe(
      'alle talen: "cart-nl" (voorkeur) (UI)',
    );
    expect(termHint(nl, t('1', 'cart', { kind: 'preferred', targetTerm: null }))).toBe(
      'alle talen: "" (voorkeur)',
    );
    expect(termHint(nl, t('1', 'Checkout', { kind: 'forbidden', targetTerm: null }))).toBe(
      'alle talen: "Checkout" niet gebruiken in de vertaling',
    );
    expect(termHint(nl, t('1', 'Checkout', { kind: 'forbidden', targetTerm: 'Afrekenen' }))).toBe(
      'alle talen: "Checkout" niet gebruiken in de vertaling, gebruik "Afrekenen"',
    );
  });

  it('describes a term in English', () => {
    expect(termHint(en, t('1', 'cart', { targetTerm: 'winkelwagen', languageCode: 'nl' }))).toBe(
      'nl: "winkelwagen" (required)',
    );
    expect(termHint(en, t('1', 'cart', { kind: 'preferred', notes: 'UI' }))).toBe(
      'all languages: "cart-nl" (preferred) (UI)',
    );
    expect(termHint(en, t('1', 'Checkout', { kind: 'forbidden', targetTerm: 'Afrekenen' }))).toBe(
      'all languages: do not use "Checkout" in the translation, use "Afrekenen"',
    );
  });

  it('accepts a single-line selection as a quick-add term', () => {
    expect(quickAddTerm('  cart ')).toBe('cart');
    expect(quickAddTerm('')).toBeNull();
    expect(quickAddTerm(null)).toBeNull();
    expect(quickAddTerm(undefined)).toBeNull();
    expect(quickAddTerm('a\nb')).toBeNull();
    expect(quickAddTerm('x'.repeat(101))).toBeNull();
  });
});
