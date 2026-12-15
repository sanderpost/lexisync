import { expect, test } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { expectNoSeriousViolations } from '../axe';
import {
  discardAxeProjects,
  openBulkBar,
  openGlossaryQuickAdd,
  openPropagateOffer,
  openSaveConflict,
  openScreenshotView,
} from '../dialog-fixtures';

/**
 * Dialogs the earlier editor axe pass left closed (no fixture data, or they need a
 * selection): screenshot view, glossary quick add, propagate offer, save conflict,
 * bulk bar. Each test uses a project it creates and deletes. Fails on any serious
 * or critical violation. Chromium only.
 */
test.describe('editor dialogs not covered by the page axe pass', () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe runs on Chromium only');
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  });

  test.afterEach(async ({ page }) => {
    await discardAxeProjects(page);
  });

  test('screenshot view', async ({ page }) => {
    await openScreenshotView(page);
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('shot-view')).toBeHidden();
  });

  test('glossary quick add', async ({ page }) => {
    await openGlossaryQuickAdd(page);
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('glossary-quick-add')).toBeHidden();
  });

  test('propagate offer', async ({ page }) => {
    await openPropagateOffer(page);
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('propagate-offer')).toBeHidden();
  });

  test('save conflict', async ({ page }) => {
    await openSaveConflict(page);
    await expectNoSeriousViolations(page);
  });

  test('bulk bar', async ({ page }) => {
    await openBulkBar(page);
    await expectNoSeriousViolations(page);
  });
});
