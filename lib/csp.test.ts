import { describe, expect, it } from 'vitest';
import { HSTS_VALUE, buildCsp, isHttps, newNonce, originOf } from './csp';

describe('newNonce', () => {
  it('is base64 of 16 bytes and differs per call', () => {
    const a = newNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(newNonce()).not.toBe(a);
  });
});

describe('originOf', () => {
  it('returns the origin of http(s) URLs', () => {
    expect(originOf('https://cdn.example.com/path?x=1')).toBe('https://cdn.example.com');
    expect(originOf('http://localhost:3000/')).toBe('http://localhost:3000');
  });
  it('returns null for empty, invalid and non-http values', () => {
    expect(originOf(undefined)).toBeNull();
    expect(originOf('')).toBeNull();
    expect(originOf('not a url')).toBeNull();
    expect(originOf('javascript:alert(1)')).toBeNull();
  });
});

describe('buildCsp', () => {
  const directives = (csp: string) =>
    Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d]));

  it('enforces a nonce-based script policy without unsafe-inline or unsafe-eval in production', () => {
    const d = directives(buildCsp({ nonce: 'abc' }));
    expect(d['script-src']).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(d['style-src']).toContain("'unsafe-inline'");
    expect(d['frame-ancestors']).toBe("frame-ancestors 'none'");
    expect(d['object-src']).toBe("object-src 'none'");
    expect(d['form-action']).toBe("form-action 'self'");
    expect(d['base-uri']).toBe("base-uri 'self'");
    expect(d['connect-src']).toBe("connect-src 'self'");
  });

  it('names no third-party hosts by default (the AI gateway, OpenAI, S3 and Vercel Blob are server-side)', () => {
    const csp = buildCsp({ nonce: 'abc' });
    expect(csp).not.toMatch(/vercel|openai|amazonaws|azure/);
  });

  it('adds the configured app and CDN origins to connect-src once', () => {
    const d = directives(
      buildCsp({
        nonce: 'n',
        connectOrigins: ['https://cdn.example.com', null, undefined, 'https://cdn.example.com'],
      }),
    );
    expect(d['connect-src']).toBe("connect-src 'self' https://cdn.example.com");
  });

  it('allows eval and a websocket in development only', () => {
    const d = directives(buildCsp({ nonce: 'n', dev: true }));
    expect(d['script-src']).toContain("'unsafe-eval'");
    expect(d['connect-src']).toContain('ws:');
  });
});

describe('isHttps', () => {
  it('uses X-Forwarded-Proto when present (first value)', () => {
    expect(isHttps('https', 'http:')).toBe(true);
    expect(isHttps('https, http', 'http:')).toBe(true);
    expect(isHttps('http', 'https:')).toBe(false);
  });
  it('falls back to the request protocol', () => {
    expect(isHttps(null, 'https:')).toBe(true);
    expect(isHttps(null, 'http:')).toBe(false);
  });
});

describe('HSTS_VALUE', () => {
  it('is a one-year policy', () => {
    expect(HSTS_VALUE).toMatch(/^max-age=31536000/);
  });
});
