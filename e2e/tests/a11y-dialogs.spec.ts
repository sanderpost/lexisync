import { expect, test } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { projectIdByName } from '../projects';
import { expectNoSeriousViolations } from '../axe';
import {
  openBulkBar,
  openEditor,
  openGlossaryQuickAdd,
  openPropagateOffer,
  openSaveConflict,
  openScreenshotView,
} from '../dialog-fixtures';

/**
 * Dialogs the earlier editor axe pass left closed (no fixture data, or they need a
 * selection): screenshot view, glossary quick add, propagate offer, save conflict,
 * bulk bar. Fails on any serious or critical violation. Chromium only.
 */
test.describe('editor dialogs not covered by the page axe pass', () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe runs on Chromium only');
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  });

  test('screenshot view', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await openEditor(page, id);
    await openScreenshotView(page, id);
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('shot-view')).toBeHidden();
  });

  test('glossary quick add', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await openEditor(page, id);
    await openGlossaryQuickAdd(page);
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('glossary-quick-add')).toBeHidden();
  });

  test('propagate offer', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await openPropagateOffer(page, id);
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('propagate-offer')).toBeHidden();
  });

  test('save conflict', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await openEditor(page, id);
    await openSaveConflict(page);
    await expectNoSeriousViolations(page);
  });

  test('bulk bar', async ({ page }) => {
    const id = await projectIdByName(page, 'UX Review Demo');
    await openEditor(page, id);
    await openBulkBar(page);
    await expectNoSeriousViolations(page);
  });
});
