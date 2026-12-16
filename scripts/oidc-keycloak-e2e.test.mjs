import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createJar, decodeHtml, pageTitle, parseForm, redact } from './oidc-keycloak-e2e.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Keycloak e2e helpers (P2-09)', () => {
  it('parses a login form, keeps cookies, and redacts secrets before printing', () => {
    const html = `
      <html><title>Sign in to lexisync</title>
      <form id="kc-form-login" action="http://idp.example/login?session_code=abc&amp;client_id=lexisync" method="post">
        <input type="hidden" name="credentialId" value="" />
        <input name="username" value="" />
        <input type="password" name="password" />
      </form></html>`;
    const form = parseForm(html, 'http://idp.example/realms/lexisync/protocol/openid-connect/auth');
    expect(form.action).toBe('http://idp.example/login?session_code=abc&client_id=lexisync');
    expect(form.fields.username).toBe('');
    expect(form.fields).toHaveProperty('password');
    expect(pageTitle(html)).toBe('Sign in to lexisync');
    expect(parseForm('<html></html>', 'http://idp.example')).toBeNull();

    const jar = createJar();
    jar.absorb({
      getSetCookie: () => ['lexisync_session=sealed; Path=/; HttpOnly; Secure', 'other=1; Path=/'],
    });
    expect(jar.header()).toContain('lexisync_session=sealed');
    expect(redact(`secret=${'client-secret-value'} token`, ['client-secret-value'])).toBe(
      'secret=[redacted] token',
    );
    expect(decodeHtml('&amp;lt;')).toBe('&lt;');
  });

  it('is a new optional workflow and does not rename required jobs', () => {
    const workflow = readFileSync(path.join(root, '.github/workflows/oidc-e2e.yml'), 'utf8');
    expect(workflow).toContain('name: OIDC e2e (Keycloak)');
    expect(workflow).toContain('quay.io/keycloak/keycloak:');
    expect(workflow).toContain('scripts/oidc-keycloak-e2e.mjs');
    const ci = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    const e2e = readFileSync(path.join(root, '.github/workflows/e2e.yml'), 'utf8');
    expect(ci).not.toContain('oidc-keycloak');
    expect(e2e).not.toContain('OIDC e2e (Keycloak)');
    expect(e2e).toContain('E2E (Playwright, Chromium + WebKit)');
  });
});
