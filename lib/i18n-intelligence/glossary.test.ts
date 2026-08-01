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

describe('assertGlossaryCompliance', () => {
  it('flags forbidden terms found in target', () => {
    const out = assertGlossaryCompliance('do not use nope here', [
      { id: '1', sourceTerm: 'nope', targetTerm: null, kind: 'forbidden' },
    ]);
    expect(out.ok).toBe(false);
    expect(out.violations).toHaveLength(1);
    expect(out.violations[0].kind).toBe('forbidden');
  });

  it('flags missing required target term', () => {
    const out = assertGlossaryCompliance('hello world', [
      {
        id: '1',
        sourceTerm: 'LexiSync',
        targetTerm: 'LexiSync',
        kind: 'required',
        caseSensitive: true,
      },
    ]);
    expect(out.ok).toBe(false);
    expect(out.violations[0].kind).toBe('required_missing');
  });

  it('passes when required target term is present', () => {
    const out = assertGlossaryCompliance('Welcome to LexiSync', [
      {
        id: '1',
        sourceTerm: 'LexiSync',
        targetTerm: 'LexiSync',
        kind: 'required',
        caseSensitive: true,
      },
    ]);
    expect(out.ok).toBe(true);
    expect(out.violations).toEqual([]);
  });

  it('honours caseSensitive', () => {
    const out = assertGlossaryCompliance('welcome to lexisync', [
      {
        id: '1',
        sourceTerm: 'LexiSync',
        targetTerm: 'LexiSync',
        kind: 'required',
        caseSensitive: true,
      },
    ]);
    expect(out.ok).toBe(false); // wrong case
  });

  it('case-insensitive matching when caseSensitive is false', () => {
    const out = assertGlossaryCompliance('LEXISYNC', [
      {
        id: '1',
        sourceTerm: 'lexisync',
        targetTerm: 'LEXISYNC',
        kind: 'required',
        caseSensitive: false,
      },
    ]);
    expect(out.ok).toBe(true);
  });

  it('passes for empty target', () => {
    const out = assertGlossaryCompliance('', [
      { id: '1', sourceTerm: 'LexiSync', targetTerm: 'LexiSync', kind: 'required' },
    ]);
    expect(out.ok).toBe(true);
  });

  it('combines multiple violations', () => {
    const out = assertGlossaryCompliance('nope hello', [
      { id: '1', sourceTerm: 'nope', targetTerm: null, kind: 'forbidden' },
      { id: '2', sourceTerm: 'LexiSync', targetTerm: 'LexiSync', kind: 'required' },
    ]);
    expect(out.violations).toHaveLength(2);
  });
});
