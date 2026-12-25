import { expect, type Page } from './test';

/**
 * Opens the editor dialogs the page-level axe pass cannot reach on its own:
 * a screenshot has to exist, glossary quick add needs a text selection, the
 * propagate offer needs duplicate source strings, a save conflict needs a 409,
 * and the bulk bar needs a selection.
 *
 * Every project is created for that check and removed in `discardAxeProjects`.
 * Nothing is written into the UX Review Demo seed the other specs use.
 * The conflict reply is fulfilled in the browser, so that save is not stored.
 */

/** 1×1 PNG. Valid IHDR so the screenshot route accepts it. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const NAMESPACE = 'axe-dialogs';
const PROPAGATE_SOURCE = 'Axe propagate source';

const owned = new WeakMap<Page, string[]>();

async function catalogOk(
  res: { ok: () => boolean; status: () => number; text: () => Promise<string> },
  what: string,
) {
  if (!res.ok()) throw new Error(what + ': ' + res.status() + ' ' + (await res.text()));
}

/** A project with English source and German, owned by this page until discard. */
async function createAxeProject(page: Page, label: string): Promise<string> {
  const name = 'Axe dialogs ' + label + ' ' + Date.now().toString(36);
  const res = await page.request.post('/api/org', {
    data: {
      name,
      baseLanguage: 'en',
      languages: [
        { code: 'en', name: 'English' },
        { code: 'de', name: 'German' },
      ],
    },
  });
  await catalogOk(res, 'create axe project');
  const body = (await res.json()) as { id?: string };
  if (!body.id) throw new Error('create axe project: no id');
  const ids = owned.get(page) ?? [];
  ids.push(body.id);
  owned.set(page, ids);
  return body.id;
}

/** Deletes every project this page created. Missing projects are ignored. */
export async function discardAxeProjects(page: Page) {
  const ids = owned.get(page) ?? [];
  owned.delete(page);
  for (const id of ids) {
    const res = await page.request.delete('/api/projects/' + id);
    if (!res.ok() && res.status() !== 404) {
      throw new Error('delete axe project ' + id + ': ' + res.status() + ' ' + (await res.text()));
    }
  }
}

async function addKey(
  page: Page,
  projectId: string,
  identifier: string,
  translations: Record<string, string>,
): Promise<string> {
  const created = await page.request.post('/api/catalog', {
    data: { projectId, namespace: NAMESPACE, identifier, translations },
  });
  await catalogOk(created, 'create ' + identifier);
  const body = (await created.json()) as { id?: string };
  if (!body.id) throw new Error('create ' + identifier + ': no id');
  return body.id;
}

export async function openEditor(page: Page, projectId: string) {
  await page.goto('/projects/' + projectId + '/translations');
  await expect(page.getByTestId('lang-row').first()).toBeVisible();
}

async function focusFirstRow(page: Page) {
  const row = page.getByTestId('lang-row').first();
  await row.focus();
  await expect(row).toBeFocused();
}

/** Own project, one key, one screenshot, then the enlarged view. */
export async function openScreenshotView(page: Page) {
  const projectId = await createAxeProject(page, 'screenshot');
  const keyId = await addKey(page, projectId, 'axe.shot', { en: 'Screenshot source' });
  const up = await page.request.post(`/api/projects/${projectId}/screenshots`, {
    multipart: {
      file: { name: 'axe.png', mimeType: 'image/png', buffer: TINY_PNG },
      keyId,
      rect: JSON.stringify({ x: 0.1, y: 0.1, w: 0.4, h: 0.4 }),
    },
  });
  await catalogOk(up, 'upload screenshot');
  await openEditor(page, projectId);
  await focusFirstRow(page);
  if (!(await page.locator('#ev2-tab-context').isVisible())) {
    await page.getByTestId('toggle-panel').click();
  }
  await page.locator('#ev2-tab-context').click();
  await expect(page.locator('#ev2-tabpanel-context')).toBeVisible();
  const thumb = page.getByTestId('shot-thumb').first();
  await expect(thumb).toBeVisible();
  await thumb.click();
  await expect(page.getByTestId('shot-view')).toBeVisible();
}

