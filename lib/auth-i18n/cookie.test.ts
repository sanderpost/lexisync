import { describe, expect, it } from 'vitest';
import { LANG_COOKIE, storedLangCookie } from './index';

const req = (cookie?: string) =>
  new Request('http://localhost/', { headers: cookie ? { cookie } : {} });

describe('storedLangCookie', () => {
  it('reads the language cookie', () => {
    expect(storedLangCookie(req(`a=1; ${LANG_COOKIE}=nl; b=2`))).toBe('nl');
  });
  it('decodes the value', () => {
    expect(storedLangCookie(req(`${LANG_COOKIE}=n%6C`))).toBe('nl');
  });
  it('returns null without cookie or with a malformed value', () => {
    expect(storedLangCookie(req())).toBeNull();
    expect(storedLangCookie(req('a=1'))).toBeNull();
    expect(storedLangCookie(req(`${LANG_COOKIE}=%E0%A4%A`))).toBeNull();
  });
});
