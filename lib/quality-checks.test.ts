import { describe, it, expect } from 'vitest';
import { checkTranslationPair } from './quality-checks';

describe('checkTranslationPair', () => {
  it('flags empty target', () => {
    const f = checkTranslationPair('Hello', '');
    expect(f.some((x) => x.code === 'empty_value')).toBe(true);
  });

  it('flags placeholder mismatch', () => {
    const f = checkTranslationPair('Hi {{name}}', 'Hoi');
    const hit = f.find((x) => x.code === 'placeholder_mismatch');
    expect(hit).toBeTruthy();
    expect(hit!.severity).toBe('error');
  });

  it('accepts matching placeholders', () => {
    const f = checkTranslationPair('Hi {{name}}', 'Hoi {{name}}');
    expect(f.filter((x) => x.code === 'placeholder_mismatch')).toHaveLength(0);
  });

  it('flags unbalanced braces', () => {
    const f = checkTranslationPair('ok', 'broken { still');
    expect(f.some((x) => x.code === 'invalid_message_syntax')).toBe(true);
  });

  it('flags missing ICU other', () => {
    const src = '{count, plural, one {# item} other {# items}}';
    const tgt = '{count, plural, one {# item}}';
    const f = checkTranslationPair(src, tgt);
    expect(f.some((x) => x.code === 'missing_plural_form')).toBe(true);
  });

  it('flags markup mismatch as warning', () => {
    const f = checkTranslationPair('Click <b>here</b>', 'Klik hier');
    const hit = f.find((x) => x.code === 'markup_mismatch');
    expect(hit?.severity).toBe('warning');
  });

  it('source language empty is error', () => {
    const f = checkTranslationPair(null, '', { isSourceLanguage: true });
    expect(f.some((x) => x.code === 'empty_value')).toBe(true);
  });

  it('source language unbalanced braces', () => {
    const f = checkTranslationPair(null, 'oops {', { isSourceLanguage: true });
    expect(f.some((x) => x.code === 'invalid_message_syntax')).toBe(true);
  });

  it('missing plural category warning when other present', () => {
    const src = '{count, plural, one {# item} few {# items} other {# items}}';
    const tgt = '{count, plural, one {# item} other {# items}}';
    const f = checkTranslationPair(src, tgt);
    const hit = f.find((x) => x.code === 'missing_plural_form');
    expect(hit?.severity).toBe('warning');
  });

  it('accepts matching ICU plurals', () => {
    const src = '{count, plural, one {# item} other {# items}}';
    const tgt = '{count, plural, one {# stuk} other {# stuks}}';
    const f = checkTranslationPair(src, tgt);
    expect(f.filter((x) => x.code === 'missing_plural_form')).toHaveLength(0);
  });
});
