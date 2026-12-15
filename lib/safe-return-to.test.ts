import { describe, expect, it } from 'vitest';
import { DEFAULT_RETURN_TO, safeReturnTo } from './safe-return-to';

describe('safeReturnTo', () => {
  it.each([
    '/dashboard',
    '/projects/abc/settings',
    '/invite?token=abc123',
    '/api/cli/authorize?code_challenge=x&state=y',
    '/a/b?x=1#frag',
    '/',
    '/%2F/evil.com', // encoded slash is not a host separator
  ])('keeps the same-origin path %s', (p) => {
    expect(safeReturnTo(p)).toBe(p);
  });

  it.each([
    '//evil.com',
    '//evil.com/path',
    '///evil.com',
    '/\\evil.com',
    '/\\/evil.com',
    '/a\\b',
    '\\\\evil.com',
    '\\/evil.com',
    'https://evil.com',
    'http://localhost:3000/dashboard',
    'HTTPS://evil.com',
    'javascript:alert(1)',
    'data:text/html,x',
    'mailto:a@b.nl',
    ' //evil.com',
    ' /dashboard',
    '/\t/evil.com',
    '/\n/evil.com',
    '/\r/evil.com',
    '/dash\u0000board',
    '/dash\u007fboard',
    'dashboard',
    'evil.com',
    '',
  ])('rejects %j', (p) => {
    expect(safeReturnTo(p)).toBe(DEFAULT_RETURN_TO);
  });

  it('rejects non-strings and very long values', () => {
    expect(safeReturnTo(undefined)).toBe(DEFAULT_RETURN_TO);
    expect(safeReturnTo(null)).toBe(DEFAULT_RETURN_TO);
    expect(safeReturnTo(['/a'])).toBe(DEFAULT_RETURN_TO);
    expect(safeReturnTo('/' + 'a'.repeat(2100))).toBe(DEFAULT_RETURN_TO);
  });

  it('uses a custom fallback', () => {
    expect(safeReturnTo('//evil.com', '/login')).toBe('/login');
  });
});
