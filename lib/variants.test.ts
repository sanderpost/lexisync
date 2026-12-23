import { describe, expect, it } from 'vitest';
import { RESERVED_VARIANT_SLUGS, VariantError, validateVariantSlug } from '@/lib/variants';
import { decodeVariantSlug, variantErrorResponse } from '@/lib/variants-http';

describe('validateVariantSlug', () => {
  it('accepts valid lowercase alphanumeric and hyphenated slugs', () => {
    expect(validateVariantSlug('b2b')).toBe('b2b');
    expect(validateVariantSlug('  acme-nl-2026  ')).toBe('acme-nl-2026');
    expect(validateVariantSlug('a')).toBe('a');
    expect(validateVariantSlug('a' + '0'.repeat(63))).toHaveLength(64);
  });

  it('rejects all reserved slugs (case-insensitive)', () => {
    for (const slug of RESERVED_VARIANT_SLUGS) {
      expect(() => validateVariantSlug(slug)).toThrow(VariantError);
      expect(() => validateVariantSlug(slug.toUpperCase())).toThrow(/reserved/i);
    }
  });

  it('rejects invalid formats, leading hyphens, uppercase, spaces, and >64 chars', () => {
    const invalid: unknown[] = [
      '',
      '   ',
      null,
      undefined,
      123,
      '-leading',
      'Upper',
      'has space',
      'has_underscore',
      'a/b',
      'a.b',
      'a' + 'b'.repeat(64), // 65 chars
    ];
    for (const raw of invalid) {
      expect(() => validateVariantSlug(raw)).toThrow(VariantError);
    }
  });
});

describe('variants-http helpers', () => {
  it('decodes percent-encoded slugs and tolerates malformed sequences', () => {
    expect(decodeVariantSlug('acme-nl')).toBe('acme-nl');
    expect(decodeVariantSlug('acme%2Dnl')).toBe('acme-nl');
    expect(decodeVariantSlug('%E0%A4%A')).toBe('%E0%A4%A');
  });

  it('maps VariantError to JSON response and rethrows unexpected errors', async () => {
    const res = variantErrorResponse(new VariantError('max_hierarchy_depth', 'Too deep', 422));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toMatchObject({ code: 'max_hierarchy_depth', message: 'Too deep' });
    expect(() => variantErrorResponse(new Error('unexpected'))).toThrow('unexpected');
  });
});
