import { expect, test } from '../test';

/**
 * P1-08: security headers on the app host. The e2e server sits behind an https proxy that sets
 * X-Forwarded-Proto, so HSTS applies. (CSP violations in the browser are checked for every
 * test by the cspGuard fixture in ../test.ts.)
 */
test.describe('security headers (P1-08)', () => {
  test('pages: enforcing CSP with a nonce that the page scripts carry', async ({ request }) => {
    const res = await request.get('/login');
    const h = res.headers();
    expect(h['content-security-policy-report-only']).toBeUndefined();
    const csp = h['content-security-policy'];
    expect(csp, 'Content-Security-Policy').toBeTruthy();
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce, 'nonce in script-src').toBeTruthy();
    const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src')) || '';
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/vercel|openai|amazonaws/);

    // Inline scripts in the HTML carry the same nonce.
    const html = await res.text();
    const tags = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
    expect(tags.length).toBeGreaterThan(0);
    const inline = tags.filter((t) => !/\bsrc=/i.test(t));
    expect(inline.length).toBeGreaterThan(0);
    for (const tag of inline) expect(tag, 'inline script nonce').toContain('nonce="' + nonce + '"');

    // A new nonce per request.
    const again = await request.get('/login');
    expect(again.headers()['content-security-policy']).not.toBe(csp);
  });

  test('pages: HSTS, nosniff, Referrer-Policy and clickjacking headers', async ({ request }) => {
    const h = (await request.get('/login')).headers();
    expect(h['strict-transport-security']).toMatch(/max-age=31536000/);
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['x-frame-options']).toBe('DENY');
  });

  test('API responses keep nosniff and HSTS and carry no page CSP', async ({ request }) => {
    const h = (await request.get('/api/health')).headers();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['strict-transport-security']).toMatch(/max-age=31536000/);
    expect(h['content-security-policy']).toBeUndefined();
  });
});
