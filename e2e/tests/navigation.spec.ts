import { expect, test, type Page } from '@playwright/test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';

/**
 * P1-04: project navigation.
 * - Tabs Vertalingen | Kwaliteit | Intelligence | Releases | CDN & audit on the
 *   breadcrumb row; each tab renders its own view; no "Meer" button.
 * - Search field in the namespace column filters keys.
 * - The Projects menu is active on /projects/*; the sidebar shows links per project.
 * - Old ?tab= and ?view= URLs redirect; no text "Vercel" in the DOM; /docs → 308.
 */

const TABS = ['translations', 'quality', 'intelligence', 'releases', 'cdn'] as const;

async function demoProjectId(page: Page): Promise<string> {
  await page.goto('/');
  const card = page
    .locator('div, article, li, section')
    .filter({ has: page.getByRole('heading', { name: 'UX Review Demo', exact: true }) })
    .last();
  const link = card.locator('a[href^="/projects/"]').first();
  await expect(link).toBeVisible();
  const href = (await link.getAttribute('href')) || '';
  const id = href.split('/')[2];
  expect(id).toBeTruthy();
  return id;
}

const tabPath = (id: string, tab: (typeof TABS)[number]) =>
  tab === 'translations' ? `/projects/${id}` : `/projects/${id}/${tab}`;

/** DOM and visible text without "Vercel". Retries while a client-side redirect is still navigating. */
async function expectNoVercel(page: Page, label: string) {
  await expect(async () => {
    expect(await page.content(), label + ' DOM').not.toMatch(/vercel/i);
    expect(await page.locator('body').innerText(), label + ' text').not.toMatch(/vercel/i);
  }).toPass({ timeout: 10_000 });
}

test.describe('project navigation (P1-04)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  });

  test('each breadcrumb tab renders its own view, with no "Meer" button', async ({ page }) => {
    const id = await demoProjectId(page);
    await page.goto(`/projects/${id}`);
    const tabs = page.getByTestId('project-tabs');
    await expect(tabs).toBeVisible();
    // The tabs sit on the breadcrumb row.
    const breadcrumb = page.getByRole('navigation', { name: /breadcrumb/i });
    await expect(breadcrumb).toBeVisible();
    const crumbBox = await breadcrumb.boundingBox();
    const tabsBox = await tabs.boundingBox();
    expect(crumbBox && tabsBox).toBeTruthy();
    expect(
      Math.abs(crumbBox!.y + crumbBox!.height / 2 - (tabsBox!.y + tabsBox!.height / 2)),
    ).toBeLessThan(20);
    expect(tabsBox!.x).toBeGreaterThan(crumbBox!.x);
    await expect(tabs.getByRole('link')).toHaveCount(TABS.length);

    for (const tab of TABS) {
      // Enter instead of a click: WebKit on macOS reports clicks as intercepted by <html>.
      await page.getByTestId(`project-tab-link-${tab}`).press('Enter');
      await expect(page).toHaveURL(new RegExp(`${tabPath(id, tab)}$`));
      await expect(page.getByTestId(`project-tab-link-${tab}`)).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(tabs.locator('[aria-current="page"]')).toHaveCount(1);
      if (tab === 'translations') {
        await expect(page.getByTestId('editor-v2-search')).toBeVisible();
        await expect(page.locator('[data-testid^="project-section-"]')).toHaveCount(0);
      } else {
        await expect(page.getByTestId(`project-section-${tab}`)).toBeVisible();
        for (const other of TABS) {
          if (other !== tab && other !== 'translations') {
            await expect(page.getByTestId(`project-section-${other}`)).toHaveCount(0);
          }
        }
      }
      await expect(page.getByRole('button', { name: /^(meer|more)$/i })).toHaveCount(0);
    }
  });

  test('the search field in the namespace column filters keys', async ({ page }) => {
    const id = await demoProjectId(page);
    await page.goto(`/projects/${id}`);
    const search = page.getByTestId('editor-v2-search');
    await expect(search).toBeVisible();
    // It lives in the namespace column (the editor sidebar).
    await expect(
      page.getByTestId('editor-sidebar-content').getByTestId('editor-v2-search'),
    ).toBeVisible();
    const blocks = page.getByRole('rowgroup');
    await expect(page.getByRole('rowgroup', { name: 'nav.logout', exact: true })).toHaveCount(1);
    const before = await blocks.count();
    expect(before).toBeGreaterThan(1);

    await search.fill('app.title');
    await expect(page.locator('[data-testid="key-block"][aria-label="app.title"]')).toBeVisible();
    await expect(page.getByRole('rowgroup', { name: 'nav.logout', exact: true })).toHaveCount(0);
    expect(await blocks.count()).toBeLessThan(before);

    await search.fill('');
    await expect(page.getByRole('rowgroup', { name: 'nav.logout', exact: true })).toHaveCount(1);
  });

  test('the Projects menu is active on /projects/* and the sidebar lists links per project', async ({
    page,
  }) => {
    const id = await demoProjectId(page);
    const projects = page.getByRole('navigation', { name: 'Primary' }).getByTestId('nav-/');
    await expect(projects).toHaveAttribute('aria-current', 'page');

    for (const tab of TABS) {
      await page.goto(tabPath(id, tab));
      await expect(projects).toHaveAttribute('aria-current', 'page');
      await expect(
        page.getByRole('navigation', { name: 'Primary' }).getByTestId('nav-/settings'),
      ).not.toHaveAttribute('aria-current', 'page');
    }

    // The rail only shows labels and the project tree when pinned or hovered.
    // Pin it through localStorage (read on load) so this works without hover.
    await page.addInitScript(() => window.localStorage.setItem('lx-rail-pinned', '1'));
    await page.goto(`/projects/${id}/quality`);
    const tree = page.getByRole('complementary').getByTestId('project-nav-tree');
    await expect(tree).toBeVisible();
    const toggle = tree.locator(`[data-nav-item="project"][data-project-id="${id}"]`);
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
      await toggle.focus();
      await toggle.press('Enter');
    }
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    for (const tab of TABS) {
      await expect(page.getByTestId(`nav-route-${id}-${tab}`)).toBeVisible();
    }
    await expect(tree.getByTestId(`nav-route-${id}-quality`)).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('old ?tab= and ?view= URLs redirect, no "Vercel" in the DOM, /docs returns 308', async ({
    page,
    request,
  }) => {
    const id = await demoProjectId(page);
    const cases: Array<[string, string]> = [
      [`/projects/${id}?tab=quality`, `/projects/${id}/quality`],
      [`/projects/${id}?view=releases`, `/projects/${id}/releases`],
      [`/projects/${id}?tab=stats`, `/projects/${id}/cdn`],
      [`/projects/${id}?view=intelligence`, `/projects/${id}/intelligence`],
      [`/projects/${id}?tab=editor`, `/projects/${id}`],
    ];
    for (const [from, to] of cases) {
      await page.goto(from);
      await expect(page).toHaveURL(new RegExp(`${to.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
      await expectNoVercel(page, from);
    }

    for (const path of ['/', `/projects/${id}`, `/projects/${id}/cdn`, '/settings', '/login']) {
      await page.goto(path);
      await page.waitForLoadState('load');
      await expectNoVercel(page, path);
    }

    for (const path of ['/docs', '/docs/cli', '/docs/self-hosting/upgrade']) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(308);
      expect(res.headers()['location'], path).toMatch(/^https:\/\/lexisync\.app(\/|$)/);
    }
  });
});
