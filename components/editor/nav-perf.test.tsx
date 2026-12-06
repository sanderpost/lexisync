// @vitest-environment jsdom
/**
 * ED-27: keyboard navigation on the 10k seed (10,000 keys × 10 languages).
 * Measures each ArrowDown step (keydown → React commit, layout effects and
 * DOM focus included) and counts re-renders, so a focus change that
 * re-renders the whole grid or walks the whole catalog shows up here.
 *
 * Budgets: median < 50 ms (p95 < 100 ms) per step locally. GitHub runners are
 * ~5–7× slower than a local M-series run, so CI allows median < 100 ms and
 * p95 < 250 ms — still below the 120 ms/step measured on CI before ED-27.
 * The render counts catch regressions that timing noise could hide.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setRenderProbe, type RenderProbe } from '@/lib/editor-v2/render-probe';
import { DEFAULT_VIEW } from '@/lib/editor-v2/view-settings';
import { polyfillLayout } from './cm-test-helpers';
import { LanguageGrid } from './language-grid';
import type { CatalogKey } from './use-catalog';

polyfillLayout();

const LANGS = ['en', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'sv', 'da'];
const KEYS = 10_000;
const STEPS = 40;
const CI = process.env.GITHUB_ACTIONS === 'true';
// Local (M-series): median ~1 ms (default view) / ~7 ms (collapse); before
// ED-27 13 / 8 ms with the whole visible window re-rendered on every step.
const BUDGET = CI ? { median: 100, p95: 250 } : { median: 50, p95: 100 };

function catalog(): CatalogKey[] {
  const out: CatalogKey[] = [];
  for (let i = 0; i < KEYS; i++) {
    out.push({
      id: `k${i}`,
      identifier: `key.${i}`,
      namespace: `ns${Math.floor(i / 500)}`,
      translations: Object.fromEntries(
        LANGS.filter((l, li) => li === 0 || (i + li) % 11 !== 0).map((l) => [
          l,
          `${l} value ${i} {{name}}`,
        ]),
      ),
      meta: {},
    });
  }
  return out;
}

const PROPS = ['offsetHeight', 'clientHeight', 'clientWidth'] as const;
const saved = PROPS.map((k) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, k));
const original = HTMLElement.prototype.getBoundingClientRect;
const size = (el: HTMLElement, n: number) => (el.getAttribute('role') === 'grid' ? n : 0);
const results: Record<string, unknown> = {};
beforeAll(() => {
  const def = (k: (typeof PROPS)[number], get: (el: HTMLElement) => number) =>
    Object.defineProperty(HTMLElement.prototype, k, {
      configurable: true,
      get(this: HTMLElement) {
        return get(this);
      },
    });
  def('offsetHeight', (el) => (el.hasAttribute('data-index') ? 320 : 0));
  def('clientHeight', (el) => size(el, 900));
  def('clientWidth', (el) => size(el, 1200));
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const h = this.getAttribute('role') === 'grid' ? 900 : 0;
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1200,
      bottom: h,
      width: 1200,
      height: h,
      toJSON() {},
    } as DOMRect;
  };
});
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = original;
  PROPS.forEach((k, i) => {
    if (saved[i]) Object.defineProperty(HTMLElement.prototype, k, saved[i]!);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  });
  // eslint-disable-next-line no-console
  console.info('ED-27 nav perf:', JSON.stringify({ ci: CI, ...results }));
  if (process.env.ED27_OUT) writeFileSync(process.env.ED27_OUT, JSON.stringify(results));
});
afterEach(() => {
  cleanup();
  setRenderProbe(null);
});

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const round = (n: number) => Math.round(n * 10) / 10;

describe('ED-27 arrow-key navigation: 10k keys × 10 languages', () => {
  it.each([
    ['default view', { ...DEFAULT_VIEW }],
    ['collapsed rows', { ...DEFAULT_VIEW, collapse: true }],
  ] as const)(
    'ArrowDown per step stays within budget (%s)',
    (label, view) => {
      const keys = catalog();
      render(
        <LanguageGrid
          keys={keys}
          source="en"
          visible={LANGS.slice(1)}
          hidden={[]}
          view={view}
          keyColumnWidth={280}
          onKeyColumnWidth={() => {}}
          hasMore={false}
          loadingMore={false}
          onEndReached={() => {}}
          onSave={async () => true}
          onActiveChange={() => {}}
        />,
      );
      act(() => screen.getAllByTestId('lang-row')[0].focus());
      const probe: RenderProbe = {};
      setRenderProbe(probe);
      const steps: number[] = [];
      const seen = new Set<string>();
      for (let i = 0; i < STEPS; i++) {
        const t = performance.now();
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
        steps.push(performance.now() - t);
        seen.add((document.activeElement as HTMLElement).dataset.rowId ?? '');
      }
      setRenderProbe(null);
      // Every step moved focus to a new row.
      expect(seen.size).toBe(STEPS);
      const r = {
        median: round(pct(steps, 50)),
        p95: round(pct(steps, 95)),
        max: round(Math.max(...steps)),
        gridRendersPerStep: round((probe.LanguageGrid ?? 0) / STEPS),
        keyBlockRendersPerStep: round((probe.KeyBlock ?? 0) / STEPS),
        rowRendersPerStep: round((probe.LanguageRow ?? 0) / STEPS),
      };
      results[label] = r;
      // One grid render per step; in the default view only the key blocks whose
      // focus changed re-render (collapse: every visible block shows the new language).
      expect(r.gridRendersPerStep).toBeLessThanOrEqual(1);
      if (!view.collapse) expect(r.keyBlockRendersPerStep).toBeLessThanOrEqual(2);
      expect(r.median).toBeLessThan(BUDGET.median);
      expect(r.p95).toBeLessThan(BUDGET.p95);
    },
    120_000,
  );
});
