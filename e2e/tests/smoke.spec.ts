import { expect, test } from '@playwright/test';
import { OWNER } from '../fixtures';

async function signIn(page: import('@playwright/test').Page, password: string) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(OWNER.email);
  await page.locator('input[type="password"]').fill(password);
  // Submit with Enter: in Playwright's WebKit on macOS a click on this button is
  // reported as intercepted by <html>; Enter submits the same form.
  await page.locator('input[type="password"]').press('Enter');
}

test('health endpoint reports the database is reachable', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
});

test('login page renders the sign-in form', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

test('seeded owner can sign in', async ({ page }) => {
  expect(OWNER.password, 'SEED_ADMIN_PASSWORD must be set').not.toBe('');
  await signIn(page, OWNER.password);
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  const me = await page.request.get('/api/auth/me');
  expect(me.status()).toBe(200);
  expect(JSON.stringify(await me.json())).toContain(OWNER.email);
});

test('wrong password is rejected', async ({ page }) => {
  await signIn(page, 'definitely-wrong-password');
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  const me = await page.request.get('/api/auth/me');
  expect(JSON.stringify(await me.json())).not.toContain(OWNER.email);
});

test('dashboard redirects anonymous visitors to login', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});
