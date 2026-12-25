import { expect, test } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { projectIdByName } from '../projects';
import { expectNoSeriousViolations } from '../axe';

/**
 * P1-05: automated WCAG 2.x A/AA check (axe-core, including colour contrast) on the
 * dashboard, the editor, the settings pages and the platform admin. Fails on any
 * serious or critical violation. Chromium only: axe results do not depend on the engine.
 */
test.describe('accessibility (axe, WCAG A/AA)', () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe runs on Chromium only');
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  });

  test('dashboard', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('main').or(page.locator('main')).first()).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('project overview', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await page.goto('/projects/' + id);
    await expect(page.getByTestId('overview-cdn-hero')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('editor', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await page.goto('/projects/' + id + '/translations');
    await expect(page.getByTestId('language-grid')).toBeVisible();
    await expect(page.getByTestId('lang-row').first()).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('project settings', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await page.goto('/projects/' + id + '/settings');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('two-factor setup shows a QR code (P2-08)', async ({ page }) => {
    // Opens the QR step and checks it under the enforcing axe rules.
    // Retried after a WebKit shard timed out while installing Playwright.
    await page.goto('/settings?section=security');
    await expect(page.getByTestId('totp-start')).toBeVisible();
    await page.getByTestId('totp-start').click();
    await expect(page.getByTestId('totp-qr')).toBeVisible();
    await expect(page.getByTestId('totp-secret')).not.toBeEmpty();
    await expect(page.locator('#totp-code')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('account settings, with the members panel', async ({ page }) => {
    await page.goto('/settings?section=members');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expect(page.getByTestId('member-row').first()).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('notification bell, open (P2-07)', async ({ page }) => {
    await page.goto('/dashboard');
    await page.getByTestId('notification-bell-button').click();
    await expect(page.getByTestId('notification-panel')).toBeVisible();
    await expect(
      page.getByTestId('notification-empty').or(page.getByTestId('notification-list')),
    ).toBeVisible();
    await expectNoSeriousViolations(page);
    const api = await page.request.get('/api/notifications');
    expect(api.status()).toBe(200);
    const body = (await api.json()) as { items: unknown[]; unread: number };
    expect(Array.isArray(body.items)).toBe(true);
    expect(typeof body.unread).toBe('number');
  });

  test('organization API keys', async ({ page }) => {
    await page.goto('/settings/api-keys');
    await expect(page.getByTestId('org-api-keys')).toBeVisible();
    await expect(page.getByTestId('legacy-key-secret')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('members panel with a sent invitation and a pending list (P2-01)', async ({ page }) => {
    await page.goto('/settings?section=members');
    await expect(page.getByTestId('member-row').first()).toBeVisible();
    await page.getByTestId('invite-email').fill('axe-' + Date.now() + '@lexisync.test');
    await page.getByTestId('invite-submit').click();
    await expect(page.getByTestId('invite-result')).toBeVisible();
    await expect(page.getByTestId('pending-list')).toBeVisible();
    await expectNoSeriousViolations(page);
    // Also the removal confirmation on a member row.
    await page.getByTestId('member-remove').first().click();
    await expect(page.getByTestId('member-remove-confirm')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('invite page: wrong account signed in, create-account form, invalid link (P2-01)', async ({
    page,
    browser,
  }) => {
    const res = await page.request.post('/api/org/members/invitations', {
      data: { email: 'axe-page-' + Date.now() + '@lexisync.test', role: 'member' },
    });
    expect(res.status()).toBe(201);
    const { url } = (await res.json()) as { url: string };
    const path = new URL(url).pathname + new URL(url).search;
    // The owner is signed in: the invitation is for someone else.
    await page.goto(path);
    await expect(page.getByTestId('invite-mismatch')).toBeVisible();
    await expectNoSeriousViolations(page);
    // A visitor sees the create-account form.
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
    const guest = await ctx.newPage();
    await guest.goto(path);
    await expect(guest.getByTestId('invite-register')).toBeVisible();
    await expectNoSeriousViolations(guest);
    await guest.goto('/invite?token=not-a-real-token');
    await expect(guest.getByTestId('invite-invalid')).toBeVisible();
    await expectNoSeriousViolations(guest);
    await ctx.close();
  });

  test('platform admin', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expectNoSeriousViolations(page);
  });
});

// The public auth pages (P1-05 follow-up): no sign-in needed.
test.describe('accessibility of the public auth pages (axe, WCAG A/AA)', () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'axe runs on Chromium only');
  });

  test('two-factor challenge (P2-08)', async ({ page }) => {
    // No session yet: the form is what axe checks.
    await page.goto('/login/two-factor');
    await expect(page.getByTestId('totp-challenge')).toBeVisible();
    await expect(page.getByTestId('totp-challenge-code')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('login', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('forgot password', async ({ page }) => {
    await page.goto('/forgot-password');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('reset password', async ({ page }) => {
    // Any token renders the form; it is only checked on submit.
    await page.goto('/reset-password?token=axe-check');
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    await expectNoSeriousViolations(page);
  });
});
