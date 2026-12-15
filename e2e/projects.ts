import { expect, type Page } from '@playwright/test';

/** Id of a project card on the dashboard, found by its exact name. */
export async function projectIdByName(page: Page, name: string): Promise<string> {
  await page.goto('/');
  const card = page
    .locator('div, article, li, section')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
    .last();
  const link = card.locator('a[href^="/projects/"]').first();
  await expect(link).toBeVisible();
  const id = ((await link.getAttribute('href')) || '').split('/')[2];
  expect(id).toBeTruthy();
  return id;
}
