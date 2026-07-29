import { describe, it, expect } from 'vitest';
import {
  DEFAULT_STYLE_GUIDE,
  parseStyleGuide,
  styleGuideToPromptBlock,
  styleGuideHash,
} from './style';

describe('DEFAULT_STYLE_GUIDE', () => {
  it('is sensible and has no UI rules', () => {
    expect(DEFAULT_STYLE_GUIDE.tone).toBeDefined();
    expect(DEFAULT_STYLE_GUIDE.formality).toBeDefined();
    expect(DEFAULT_STYLE_GUIDE.capitalization).toBeDefined();
    expect(DEFAULT_STYLE_GUIDE.uiRules).toEqual([]);
    expect(DEFAULT_STYLE_GUIDE.customNotes).toBe('');
  });
});

describe('parseStyleGuide', () => {
  it('returns defaults for null/non-object', () => {
    expect(parseStyleGuide(null)).toEqual(DEFAULT_STYLE_GUIDE);
    expect(parseStyleGuide('x')).toEqual(DEFAULT_STYLE_GUIDE);
    expect(parseStyleGuide(undefined)).toEqual(DEFAULT_STYLE_GUIDE);
  });

  it('merges custom values over defaults', () => {
    const g = parseStyleGuide({ tone: 'playful', formality: 'tu', customNotes: 'Use em-dashes.' });
    expect(g.tone).toBe('playful');
    expect(g.formality).toBe('tu');
    expect(g.customNotes).toBe('Use em-dashes.');
    expect(g.capitalization).toBe(DEFAULT_STYLE_GUIDE.capitalization);
  });

  it('keeps defaults when individual fields are wrong type', () => {
    const g = parseStyleGuide({
      tone: 123 as unknown as string,
      uiRules: 'nope' as unknown as string[],
    });
    expect(g.tone).toBe(DEFAULT_STYLE_GUIDE.tone);
    expect(g.uiRules).toEqual([]);
  });
});

describe('styleGuideToPromptBlock', () => {
  it('renders non-default fields', () => {
    const block = styleGuideToPromptBlock(
      parseStyleGuide({ tone: 'playful', formality: 'tu', capitalization: 'title' }),
    );
    expect(block).toContain('Tone: playful');
    expect(block).toContain('Formality: tu');
    expect(block).toContain('Capitalization: title');
  });

  it('omits default-valued fields (defaults collapse out)', () => {
    const block = styleGuideToPromptBlock(parseStyleGuide({}));
    // Defaults should not appear; the block is empty or whitespace.
    expect(block.trim()).toBe('');
  });

  it('renders UI rules and custom notes', () => {
    const block = styleGuideToPromptBlock(
      parseStyleGuide({ uiRules: ['Never use slang'], customNotes: 'Keep short.' }),
    );
    expect(block).toContain('- Never use slang');
    expect(block).toContain('Notes: Keep short.');
  });
});

describe('styleGuideHash', () => {
  it('is stable for same input', () => {
    const a = styleGuideHash(parseStyleGuide({ tone: 'playful' }));
    const b = styleGuideHash(parseStyleGuide({ tone: 'playful' }));
    expect(a).toBe(b);
  });

  it('changes when content changes', () => {
    const a = styleGuideHash(parseStyleGuide({}));
    const b = styleGuideHash(parseStyleGuide({ tone: 'playful' }));
    expect(a).not.toBe(b);
  });

  it('uses canonical key order', () => {
    const a = styleGuideHash(parseStyleGuide({ tone: 'a', formality: 'tu' }));
    const b = styleGuideHash(parseStyleGuide({ formality: 'tu', tone: 'a' }));
    expect(a).toBe(b);
  });
});
