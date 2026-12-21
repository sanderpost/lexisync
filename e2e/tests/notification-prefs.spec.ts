import { expect, test } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';

/**
 * P2-07: notification preferences. A change in Settings > Notifications is saved and survives a
 * reload. The seeded owner is restored afterwards.
 */
test.describe('notification preferences', () => {
  test.beforeEach(() => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
  });

  test('a switched-off channel stays off after a reload', async ({ page }) => {
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    await page.goto('/settings?section=notifications');
    const box = page.getByTestId('pref-job_done-email');
    await expect(box).toBeVisible();
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(page.getByTestId('notification-prefs-feedback')).not.toHaveText('');
    await page.reload();
    await expect(page.getByTestId('pref-job_done-email')).not.toBeChecked();
    await expect(page.getByTestId('pref-job_done-in_app')).toBeChecked();
    // restore
    await page.getByTestId('pref-job_done-email').check();
    await expect(page.getByTestId('notification-prefs-feedback')).not.toHaveText('');
    await page.reload();
    await expect(page.getByTestId('pref-job_done-email')).toBeChecked();
  });
});
