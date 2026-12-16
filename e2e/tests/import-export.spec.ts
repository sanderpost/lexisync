import { randomBytes } from 'node:crypto';
import { expect, test } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { readZip } from '../../lib/formats/zip-safe';

/**
 * P2-04: upload a file in the browser, then download a zip of the project.
 * Undo removes what the import wrote, so a second export does not contain it.
 */
test.describe('import and export (P2-04)', () => {
  test.beforeEach(() => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
  });

  test('imports a file, downloads a zip, and undo removes the value', async ({ page }) => {
    const id = randomBytes(4).toString('hex');
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    const created = await page.request.post('/api/org', {
      data: {
        name: 'Import ' + id,
        baseLanguage: 'en',
        languages: [{ code: 'en', name: 'English' }],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const projectId = ((await created.json()) as { id: string }).id;

    try {
      await page.goto('/projects/' + projectId + '/import');
      await expect(page.getByRole('heading', { name: 'Import a file' })).toBeVisible();
      await page.getByTestId('import-file').setInputFiles({
        name: 'en.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{"hello":"Hello export ' + id + '"}'),
      });
      await page.getByRole('button', { name: 'Read file' }).click();
      await expect(page.getByText(/language en/)).toBeVisible();
      await page.getByRole('button', { name: 'Preview' }).click();
      await expect(page.getByText(/1 new/)).toBeVisible();
      await page.getByRole('button', { name: 'Import' }).click();
      await expect(page.getByText(/Imported 1/)).toBeVisible();

      const zip = await page.request.get(
        '/api/projects/' + projectId + '/export?format=json-nested&zip=1&language=en',
      );
      expect(zip.status()).toBe(200);
      expect(zip.headers()['content-type']).toContain('zip');
      const files = readZip(new Uint8Array(await zip.body()));
      expect(new TextDecoder().decode(files[0].bytes)).toContain('Hello export ' + id);

      await page.getByRole('button', { name: 'Undo this import' }).click();
      await expect(page.getByText('The import was undone.')).toBeVisible();
      const again = await page.request.get(
        '/api/projects/' + projectId + '/export?format=json-nested&zip=1&language=en',
      );
      const after = readZip(new Uint8Array(await again.body()));
      expect(new TextDecoder().decode(after[0].bytes)).not.toContain('Hello export ' + id);
    } finally {
      await page.request.delete('/api/projects/' + projectId);
    }
  });
});
