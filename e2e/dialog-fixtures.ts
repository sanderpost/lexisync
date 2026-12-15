import { expect, type Page } from './test';

/**
 * Opens the editor dialogs the page-level axe pass cannot reach on its own:
 * a screenshot has to exist, glossary quick add needs a text selection, the
 * propagate offer needs duplicate source strings, a save conflict needs a 409,
 * and the bulk bar needs a selection.
 *
 * The conflict reply is fulfilled in the browser (the server is not written).
 * The other helpers use the signed-in session against the seeded demo project.
 */

/** 1×1 PNG. Valid IHDR so the screenshot route accepts it. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const PROPAGATE_SOURCE = 'Axe propagate source';

export async function openEditor(page: Page, projectId: string) {
  await page.goto('/projects/' + projectId);
  await expect(page.getByTestId('lang-row').first()).toBeVisible();
}

async function catalogOk(
  res: { ok: () => boolean; status: () => number; text: () => Promise<string> },
  what: string,
) {
  if (!res.ok()) throw new Error(what + ': ' + res.status() + ' ' + (await res.text()));
}

/** First key block currently rendered in the grid. */
export async function firstKeyId(page: Page): Promise<string> {
  const id = await page.getByTestId('key-block').first().getAttribute('data-key-id');
  expect(id, 'first key block').toBeTruthy();
  return id!;
}

/** Attach a screenshot to a key when it does not have one yet, then reload. */
export async function openScreenshotView(page: Page, projectId: string) {
  const keyId = await firstKeyId(page);
  const list = await page.request.get(
    `/api/projects/${projectId}/screenshots?keyId=${encodeURIComponent(keyId)}`,
  );
  await catalogOk(list, 'list screenshots');
  const body = (await list.json()) as { screenshots?: unknown[] };
  if (!body.screenshots?.length) {
    const up = await page.request.post(`/api/projects/${projectId}/screenshots`, {
      multipart: {
        file: { name: 'axe.png', mimeType: 'image/png', buffer: TINY_PNG },
        keyId,
        rect: JSON.stringify({ x: 0.1, y: 0.1, w: 0.4, h: 0.4 }),
      },
    });
    await catalogOk(up, 'upload screenshot');
    await openEditor(page, projectId);
  }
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

async function focusFirstRow(page: Page) {
  const row = page.getByTestId('lang-row').first();
  await row.focus();
  await expect(row).toBeFocused();
}

/** Select a word in the source cell and press Ctrl+Shift+G. */
export async function openGlossaryQuickAdd(page: Page) {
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

async function ensurePropagateKey(
  page: Page,
  projectId: string,
  identifier: string,
  translations: Record<string, string>,
) {
  const created = await page.request.post('/api/catalog', {
    data: { projectId, namespace: 'axe', identifier, translations },
  });
  if (created.status() !== 201 && created.status() !== 409) {
    throw new Error(
      'create ' + identifier + ': ' + created.status() + ' ' + (await created.text()),
    );
  }
}

async function writeCell(
  page: Page,
  projectId: string,
  identifier: string,
  languageCode: string,
  value: string,
) {
  const res = await page.request.patch('/api/catalog', {
    data: {
      projectId,
      namespace: 'axe',
      identifier,
      languageCode,
      value,
      contentStatus: 'active',
    },
  });
  await catalogOk(res, 'write ' + identifier + ' ' + languageCode);
}

/**
 * Three keys share one source. One target is empty, one differs, and the
 * third is the row the test saves so the offer renders both sections.
 */
export async function openPropagateOffer(page: Page, projectId: string) {
  const keys = [
    { identifier: 'axe.propagate.source', de: '' },
    { identifier: 'axe.propagate.empty', de: '' },
    { identifier: 'axe.propagate.other', de: 'Anders' },
  ];
  for (const key of keys) {
    await ensurePropagateKey(page, projectId, key.identifier, {
      en: PROPAGATE_SOURCE,
      ...(key.de ? { de: key.de } : {}),
    });
    await writeCell(page, projectId, key.identifier, 'en', PROPAGATE_SOURCE);
    await writeCell(page, projectId, key.identifier, 'de', key.de);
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

/** Next catalog save answers 409. The seeded value on the server stays as it is. */
export async function openSaveConflict(page: Page) {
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

/** Tick the first key's selection checkbox so the bulk bar mounts. */
export async function openBulkBar(page: Page) {
  const box = page.getByTestId('key-select').first();
  await expect(box).toBeVisible();
  await box.check();
  await expect(page.getByTestId('bulk-bar')).toBeVisible();
}
