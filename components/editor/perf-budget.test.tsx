// @vitest-environment jsdom
/**
 * ED-20 perf budget: 10,000 keys × 10 visible languages. Key blocks are
 * virtualised: the DOM holds a window of blocks, never the catalog, and the
 * data pipeline stays within budget. Budgets leave ~10x headroom over a
 * local run because CI runners are much slower (20 x ArrowDown: 0.3 s local,
 * 2.4 s on CI); they catch work that grows with the catalog, not jitter.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_VIEW } from '@/lib/editor-v2/view-settings';
import { projectPlurals } from '@/lib/editor-v2/plurals';
import { projectVariants } from '@/lib/editor-v2/variants';
import { polyfillLayout } from './cm-test-helpers';
import { LanguageGrid } from './language-grid';
import type { CatalogKey } from './use-catalog';

polyfillLayout();

const LANGS = ['en', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'sv', 'da'];
const KEYS = 10_000;

function catalog(): CatalogKey[] {
  const out: CatalogKey[] = [];
  for (let i = 0; i < KEYS; i++) {
    const ns = `ns${Math.floor(i / 500)}`;
    // Every 25th pair is a plural group (_one/_other).
    const identifier =
      i % 25 === 0 ? `items${i}_one` : i % 25 === 1 ? `items${i - 1}_other` : `key.${i}`;
    out.push({
      id: `k${i}`,
      identifier,
      namespace: ns,
      translations: Object.fromEntries(
        LANGS.filter((l, li) => li === 0 || (i + li) % 11 !== 0).map((l) => [
          l,
          i % 17 === 0 ? `${l} ${'lorem ipsum '.repeat(30)}` : `${l} value ${i} {{name}}`,
        ]),
      ),
      meta: {},
    });
  }
  return out;
}

const timings: Record<string, number> = {};
function time<T>(label: string, fn: () => T): T {
  const t = performance.now();
  const r = fn();
  timings[label] = Math.round(performance.now() - t);
  return r;
}

const original = HTMLElement.prototype.getBoundingClientRect;
const PROPS = ['offsetHeight', 'clientHeight', 'clientWidth'] as const;
const saved = PROPS.map((k) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, k));
const size = (el: HTMLElement, n: number) => (el.getAttribute('role') === 'grid' ? n : 0);
beforeAll(() => {
  // Measured key blocks: ~10 language rows each.
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.hasAttribute('data-index') ? 320 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return size(this, 900);
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return size(this, 1200);
    },
  });
  // The grid's scroll element is a 1200 × 900 viewport (jsdom has no layout).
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
  console.info('ED-20 perf (ms):', JSON.stringify(timings));
});
afterEach(cleanup);

describe('ED-20 perf budget: 10k keys × 10 languages', () => {
  it('view pipeline (plural + variant projection) stays within budget', () => {
    const keys = time('catalog', catalog);
    const view = time('project', () =>
      projectVariants(projectPlurals(keys, { languages: LANGS, source: 'en', tabs: {} }), {
        languages: LANGS,
        source: 'en',
        tabs: {},
      }),
    );
    expect(view.length).toBeLessThan(KEYS);
    expect(view.length).toBeGreaterThan(KEYS * 0.9);
    expect(timings.project).toBeLessThan(1000);
  }, 60_000);

  it('renders a window of key blocks, not the catalog; a cell update re-renders fast', () => {
    const keys = catalog();
    const props = {
      source: 'en',
      visible: LANGS.slice(1),
      hidden: [],
      view: { ...DEFAULT_VIEW },
      keyColumnWidth: 280,
      onKeyColumnWidth: () => {},
      hasMore: false,
      loadingMore: false,
      onEndReached: () => {},
      onSave: async () => true,
    };
    const r = time('first render', () => render(<LanguageGrid keys={keys} {...props} />));
    const blocks = screen.getAllByTestId('key-block').length;
    const rows = screen.getAllByTestId('lang-row').length;
    timings.blocks = blocks;
    timings.rows = rows;
    expect(blocks).toBeGreaterThan(0);
    expect(blocks).toBeLessThan(60);
    expect(rows).toBeLessThanOrEqual(blocks * LANGS.length);
    expect(timings['first render']).toBeLessThan(3000);

    // One saved cell: a new keys array with one changed key.
    const next = keys.map((k, i) =>
      i === 3 ? { ...k, translations: { ...k.translations, nl: 'Nieuw' } } : k,
    );
    time('cell update', () => r.rerender(<LanguageGrid keys={next} {...props} />));
    expect(timings['cell update']).toBeLessThan(1000);

    // Keyboard navigation inside the window.
    const first = screen.getAllByTestId('lang-row')[0];
    act(() => first.focus());
    time('arrow down x20', () => {
      for (let i = 0; i < 20; i++) fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    });
    expect(timings['arrow down x20']).toBeLessThan(6000);
    expect(screen.getAllByTestId('key-block').length).toBeLessThan(80);
  }, 60_000);
});
