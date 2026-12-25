import { expect, test, type Page } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { projectIdByName } from '../projects';
import { expectNoSeriousViolations } from '../axe';

/**
 * P1-01 (automatable part): axe (WCAG 2.x A/AA, incl. colour contrast) on the editor with each
 * right-panel tab open and with each dialog open. The screenreader steps are manual (see
 * docs/editor-v2-release-readiness.md). Chromium only.
 */
test.describe('editor accessibility: right panel tabs and dialogs (axe)', () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe runs on Chromium only');
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    const id = await projectIdByName(page, 'UX Review Demo');
    await page.goto('/projects/' + id + '/translations');
    await expect(page.getByTestId('lang-row').first()).toBeVisible();
  });

  async function selectFirstRow(page: Page) {
    const row = page.getByTestId('lang-row').first();
    await row.focus();
    await expect(row).toBeFocused();
  }

  test('each right-panel tab', async ({ page }) => {
    await selectFirstRow(page);
    if (!(await page.locator('#ev2-tab-context').isVisible())) {
      await page.getByTestId('toggle-panel').click();
    }
    for (const tab of ['context', 'assist', 'history', 'comments']) {
      await page.locator('#ev2-tab-' + tab).click();
      await expect(page.locator('#ev2-tabpanel-' + tab)).toBeVisible();
      await expectNoSeriousViolations(page);
    }
  });

  test('add key dialog', async ({ page }) => {
    await page.getByTestId('editor-add-key').click();
    const dialog = page.getByTestId('add-key-dialog');
    await expect(dialog).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('shortcut help dialog', async ({ page }) => {
    await selectFirstRow(page);
    await page.keyboard.press('?');
    const help = page.getByTestId('shortcut-help');
    await expect(help).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
  });

  test('view settings dialog', async ({ page }) => {
    await page.getByTestId('view-button').click();
    const view = page.getByTestId('view-settings');
    await expect(view).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(view).toBeHidden();
  });
});