/** Own project. Select a word in the source cell and press Ctrl+Shift+G. */
export async function openGlossaryQuickAdd(page: Page) {
  const projectId = await createAxeProject(page, 'glossary');
  await addKey(page, projectId, 'axe.glossary', { en: 'Glossary source word' });
  await openEditor(page, projectId);
  const row = page.locator('[data-testid="lang-row"][data-lang="en"]').first();
  await expect(row).toBeVisible();
  await row.focus();
  await expect(row).toBeFocused();
  await row.locator('[data-testid="row-value"]').evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text: Node | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.textContent && n.textContent.trim()) {
        text = n;
        break;
      }
    }
    if (!text?.textContent) throw new Error('source row has no text to select');
    const raw = text.textContent;
    const start = raw.search(/\S/);
    const word = raw.slice(start).match(/\S+/);
    if (start < 0 || !word) throw new Error('source row has no word to select');
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + Math.min(word[0].length, 40));
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  });
  await page.keyboard.press('Control+Shift+G');
  await expect(page.getByTestId('glossary-quick-add')).toBeVisible();
}

/**
 * Own project. Three keys share one source. One target is empty, one differs,
 * and the third is the row the test saves so the offer renders both sections.
 */
export async function openPropagateOffer(page: Page) {
  const projectId = await createAxeProject(page, 'propagate');
  const keys = [
    { identifier: 'axe.propagate.source', de: '' },
    { identifier: 'axe.propagate.empty', de: '' },
    { identifier: 'axe.propagate.other', de: 'Anders' },
  ];
  for (const key of keys) {
    await addKey(page, projectId, key.identifier, {
      en: PROPAGATE_SOURCE,
      ...(key.de ? { de: key.de } : {}),
    });
  }
  await openEditor(page, projectId);
  await page.getByTestId('editor-v2-search').fill('axe.propagate.source');
  const block = page.getByTestId('key-block').filter({ hasText: 'axe.propagate.source' });
  await expect(block).toBeVisible({ timeout: 15_000 });
  const row = block.locator('[data-testid="lang-row"][data-lang="de"]');
  await expect(row).toBeVisible();
  const editor = row.getByTestId('row-editor');
  await expect(async () => {
    await row.focus();
    await expect(row).toBeFocused({ timeout: 2_000 });
    await page.keyboard.press('Enter');
    await expect(editor).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  const input = editor.locator('textarea, [contenteditable="true"]').first();
  await input.fill('Axe propagated ' + Date.now());
  await editor.press('Enter');
  await expect(page.getByTestId('propagate-offer')).toBeVisible();
}

/** Own project. The next catalog save answers 409 and is not written. */
export async function openSaveConflict(page: Page) {
  const projectId = await createAxeProject(page, 'conflict');
  await addKey(page, projectId, 'axe.conflict', { en: 'Conflict source', de: 'Konflikt' });
  await openEditor(page, projectId);
  await page.route(/\/api\/catalog(\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'PATCH' && url.pathname === '/api/catalog') {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'conflict',
          current: {
            value: 'Their axe value',
            revisionId: 'rev-axe-conflict',
            authorEmail: 'axe@lexisync.test',
          },
        }),
      });
      return;
    }
    await route.continue();
  });
  const row = page.locator('[data-testid="lang-row"][data-lang="de"]').first();
  await expect(row).toBeVisible();
  const editor = row.getByTestId('row-editor');
  await expect(async () => {
    await row.focus();
    await expect(row).toBeFocused({ timeout: 2_000 });
    await page.keyboard.press('Enter');
    await expect(editor).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  const input = editor.locator('textarea, [contenteditable="true"]').first();
  await input.fill('Mine axe ' + Date.now());
  await editor.press('Enter');
  await expect(page.getByTestId('conflict-popover')).toBeVisible();
}

/** Own project. Tick the key's selection checkbox so the bulk bar mounts. */
export async function openBulkBar(page: Page) {
  const projectId = await createAxeProject(page, 'bulk');
  await addKey(page, projectId, 'axe.bulk', { en: 'Bulk source', de: 'Menge' });
  await openEditor(page, projectId);
  const box = page.getByTestId('key-select').first();
  await expect(box).toBeVisible();
  await box.check();
  await expect(page.getByTestId('bulk-bar')).toBeVisible();
}
