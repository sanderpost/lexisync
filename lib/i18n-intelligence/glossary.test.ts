import { describe, it, expect } from 'vitest';
import { filterGlossaryForLang, glossaryToPromptBlock, assertGlossaryCompliance } from './glossary';
import type { GlossaryTerm } from './types';

const sample: GlossaryTerm[] = [
  {
    id: '1',
    sourceTerm: 'LexiSync',
    targetTerm: 'LexiSync',
    kind: 'required',
    caseSensitive: true,
  },
  {
    id: '2',
    sourceTerm: 'sign in',
    targetTerm: 'aanmelden',
    kind: 'preferred',
    caseSensitive: false,
  },
  { id: '3', sourceTerm: 'foo', targetTerm: 'bar', kind: 'required', languageCode: 'nl' },
  { id: '4', sourceTerm: 'nope', targetTerm: null, kind: 'forbidden', caseSensitive: false },
  { id: '5', sourceTerm: 'SKIP', targetTerm: 'X', kind: 'required', enabled: false },
];

describe('filterGlossaryForLang', () => {
  it('returns terms matching the lang + lang-agnostic terms', () => {
    const out = filterGlossaryForLang(sample, 'nl');
    const ids = out.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['1', '2', '3', '4']));
    expect(ids).not.toContain('5'); // disabled
  });

  it('drops lang-specific terms when target lang differs', () => {
    const out = filterGlossaryForLang(sample, 'de');
    const ids = out.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['1', '2', '4']));
    expect(ids).not.toContain('3');
  });

  it('returns empty for empty input', () => {
    expect(filterGlossaryForLang([], 'nl')).toEqual([]);
  });

  it('treats undefined enabled as enabled', () => {
    const t: GlossaryTerm = { id: 'x', sourceTerm: 'a', targetTerm: 'b', kind: 'required' };
    expect(filterGlossaryForLang([t], 'nl')).toEqual([t]);
  });
});

describe('glossaryToPromptBlock', () => {
  it('renders required and preferred with target term, forbidden without', () => {
    const out = glossaryToPromptBlock([
      {
        id: '1',
        sourceTerm: 'LexiSync',
        targetTerm: 'LexiSync',
        kind: 'required',
        caseSensitive: true,
      },
      { id: '2', sourceTerm: 'sign in', targetTerm: 'aanmelden', kind: 'preferred' },
      { id: '3', sourceTerm: 'nope', targetTerm: null, kind: 'forbidden' },
    ]);
    expect(out).toContain('LexiSync → LexiSync (required, case-sensitive)');
    expect(out).toContain('sign in → aanmelden (preferred)');
    expect(out).toContain('nope (forbidden)');
  });

  it('renders required without case-sensitive suffix when caseSensitive is unset', () => {
    const out = glossaryToPromptBlock([
      { id: '1', sourceTerm: 'LexiSync', targetTerm: 'LexiSync', kind: 'required' },
    ]);
    expect(out).toContain('LexiSync → LexiSync (required)');
    expect(out).not.toContain('case-sensitive');
  });

  it('renders required with empty target when targetTerm is null', () => {
    const out = glossaryToPromptBlock([
      { id: '1', sourceTerm: 'LexiSync', targetTerm: null, kind: 'required' },
    ]);
    expect(out).toContain('LexiSync →  (required)');
  });

  it('renders preferred with empty target when targetTerm is null', () => {
    const out = glossaryToPromptBlock([
      { id: '1', sourceTerm: 'foo', targetTerm: null, kind: 'preferred' },
    ]);
    expect(out).toContain('foo →  (preferred)');
  });

  it('renders nothing for empty list', () => {
    expect(glossaryToPromptBlock([])).toBe('');
  });
});

