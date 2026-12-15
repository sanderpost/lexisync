import { expect, test } from '@playwright/test';
import { randomInt } from 'node:crypto';

/**
 * P1-04 follow-up: the first-admin bootstrap form, on an empty database.
 * Runs in the "bootstrap" project: a second app instance on a migrated database with no
 * users (E2E_EMPTY_DATABASE_URL; see playwright.config.ts and e2e.yml). Chromium only.
 * The scenario runs once per database: it creates the first account.
 */
const ADMIN = {
  name: 'First Admin',
  email: 'first-admin@lexisync.test',
  password: 'e2e-first-admin-pw-0123',
};

test('the bootstrap form creates the platform admin, then closes', async ({ page, request }) => {
  const providers = await request.get('/api/auth/providers');
  expect(((await providers.json()) as { bootstrap?: boolean }).bootstrap).toBe(true);

  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create platform admin');
  await page.locator('input[autocomplete="name"]').fill(ADMIN.name);
  await page.locator('input[type="email"]').fill(ADMIN.email);
  await page.locator('input[type="password"]').fill(ADMIN.password);
  // Enter instead of a click: see smoke.spec.ts (WebKit on macOS).
  await page.locator('input[type="password"]').press('Enter');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));

  // Signed in as the new account, and it is a platform admin (the admin page opens).
  const me = await page.request.get('/api/auth/me');
  expect(me.status()).toBe(200);
  expect(JSON.stringify(await me.json())).toContain(ADMIN.email);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading').first()).toBeVisible();

  // Bootstrap is closed now: a second registration is refused.
  const after = await request.get('/api/auth/providers');
  expect(((await after.json()) as { bootstrap?: boolean }).bootstrap).toBe(false);
  const second = await request.post('/api/auth/local/register', {
    data: { email: 'second-admin@lexisync.test', password: 'another-admin-password' },
    headers: { 'x-forwarded-for': '203.0.113.' + randomInt(1, 251) },
  });
  expect(second.status()).toBe(403);

  // The account can sign in again from a clean session.
  const login = await request.post('/api/auth/local/login', {
    data: { email: ADMIN.email, password: ADMIN.password },
    headers: { 'x-forwarded-for': '203.0.113.' + randomInt(1, 251) },
  });
  expect(login.status()).toBe(200);
});
