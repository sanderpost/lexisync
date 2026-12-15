import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { projectIdByName } from '../projects';

/**
 * P1-05: automated WCAG 2.x A/AA check (axe-core, including colour contrast) on the
 * dashboard, the editor, the settings pages and the platform admin. Fails on any
 * serious or critical violation. Chromium only: axe results do not depend on the engine.
 */
async function expectNoSeriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const report = bad.map(
    (v) =>
      v.impact +
      ' ' +
      v.id +
      ': ' +
      v.help +
      '\n' +
      v.nodes
        .slice(0, 5)
        .map((n) => '    ' + n.target.join(' ') + ' | ' + (n.any[0]?.message || n.failureSummary))
        .join('\n'),
  );
  expect(report, 'axe violations:\n' + report.join('\n')).toEqual([]);
}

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

  test('editor', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await page.goto('/projects/' + id);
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

  test('account settings', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expectNoSeriousViolations(page);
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
