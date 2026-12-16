import { describe, it, expect } from 'vitest';
import { normalizeTmSource, hashTmSource, hashTmText } from './tm';

describe('normalizeTmSource', () => {
  it('NFKC-normalises characters', () => {
    // ﬁ (ligature) decomposes to "fi" under NFKC
    expect(normalizeTmSource('ﬁle')).toBe('file');
  });

  it('collapses internal whitespace and trims', () => {
    expect(normalizeTmSource('  hello   world  ')).toBe('hello world');
  });

  it('lower-cases for normalized matching', () => {
    expect(normalizeTmSource('Hello World')).toBe('hello world');
  });

  it('is idempotent', () => {
    const a = normalizeTmSource('  Café  Crème  ');
    const b = normalizeTmSource(a);
    expect(b).toBe(a);
  });
});

describe('hashTmSource', () => {
  it('is deterministic for same input', () => {
    expect(hashTmSource('hello world')).toBe(hashTmSource('hello world'));
  });

  it('produces 32-char hex', () => {
    expect(hashTmSource('x')).toMatch(/^[0-9a-f]{32}$/);
  });

  it('changes when content changes', () => {
    expect(hashTmSource('a')).not.toBe(hashTmSource('b'));
  });

  it('hashes the normalized source, and hashTmText hashes the raw text', () => {
    expect(hashTmSource('Hello')).toBe(hashTmText('hello'));
    expect(hashTmText('Hello')).not.toBe(hashTmSource('Hello'));
  });
});