describe('assertGlossaryCompliance (editor semantics)', () => {
  const lexi = (caseSensitive: boolean): GlossaryTerm => ({
    id: '1',
    sourceTerm: 'LexiSync',
    targetTerm: 'LexiSync',
    kind: 'required',
    caseSensitive,
  });
  const cart: GlossaryTerm = {
    id: '2',
    sourceTerm: 'cart',
    targetTerm: 'winkelwagen',
    kind: 'required',
  };

  it('flags forbidden terms found in the target (whole words only)', () => {
    const forbidden: GlossaryTerm = {
      id: '1',
      sourceTerm: 'nope',
      targetTerm: null,
      kind: 'forbidden',
    };
    const out = assertGlossaryCompliance('do not use nope here', [forbidden], 'Do not use it');
    expect(out.ok).toBe(false);
    expect(out.violations).toEqual([{ termId: '1', kind: 'forbidden', term: 'nope' }]);
    expect(assertGlossaryCompliance('nopes', [forbidden], '').ok).toBe(true);
  });

  it('forbidden honours caseSensitive', () => {
    const t: GlossaryTerm = {
      id: '1',
      sourceTerm: 'Checkout',
      targetTerm: null,
      kind: 'forbidden',
      caseSensitive: true,
    };
    expect(assertGlossaryCompliance('naar checkout', [t], '').ok).toBe(true);
    expect(assertGlossaryCompliance('naar Checkout', [t], '').ok).toBe(false);
    const ci = { ...t, caseSensitive: false };
    expect(assertGlossaryCompliance('naar CHECKOUT', [ci], '').ok).toBe(false);
  });

  it('required: the target term must appear when the source term appears', () => {
    const out = assertGlossaryCompliance('Open mandje', [cart], 'Open cart');
    expect(out.violations).toEqual([
      { termId: '2', kind: 'required_missing', term: 'cart', expected: 'winkelwagen' },
    ]);
    expect(assertGlossaryCompliance('Open winkelwagen', [cart], 'Open cart').ok).toBe(true);
  });

  it('required: no requirement when the source does not contain the term', () => {
    expect(assertGlossaryCompliance('hello world', [lexi(true)], 'hello world').ok).toBe(true);
    expect(assertGlossaryCompliance('Open mandje', [cart], 'Open basket').ok).toBe(true);
  });

  it('honours caseSensitive on source and target', () => {
    // Source has the wrong case: the case-sensitive term does not apply.
    expect(assertGlossaryCompliance('welkom', [lexi(true)], 'Welcome to lexisync').ok).toBe(true);
    // Source matches; target has the wrong case.
    expect(
      assertGlossaryCompliance('welkom bij lexisync', [lexi(true)], 'Welcome to LexiSync').ok,
    ).toBe(false);
    expect(
      assertGlossaryCompliance('Welkom bij LexiSync', [lexi(true)], 'Welcome to LexiSync').ok,
    ).toBe(true);
    // Case-insensitive: any casing on both sides.
    expect(assertGlossaryCompliance('LEXISYNC', [lexi(false)], 'lexisync').ok).toBe(true);
    expect(assertGlossaryCompliance('iets anders', [lexi(false)], 'LEXISYNC').ok).toBe(false);
  });

  it('preferred terms and required terms without a target are never violations', () => {
    const terms: GlossaryTerm[] = [
      { id: '3', sourceTerm: 'sign in', targetTerm: 'aanmelden', kind: 'preferred' },
      { id: '4', sourceTerm: 'cart', targetTerm: null, kind: 'required' },
    ];
    expect(assertGlossaryCompliance('inloggen mandje', terms, 'sign in cart').ok).toBe(true);
  });

  it('passes for an empty target', () => {
    expect(assertGlossaryCompliance('', [lexi(false)], 'LexiSync').ok).toBe(true);
    expect(assertGlossaryCompliance('  ', [cart], 'cart').ok).toBe(true);
  });

  it('combines multiple violations', () => {
    const out = assertGlossaryCompliance(
      'nope hello',
      [{ id: '1', sourceTerm: 'nope', targetTerm: null, kind: 'forbidden' }, lexi(false)],
      'Hello LexiSync',
    );
    expect(out.violations.map((v) => v.kind)).toEqual(['forbidden', 'required_missing']);
  });
});
