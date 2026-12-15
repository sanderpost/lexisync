import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';

/**
 * Sign in through the login form. Enter instead of a click: see smoke.spec.ts (WebKit on macOS).
 *
 * P1-09 limits logins to 10 per 15 minutes per client IP + email. The e2e suite
 * signs in as the seeded owner many times from one machine, so each sign-in
 * presents its own client IP through X-Forwarded-For (as the password-reset
 * scenario does). The limit itself stays in place.
 */
export async function signIn(page: Page, email: string, password: string) {
  const ip = `192.0.${randomBytes(1)[0]}.${1 + (randomBytes(1)[0] % 250)}`;
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': ip });
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('input[type="password"]').press('Enter');
}
