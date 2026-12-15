import { describe, it, expect } from 'vitest';
import {
  filterGlossaryForLang,
  glossaryToPromptBlock,
  assertGlossaryCompliance,
  classifyGlossaryCompliance,
  findInflectedOccurrence,
  isInflectedForm,
} from './glossary';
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

describe('isInflectedForm', () => {
  it('accepts another case of the same word', () => {
    expect(isInflectedForm('afrekenen', 'Afrekenen')).toBe(true);
    expect(isInflectedForm('AFREKENEN', 'afrekenen')).toBe(true);
  });

  it('accepts plural and declension endings on a long enough term', () => {
    expect(isInflectedForm('gebruikers', 'gebruiker')).toBe(true);
    expect(isInflectedForm('bestanden', 'bestand')).toBe(true);
    expect(isInflectedForm('projecten', 'project')).toBe(true);
    expect(isInflectedForm('Afrekening', 'Afrekenen')).toBe(true);
  });

  it('does not match a short term except in another case', () => {
    expect(isInflectedForm('apps', 'app')).toBe(false);
    expect(isInflectedForm('appel', 'app')).toBe(false);
    expect(isInflectedForm('App', 'app')).toBe(true);
  });

  it('does not match a different word that shares a prefix', () => {
    expect(isInflectedForm('bestelling', 'bestand')).toBe(false);
    expect(isInflectedForm('projectmanagement', 'project')).toBe(false);
  });

  it('does not recognise vowel changes inside the stem', () => {
    expect(isInflectedForm('steden', 'stad')).toBe(false);
  });
});

describe('findInflectedOccurrence', () => {
  it('finds a single inflected word on word boundaries and returns it as written', () => {
    expect(findInflectedOccurrence('Beheer de gebruikers hier', 'gebruiker')).toBe('gebruikers');
    expect(findInflectedOccurrence('Beheer de supergebruikers', 'gebruiker')).toBeNull();
  });

  it('needs every word of a multi-word term, side by side with the same separators', () => {
    expect(
      findInflectedOccurrence('Open de projectinstellingen nu', 'project instellingen'),
    ).toBeNull();
    expect(findInflectedOccurrence('Wijzig Project instellingen nu', 'project instelling')).toBe(
      'Project instellingen',
    );
    expect(findInflectedOccurrence('Project en instellingen', 'project instellingen')).toBeNull();
    expect(findInflectedOccurrence('Gebruikers-accounts', 'gebruiker-account')).toBe(
      'Gebruikers-accounts',
    );
    expect(findInflectedOccurrence('Gebruikers accounts', 'gebruiker-account')).toBeNull();
  });

  it('returns null for an empty term', () => {
    expect(findInflectedOccurrence('tekst', '  ')).toBeNull();
  });
});

describe('classifyGlossaryCompliance', () => {
  const req = (over: Partial<GlossaryTerm> = {}): GlossaryTerm => ({
    id: 'r1',
    sourceTerm: 'Checkout',
    targetTerm: 'Afrekenen',
    kind: 'required',
    caseSensitive: true,
    ...over,
  });

  it('is ok when the exact term is there', () => {
    expect(classifyGlossaryCompliance('Ga naar Afrekenen', [req()], 'Go to Checkout')).toEqual({
      kind: 'ok',
    });
  });

  it('reports inflection when the required term only appears inflected or re-cased', () => {
    const lower = classifyGlossaryCompliance('ga naar afrekenen', [req()], 'Go to Checkout');
    expect(lower).toEqual({
      kind: 'inflection',
      inflections: [{ termId: 'r1', term: 'Checkout', expected: 'Afrekenen', found: 'afrekenen' }],
    });
    const noun = classifyGlossaryCompliance('Bij de Afrekening', [req()], 'At the Checkout');
    expect(noun).toMatchObject({ kind: 'inflection', inflections: [{ found: 'Afrekening' }] });
  });

  it('is a violation when the term is missing altogether', () => {
    const out = classifyGlossaryCompliance('Ga naar de kassa', [req()], 'Go to Checkout');
    expect(out.kind).toBe('violation');
  });

  it('is a violation when a forbidden term is present, even next to an inflection', () => {
    const terms = [req(), { id: 'f1', sourceTerm: 'kassa', kind: 'forbidden' as const }];
    const out = classifyGlossaryCompliance('afrekenen bij de kassa', terms, 'Go to Checkout');
    expect(out.kind).toBe('violation');
  });

  it('is a violation when one of two required terms is really missing', () => {
    const terms = [
      req(),
      { id: 'r2', sourceTerm: 'cart', targetTerm: 'Winkelwagen', kind: 'required' as const },
    ];
    const out = classifyGlossaryCompliance('afrekenen en mandje', terms, 'Checkout the cart');
    expect(out.kind).toBe('violation');
  });
});
