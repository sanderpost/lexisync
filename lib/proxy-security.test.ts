import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '../proxy';

const req = (url: string, headers: Record<string, string> = {}) =>
  new NextRequest(url, { headers });

describe('proxy security headers (P1-08)', () => {
  it('enforces a nonce CSP on pages and passes the nonce to the render', () => {
    const res = proxy(req('https://app.example.com/login'));
    const csp = res.headers.get('content-security-policy')!;
    const nonce = /'nonce-([^']+)'/.exec(csp)![1];
    expect(res.headers.get('content-security-policy-report-only')).toBeNull();
    expect(res.headers.get('x-middleware-request-x-nonce')).toBe(nonce);
    expect(res.headers.get('x-middleware-request-content-security-policy')).toBe(csp);
  });

  it('uses a new nonce for every request', () => {
    const a = proxy(req('https://app.example.com/'));
    const b = proxy(req('https://app.example.com/'));
    expect(a.headers.get('content-security-policy')).not.toBe(
      b.headers.get('content-security-policy'),
    );
  });

  it('sets HSTS over https (also behind a proxy) and not over plain http', () => {
    expect(proxy(req('https://app.example.com/')).headers.get('strict-transport-security')).toMatch(
      /max-age=31536000/,
    );
    const behind = proxy(req('http://app.example.com/', { 'x-forwarded-proto': 'https' }));
    expect(behind.headers.get('strict-transport-security')).toMatch(/max-age=31536000/);
    expect(
      proxy(req('http://app.example.com/')).headers.get('strict-transport-security'),
    ).toBeNull();
  });

  it('leaves API responses without a CSP (they are not documents) but keeps HSTS', () => {
    const res = proxy(req('https://app.example.com/api/health'));
    expect(res.headers.get('content-security-policy')).toBeNull();
    expect(res.headers.get('strict-transport-security')).not.toBeNull();
  });

  it('does not touch the CDN host', () => {
    const res = proxy(req('https://cdn.lexisync.app/', { host: 'cdn.lexisync.app' }));
    expect(res.headers.get('content-security-policy')).toBeNull();
  });
});
