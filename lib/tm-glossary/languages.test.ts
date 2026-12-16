import { describe, expect, it } from 'vitest';
import { mapLanguageCode } from './languages';

describe('mapLanguageCode', () => {
  const languages = ['en', 'nl', 'en-US'];

  it('keeps the project spelling', () => {
    expect(mapLanguageCode('EN', languages)).toBe('en');
    expect(mapLanguageCode('en_US', languages)).toBe('en-US');
    expect(mapLanguageCode(' nl ', languages)).toBe('nl');
  });

  it('does not collapse a region onto the base language', () => {
    expect(mapLanguageCode('en-GB', languages)).toBeNull();
    expect(mapLanguageCode('fr', languages)).toBeNull();
    expect(mapLanguageCode('*all*', languages)).toBeNull();
    expect(mapLanguageCode('', languages)).toBeNull();
  });
});
