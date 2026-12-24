import { randomBytes } from 'node:crypto';
import { expect, test } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { expectNoSeriousViolations } from '../axe';

/**
 * Organization API keys (settings). An owner lists keys, creates one (secret shown once),
 * rotates it and revokes it. Keys with no creator show a rotate hint. Chromium and WebKit;
 * axe runs on Chromium. CSP violations fail the test via e2e/test.ts.
 */
test.describe('organization API keys', () => {
  test.beforeEach(() => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
  });

  test('create, show once, rotate and revoke; keys without a creator say to rotate', async ({
    page,
    browserName,
  }, testInfo) => {
    const name = 'e2e-' + testInfo.project.name + '-' + randomBytes(3).toString('hex');
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    await page.goto('/settings');
    await page.getByTestId('org-api-keys-link').click();
    await expect(page).toHaveURL(/\/settings\?section=api-keys$/);
    await expect(page.getByTestId('settings-content')).toHaveAttribute('data-section', 'api-keys');
    await expect(page.getByTestId('org-api-keys')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const legacy = page.getByTestId('legacy-key-secret');
    await expect(legacy).toBeVisible();
    await expect(legacy.getByTestId('rotate-recommended')).toBeVisible();
    await expect(legacy.getByTestId('rotate-recommended')).toContainText(
      'Rotating it is recommended',
    );
    if (browserName === 'chromium') await expectNoSeriousViolations(page);

    await page.getByTestId('create-key-button').click();
    await expect(page.getByTestId('create-key-dialog')).toBeVisible();
    if (browserName === 'chromium') await expectNoSeriousViolations(page);
    await page.getByTestId('key-name').fill(name);
    await page.getByTestId('create-key-submit').click();

    const secretBox = page.getByTestId('api-key-secret');
    await expect(secretBox).toBeVisible();
    const secret = await secretBox.inputValue();
    expect(secret).toMatch(/^sk_[0-9a-f]{32}$/);
    if (browserName === 'chromium') await expectNoSeriousViolations(page);
    await page.getByTestId('secret-done').click();
    await expect(secretBox).toHaveCount(0);

    const row = page.getByTestId('api-key-row').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Read');
    await expect(row.getByTestId('api-key-creator')).toContainText(OWNER.email);
    await expect(row.getByTestId('rotate-recommended')).toHaveCount(0);
    await expect(row.getByTestId('revoked-badge')).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId('api-key-secret')).toHaveCount(0);
    await expect(page.getByTestId('api-key-row').filter({ hasText: name })).toBeVisible();
    await expect(page.getByText(secret)).toHaveCount(0);

    await page
      .getByTestId('api-key-row')
      .filter({ hasText: name })
      .getByTestId('rotate-key')
      .click();
    await expect(page.getByTestId('confirm-key-dialog')).toBeVisible();
    if (browserName === 'chromium') await expectNoSeriousViolations(page);
    await page.getByTestId('rotate-confirm').click();
    const rotated = await page.getByTestId('api-key-secret').inputValue();
    expect(rotated).toMatch(/^sk_[0-9a-f]{32}$/);
    expect(rotated).not.toBe(secret);
    await page.getByTestId('secret-done').click();

    const named = page.getByTestId('api-key-row').filter({ hasText: name });
    await expect(named).toHaveCount(2);
    await expect(named.getByTestId('revoked-badge')).toHaveCount(1);

    const active = named.filter({ hasNot: page.getByTestId('revoked-badge') });
    await active.getByTestId('revoke-key').click();
    await expect(page.getByTestId('revoke-confirm')).toBeVisible();
    if (browserName === 'chromium') await expectNoSeriousViolations(page);
    await page.getByTestId('revoke-confirm').click();
    await expect(
      page.getByTestId('api-key-row').filter({ hasText: name }).getByTestId('revoked-badge'),
    ).toHaveCount(2);
    await expect(page.getByText(rotated)).toHaveCount(0);
  });
});
