import { expect, test } from '@playwright/test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';
import { projectIdByName } from '../projects';

/**
 * P1-05: editor performance in a real browser on the 10k x 10 catalog (the "Perf 10k"
 * project from e2e/seed-perf.mjs).
 * - The editor is usable within 3 s of navigation (first language row is focusable).
 * - ArrowDown, keydown (event timestamp) to the next paint: p95 < 100 ms locally,
 *   < 250 ms on CI (GitHub runners are several times slower; the same budgets as the
 *   ED-27 unit test in components/editor/nav-perf.test.tsx, which stay as they are).
 * Chromium only. Skipped when the perf project was not seeded.
 */
const CI = Boolean(process.env.CI);
const BUDGET = { usableMs: 3000, p95Ms: CI ? 250 : 100 };
const STEPS = 60;

test('@perf editor on 10k x 10 is usable in 3 s and ArrowDown stays within budget', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'timing budgets are measured on Chromium only');
  test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
  await signIn(page, OWNER.email, OWNER.password);
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  const id = await projectIdByName(page, 'Perf 10k');

  const t0 = Date.now();
  await page.goto('/projects/' + id);
  const firstRow = page.getByTestId('lang-row').first();
  await expect(firstRow).toBeVisible({ timeout: 15_000 });
  await firstRow.focus();
  await expect(firstRow).toBeFocused();
  const usableMs = Date.now() - t0;

  await page.evaluate(() => {
    const w = window as unknown as { __arrow: number[] };
    w.__arrow = [];
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'ArrowDown') return;
        const start = e.timeStamp;
        requestAnimationFrame(() => setTimeout(() => w.__arrow.push(performance.now() - start), 0));
      },
      true,
    );
  });
  const before = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  for (let i = 1; i <= STEPS; i++) {
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(
      (n) => (window as unknown as { __arrow: number[] }).__arrow.length >= n,
      i,
    );
  }
  const samples = await page.evaluate(() => (window as unknown as { __arrow: number[] }).__arrow);
  const after = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  expect(after, 'ArrowDown moved focus').not.toBe(before);

  const sorted = [...samples].sort((a, b) => a - b);
  const p = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const result = {
    usableMs,
    steps: samples.length,
    medianMs: Math.round(p(0.5) * 10) / 10,
    p95Ms: Math.round(p(0.95) * 10) / 10,
    ci: CI,
  };
  console.log('P1-05 editor perf: ' + JSON.stringify(result));
  expect(samples.length).toBe(STEPS);
  expect(usableMs, 'editor usable within 3 s').toBeLessThan(BUDGET.usableMs);
  expect(result.p95Ms, 'ArrowDown p95').toBeLessThan(BUDGET.p95Ms);
});
