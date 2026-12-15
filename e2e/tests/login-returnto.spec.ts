import { randomInt } from 'node:crypto';
import { expect, test, type Page } from '../test';
import { OWNER } from '../fixtures';

/**
 * Login returnTo is not an open redirect: only same-origin relative paths are followed; anything
 * else (protocol-relative, backslash, absolute URL, javascript:) lands on the dashboard. Unit
 * coverage: lib/safe-return-to.test.ts. Runs in CI only.
 */
const HOSTILE = [
  '//evil.example',
  '/\\evil.example',
  '/\t/evil.example',
  'https://evil.example/phish',
  'javascript:alert(1)',
];

async function loginWith(page: Page, returnTo: string) {
  const ip = '192.0.' + randomInt(256) + '.' + randomInt(1, 251);
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': ip });
  await page.goto('/login?returnTo=' + encodeURIComponent(returnTo));
  await page.locator('input[type="email"]').fill(OWNER.email);
  await page.locator('input[type="password"]').fill(OWNER.password);
  await page.locator('input[type="password"]').press('Enter');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
}

test.describe('login returnTo (open redirect)', () => {
  test.beforeEach(() => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
  });

  test('a same-origin path is followed after login', async ({ page, baseURL }) => {
    await loginWith(page, '/settings');
    expect(new URL(page.url()).origin).toBe(new URL(baseURL!).origin);
    expect(new URL(page.url()).pathname).toBe('/settings');
  });

  for (const bad of HOSTILE) {
    test('does not leave the site for ' + JSON.stringify(bad), async ({ page, baseURL }) => {
      await loginWith(page, bad);
      const url = new URL(page.url());
      expect(url.origin).toBe(new URL(baseURL!).origin);
      expect(url.hostname).not.toContain('evil');
      expect(url.pathname).not.toBe('/phish');
    });
  }
});
