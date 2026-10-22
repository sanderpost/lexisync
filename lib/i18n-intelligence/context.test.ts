import { describe, it, expect } from 'vitest';
import { buildTranslateSystemExtras, buildItemContext } from './context';
import type { StyleGuide, GlossaryTerm } from './types';

describe('buildTranslateSystemExtras', () => {
  it('returns empty string when nothing supplied', () => {
    expect(buildTranslateSystemExtras({})).toBe('');
  });

  it('renders style block when provided', () => {
    const style: StyleGuide = {
      tone: 'playful',
      formality: 'tu',
      capitalization: 'sentence',
      uiRules: ['No exclamation marks'],
      customNotes: 'Short lines.',
    };
    const out = buildTranslateSystemExtras({ styleGuide: style });
    expect(out).toContain('Tone: playful');
    expect(out).toContain('Formality: tu');
    expect(out).toContain('No exclamation marks');
  });

  it('renders glossary block when provided', () => {
    const glossary: GlossaryTerm[] = [
      { id: '1', sourceTerm: 'LexiSync', targetTerm: 'LexiSync', kind: 'required' },
    ];
    const out = buildTranslateSystemExtras({ glossaryTerms: glossary });
    expect(out).toContain('Glossary');
    expect(out).toContain('LexiSync');
  });

  it('combines style and glossary with separator', () => {
    const out = buildTranslateSystemExtras({
      styleGuide: {
        tone: 'playful',
        formality: 'tu',
        capitalization: 'sentence',
        uiRules: [],
        customNotes: '',
      },
      glossaryTerms: [
        { id: '1', sourceTerm: 'LexiSync', targetTerm: 'LexiSync', kind: 'required' },
      ],
    });
    expect(out).toContain('Tone: playful');
    expect(out).toContain('Glossary');
  });

  // A style guide whose every field equals the built-in DEFAULTS renders an
  // empty block. It must not contribute an empty section — that would inject
  // a stray blank line into the gateway system prompt.
  it('drops a style guide that renders to an empty block', () => {
    const defaults: StyleGuide = {
      tone: '',
      formality: '',
      capitalization: '',
      uiRules: [],
      customNotes: '   ',
    };
    expect(buildTranslateSystemExtras({ styleGuide: defaults })).toBe('');
  });

  // A glossary block is only skipped when the term list is empty; a populated
  // list always renders at least the "Glossary:" header.
  it('drops an empty glossary term list without losing the style block', () => {
    const style: StyleGuide = {
      tone: 'playful',
      formality: 'tu',
      capitalization: 'sentence',
      uiRules: [],
      customNotes: '',
    };
    const out = buildTranslateSystemExtras({ styleGuide: style, glossaryTerms: [] });
    expect(out).toContain('Tone: playful');
    expect(out).not.toContain('Glossary');
  });
});

describe('buildItemContext', () => {
  it('always includes identifier', () => {
    expect(buildItemContext({ identifier: 'auth.signIn' })).toContain('auth.signIn');
  });

  it('includes namespace when supplied', () => {
    expect(buildItemContext({ identifier: 'signIn', namespace: 'auth' })).toContain(
      'namespace: auth',
    );
  });

  it('renders neighbors as before/after context', () => {
    const out = buildItemContext({
      identifier: 'middle',
      namespace: 'common',
      neighbors: { before: 'before-text', after: 'after-text' },
    });
    expect(out).toContain('before-text');
    expect(out).toContain('after-text');
  });

  it('returns minimal context when nothing provided', () => {
    const out = buildItemContext({ identifier: 'k' });
    expect(out).toContain('key: k');
    expect(out).not.toContain('namespace');
  });
});
