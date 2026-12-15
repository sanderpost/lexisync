import { randomBytes } from 'node:crypto';
import { expect, test } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { expectNoSeriousViolations } from '../axe';

/**
 * P2-12: My tasks and the editor filter. The owner assigns one key to themselves,
 * sees the task with its progress, and the editor shows only that key.
 */
test.describe('tasks (P2-12)', () => {
  test.beforeEach(() => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
  });

  test('my tasks opens the editor filtered to the assigned keys', async ({ page }) => {
    const id = randomBytes(4).toString('hex');
    const keep = 'task.keep.' + id;
    const other = 'task.other.' + id;
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    const created = await page.request.post('/api/org', {
      data: {
        name: 'Tasks ' + id,
        baseLanguage: 'en',
        languages: [
          { code: 'en', name: 'English' },
          { code: 'de', name: 'German' },
        ],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const projectId = ((await created.json()) as { id: string }).id;

    try {
      const key = async (identifier: string) => {
        const res = await page.request.post('/api/catalog', {
          data: { projectId, namespace: 'app', identifier, translations: { en: identifier } },
        });
        expect(res.ok(), await res.text()).toBe(true);
        return ((await res.json()) as { id: string }).id;
      };
      const keepId = await key(keep);
      await key(other);
      const me = await page.request.get('/api/org/members');
      expect(me.ok()).toBe(true);
      const userId = ((await me.json()) as { me: { userId: string } }).me.userId;
      const task = await page.request.post('/api/projects/' + projectId + '/tasks', {
        data: {
          type: 'translate',
          languageCode: 'de',
          assigneeId: userId,
          deadline: '2026-12-31T18:00:00.000Z',
          keyIds: [keepId],
        },
      });
      expect(task.ok(), await task.text()).toBe(true);
      const taskId = ((await task.json()) as { task: { id: string } }).task.id;

      await page.goto('/tasks');
      await expect(page.getByRole('heading', { name: 'My tasks' })).toBeVisible();
      const row = page.getByTestId('task-row').filter({ hasText: 'Tasks ' + id });
      await expect(row).toBeVisible();
      await expect(row.getByTestId('task-progress')).toHaveAttribute('aria-valuenow', '0');
      await expectNoSeriousViolations(page);

      await row.getByTestId('task-open').click();
      await expect(page).toHaveURL(/[?&]task=/);
      await expect(page.getByTestId('task-banner')).toBeVisible();
      await expect(page.getByTestId('task-banner')).toContainText('de');
      const identifiers = page.getByTestId('key-identifier');
      await expect(identifiers.filter({ hasText: keep })).toBeVisible();
      await expect(identifiers.filter({ hasText: other })).toHaveCount(0);
      await page.getByRole('button', { name: 'Show all keys' }).click();
      await expect(page.getByTestId('task-banner')).toHaveCount(0);
      await expect(identifiers.filter({ hasText: other })).toBeVisible();
    } finally {
      await page.request.delete('/api/projects/' + projectId);
    }
  });
});
