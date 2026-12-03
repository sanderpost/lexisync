import { describe, expect, it } from 'vitest';
import { DESCRIPTION_MAX, hasKeyMetadata, keyMetadataOut, parseKeyMetadata } from './key-metadata';

describe('parseKeyMetadata', () => {
  it('accepts nothing', () => {
    expect(parseKeyMetadata(undefined)).toEqual({ ok: true, value: {} });
    expect(parseKeyMetadata(null)).toEqual({ ok: true, value: {} });
    expect(parseKeyMetadata({})).toEqual({ ok: true, value: {} });
    expect(parseKeyMetadata({ description: undefined })).toEqual({ ok: true, value: {} });
  });

  it('rejects non-objects', () => {
    expect(parseKeyMetadata('x')).toEqual({ ok: false, error: 'metadata must be an object' });
    expect(parseKeyMetadata([])).toMatchObject({ ok: false });
  });

  it('description: trims, clears, rejects > 1000 chars and non-strings', () => {
    expect(parseKeyMetadata({ description: '  Begroeting  ' })).toEqual({
      ok: true,
      value: { description: 'Begroeting' },
    });
    expect(parseKeyMetadata({ description: '   ' })).toEqual({
      ok: true,
      value: { description: null },
    });
    expect(parseKeyMetadata({ description: null })).toEqual({
      ok: true,
      value: { description: null },
    });
    expect(parseKeyMetadata({ description: 'x'.repeat(DESCRIPTION_MAX) }).ok).toBe(true);
    expect(parseKeyMetadata({ description: 'x'.repeat(DESCRIPTION_MAX + 1) })).toEqual({
      ok: false,
      error: 'description must be at most 1000 characters',
    });
    expect(parseKeyMetadata({ description: 5 })).toMatchObject({ ok: false });
  });

  it('maxLength: positive integer, null clears, negative / zero / float rejected', () => {
    expect(parseKeyMetadata({ maxLength: 60 })).toEqual({ ok: true, value: { maxLength: 60 } });
    expect(parseKeyMetadata({ maxLength: null })).toEqual({
      ok: true,
      value: { maxLength: null },
    });
    expect(parseKeyMetadata({ maxLength: -1 })).toMatchObject({ ok: false });
    expect(parseKeyMetadata({ maxLength: 0 })).toMatchObject({ ok: false });
    expect(parseKeyMetadata({ maxLength: 100_001 })).toMatchObject({ ok: false });
    expect(parseKeyMetadata({ maxLength: 1.5 })).toEqual({
      ok: false,
      error: 'maxLength must be an integer',
    });
    expect(parseKeyMetadata({ maxLength: '60' })).toMatchObject({ ok: false });
  });

  it('tags: trims, lower-cases, dedupes; validates', () => {
    expect(parseKeyMetadata({ tags: [' Nav ', 'nav', '', 'home'] })).toEqual({
      ok: true,
      value: { tags: ['nav', 'home'] },
    });
    expect(parseKeyMetadata({ tags: null })).toEqual({ ok: true, value: { tags: [] } });
    expect(parseKeyMetadata({ tags: 'nav' })).toMatchObject({ ok: false });
    expect(parseKeyMetadata({ tags: [1] })).toMatchObject({ ok: false });
    expect(parseKeyMetadata({ tags: ['x'.repeat(41)] })).toMatchObject({ ok: false });
    expect(parseKeyMetadata({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) })).toMatchObject(
      { ok: false, error: 'at most 20 tags' },
    );
  });

  it('hasKeyMetadata / keyMetadataOut', () => {
    expect(hasKeyMetadata({})).toBe(false);
    expect(hasKeyMetadata({ description: null })).toBe(true);
    expect(hasKeyMetadata({ maxLength: 3 })).toBe(true);
    expect(hasKeyMetadata({ tags: [] })).toBe(true);
    expect(keyMetadataOut({})).toEqual({ description: null, maxLength: null, tags: [] });
    expect(keyMetadataOut({ description: 'd', maxLength: 5, tags: ['a'] })).toEqual({
      description: 'd',
      maxLength: 5,
      tags: ['a'],
    });
    expect(keyMetadataOut({ tags: null })).toEqual({
      description: null,
      maxLength: null,
      tags: [],
    });
  });
});
