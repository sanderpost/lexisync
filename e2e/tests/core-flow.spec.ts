import { randomBytes, randomInt } from 'node:crypto';
import { expect, test, type Page } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';

/**
 * P1-04: core flow. First admin (bootstrap) → project → language → add key
 * (Alt+N) → translate → save → publish → the CDN URL returns the new value.
 *
 * The seeded database already has users, so the bootstrap form is no longer
 * available. The first-admin step is checked through the API instead: the
 * instance reports that bootstrap is closed, and registering another first
 * admin is refused.
 */

/** Pick the option whose language code is exactly `code` (not e.g. `nl-BE` for `nl`). */
async function pickLanguage(page: Page, input: ReturnType<Page['getByPlaceholder']>, code: string) {
  const option = page
    .getByTestId('language-option')
    .filter({ has: page.locator('span.font-mono', { hasText: new RegExp(`^${code}$`) }) });
  const dropdown = page.getByTestId('language-dropdown');
  let index = -1;
  await expect(async () => {
    // Type the code with key presses on every try. A fill() that ran before React attached its
    // handlers leaves the DOM value set without the dropdown state (seen on WebKit), and
    // checking the input value would then never retype it.
    await input.focus();
    await input.fill('');
    await input.pressSequentially(code);
    await expect(dropdown).toBeVisible({ timeout: 2_000 });
    await expect(option).toHaveCount(1, { timeout: 2_000 });
    // Keyboard selection: find the exact code (not e.g. nl-BE) in the list that is shown now.
    const codes = await dropdown
      .getByTestId('language-option')
      .locator('span.font-mono')
      .allTextContents();
    index = codes.findIndex((c) => c.trim() === code);
    expect(index, code + ' in dropdown').toBeGreaterThanOrEqual(0);
  }).toPass({ timeout: 20_000 });
  for (let i = 0; i < index; i++) await input.press('ArrowDown');
  await input.press('Enter');
  await input.press('Escape');
}

async function editRow(page: Page, key: string, lang: string, value: string) {
  const row = page
    .locator(
      `[data-testid="key-block"][aria-label="${key}"] [data-testid="lang-row"][data-lang="${lang}"]`,
    )
    .first();
  await expect(row).toBeVisible();
  const editor = row.getByTestId('row-editor');
  // The grid can still be re-rendering after the key was added (focus is lost); retry the open.
  await expect(async () => {
    await row.focus();
    await expect(row).toBeFocused({ timeout: 2_000 });
    await page.keyboard.press('Enter');
    await expect(editor).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  // The row editor is CodeMirror (a contenteditable textbox), with a textarea fallback.
  const input = editor.locator('textarea, [contenteditable="true"]').first();
  await expect(input).toBeVisible();
  await input.fill(value);
  await editor.press('Enter');
  await expect(row).toHaveAttribute('data-save', 'saved');
  await expect(row.getByTestId('row-value')).toHaveText(value);
}

test.describe('core flow (P1-04)', () => {
  test('first admin is closed after bootstrap; project, language, key, translate, publish reach the CDN', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    const id = `${testInfo.project.name}-${Date.now()}-${randomBytes(2).toString('hex')}`;

    // First admin: bootstrap is closed once an account exists.
    const status = await request.get('/api/auth/providers');
    expect(((await status.json()) as { bootstrap?: boolean }).bootstrap).toBe(false);
    const again = await request.post('/api/auth/local/register', {
      data: { email: `e2e-second-admin-${id}@lexisync.test`, password: 'another-admin-password' },
      headers: { 'x-forwarded-for': `203.0.113.${randomInt(1, 251)}` },
    });
    expect(again.status()).toBe(403);

    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    // Project with English as base language and Dutch as target.
    await page.goto('/projects/new');
    const projectName = `E2E core ${id}`;
    await page.getByTestId('project-name-input').fill(projectName);
    const newLangSearch = page.getByPlaceholder('Search languages…');
    await pickLanguage(page, newLangSearch, 'nl');
    await page.getByTestId('create-project-submit').press('Enter');
    await page.waitForURL(/\/projects\/(?!new$)[^/?]+$/);
    const projectId = new URL(page.url()).pathname.split('/')[2];
    expect(projectId).toBeTruthy();

    // Add German as another language in project settings.
    await page.goto(`/projects/${projectId}/settings?section=languages`);
    await expect(page.getByTestId('manage-languages-card')).toBeVisible();
    const langSearch = page
      .getByTestId('manage-languages-card')
      .getByPlaceholder('Search languages…');
    await pickLanguage(page, langSearch, 'de');
    // Adding reloads the settings page; wait for that reload instead of racing it.
    await Promise.all([
      page.waitForEvent('load', { timeout: 30_000 }),
      page.getByTestId('add-language-button').press('Enter'),
    ]);
    await expect(page.getByTestId('language-row').filter({ hasText: /^de\b/ })).toBeVisible();

    // Add a key with Alt+N.
    await page.goto(`/projects/${projectId}/translations`);
    await expect(page.getByTestId('editor-add-key')).toBeVisible();
    await page.keyboard.press('Alt+N');
    const dialog = page.getByTestId('add-key-dialog');
    await expect(dialog).toBeVisible();
    const key = `e2e.core.${id.replace(/[^a-z0-9]/gi, '_')}`;
    await dialog.getByTestId('add-key-identifier').fill(key);
    const source = `Hello from e2e ${id}`;
    await dialog.getByTestId('add-key-source').fill(source);
    await dialog.getByTestId('add-key-submit').press('Enter');
    await expect(dialog).toBeHidden();

    // Translate into Dutch and German, and save.
    const nlValue = `Hallo uit e2e ${id}`;
    const deValue = `Hallo aus e2e ${id}`;
    await editRow(page, key, 'nl', nlValue);
    await editRow(page, key, 'de', deValue);

    // Publish via the shared Publish dialog (UX-01).
    await page.getByTestId('editor-v2-publish').press('Enter');
    const publishDialog = page.getByTestId('publish-dialog');
    await expect(publishDialog).toBeVisible();
    await publishDialog.getByTestId('publish-dialog-submit').press('Enter');
    await expect(publishDialog.getByTestId('publish-dialog-success')).toBeVisible();

    // The CDN serves the published values.
    for (const [lng, value] of [
      ['en', source],
      ['nl', nlValue],
      ['de', deValue],
    ] as const) {
      await expect
        .poll(
          async () => {
            const res = await request.get(`/cdn/${projectId}/production/${lng}/common`);
            if (!res.ok()) return `status ${res.status()}`;
            const body = (await res.json()) as Record<string, unknown>;
            return body[key] ?? JSON.stringify(body).slice(0, 200);
          },
          { timeout: 20_000, message: `CDN ${lng} contains ${key}` },
        )
        .toBe(value);
    }
  });
});
