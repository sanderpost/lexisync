import { describe, it, expect, vi } from 'vitest';
import { cn, slugify, generateApiKey } from './utils';

describe('cn', () => {
  it('merges class names', () => {
    expect(cn('a', 'b')).toContain('a');
    expect(cn('a', 'b')).toContain('b');
  });

  it('handles conditional and tailwind conflicts via twMerge', () => {
    // twMerge keeps the last conflicting utility
    expect(cn('p-2', 'p-4')).toBe('p-4');
    expect(cn('text-red-500', false && 'text-blue-500', 'font-bold')).toContain('font-bold');
  });
});

describe('slugify', () => {
  it('lowercases and hyphenates', () => {
    expect(slugify('Hello World')).toBe('hello-world');
  });

  it('strips non-alphanumerics and trims hyphens', () => {
    expect(slugify('  Foo!!!Bar  ')).toBe('foo-bar');
    expect(slugify('---x---')).toBe('x');
  });

  it('collapses multiple separators', () => {
    expect(slugify('a   b__c')).toBe('a-b-c');
  });

  it('returns empty for empty-ish input', () => {
    expect(slugify('')).toBe('');
    expect(slugify('!!!')).toBe('');
  });
});

describe('generateApiKey', () => {
  it('prefixes sk_ and pub_', () => {
    const sk = generateApiKey('sk');
    const pub = generateApiKey('pub');
    expect(sk.startsWith('sk_')).toBe(true);
    expect(pub.startsWith('pub_')).toBe(true);
    // uuid without dashes = 32 hex chars
    expect(sk.slice(3)).toMatch(/^[0-9a-f]{32}$/);
    expect(pub.slice(4)).toMatch(/^[0-9a-f]{32}$/);
  });

  it('produces unique values', () => {
    const a = generateApiKey('sk');
    const b = generateApiKey('sk');
    expect(a).not.toBe(b);
  });
});
