// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VIEW, type ViewSettings } from '@/lib/editor-v2/view-settings';
import type { CatalogKey } from './use-catalog';

// Windowed virtualiser stand-in: renders `win` items from `start`;
// scrollToIndex moves the window like a real scroll would.
const virt = vi.hoisted(() => ({
  win: 1000,
  start: 0,
  scrolls: [] as number[],
  rerender: () => {},
}));
vi.mock('@tanstack/react-virtual', async () => {
  const React = await import('react');
  return {
    useVirtualizer: ({ count }: { count: number }) => {
      const [, force] = React.useState(0);
      virt.rerender = () => force((n) => n + 1);
      const start = Math.min(virt.start, Math.max(0, count - 1));
      const end = Math.min(count, start + virt.win);
      return {
        getTotalSize: () => count * 50,
        getVirtualItems: () =>
          Array.from({ length: Math.max(0, end - start) }, (_, i) => ({
            index: start + i,
            start: (start + i) * 50,
            size: 50,
            key: start + i,
          })),
        scrollToIndex: (i: number) => {
          virt.scrolls.push(i);
          virt.start = Math.max(0, i - 1);
          queueMicrotask(() => virt.rerender());
        },
        measureElement: () => {},
      };
    },
  };
});

import { cmKey, cmType, cmView, polyfillLayout } from './cm-test-helpers';
import { LanguageGrid, type LanguageGridProps } from './language-grid';

polyfillLayout();

const LONG = 'x'.repeat(400);

function key(
  id: string,
  ns: string,
  tr: Record<string, string>,
  extra: Partial<CatalogKey> = {},
): CatalogKey {
  return { id, identifier: `${ns}.${id}`, namespace: ns, translations: tr, meta: {}, ...extra };
}

const KEYS: CatalogKey[] = [
  key(
    'k1',
    'common',
    { en: 'Hello {{name}}', nl: 'Hallo {{name}}', de: 'Hallo' },
    {
      description: 'Greeting on the dashboard',
      maxLength: 60,
      tags: ['ui', 'home'],
      meta: { nl: { reviewStatus: 'approved' }, de: { stale: true, contentStatus: 'draft' } },
    },
  ),
  key('k2', 'common', { en: '', nl: LONG }, { maxLength: 10 }),
  key('k3', 'errors', { en: 'Oops', nl: 'Oeps', de: 'Hoppla' }),
];

function setup(
  over: Partial<Omit<LanguageGridProps, 'view'>> & { view?: Partial<ViewSettings> } = {},
) {
  const onSave = vi.fn(async () => true);
  const onEndReached = vi.fn();
  const onActiveChange = vi.fn();
  const onKeyColumnWidth = vi.fn();
  const view = { ...DEFAULT_VIEW, ...over.view };
  function Harness() {
    const [w, setW] = useState(280);
    return (
      <LanguageGrid
        keys={KEYS}
        source="en"
        visible={['nl', 'de']}
        hidden={[]}
        keyColumnWidth={w}
        onKeyColumnWidth={(n) => {
          onKeyColumnWidth(n);
          setW(n);
        }}
        hasMore={false}
        loadingMore={false}
        onEndReached={onEndReached}
        onSave={onSave}
        onActiveChange={onActiveChange}
        {...over}
        view={view}
      />
    );
  }
  render(<Harness />);
  return { onSave, onEndReached, onActiveChange, onKeyColumnWidth };
}

const row = (keyId: string, lang: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${keyId}:${lang}"]`)!;
const grid = () => screen.getByTestId('language-grid');
const press = (k: string, extra: Record<string, unknown> = {}) =>
  fireEvent.keyDown(document.activeElement ?? grid(), { key: k, ...extra });

beforeEach(() => {
  virt.win = 1000;
  virt.start = 0;
  virt.scrolls = [];
});
afterEach(cleanup);

describe('LanguageGrid (ED-2)', () => {
  it('has exactly two column headers: Key and Vertalingen', () => {
    setup();
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Key', 'Vertalingen']);
    expect(grid().getAttribute('aria-colcount')).toBe('2');
  });

  it('stacks the source first, visually distinct, then visible languages', () => {
    setup();
    const block = screen.getAllByTestId('key-block')[0];
    const rows = within(block).getAllByTestId('lang-row');
    expect(rows.map((r) => r.dataset.lang)).toEqual(['en', 'nl', 'de']);
    expect(rows[0].dataset.kind).toBe('source');
    expect(rows[0].className).toContain('bg-slate-50');
    expect(rows[1].className).toContain('bg-white');
    expect(within(rows[0]).getByText('bron')).toBeTruthy();
    // The key column is sticky and spans the block.
    // ED-20: visual only (aria-hidden); each language row names the key.
    const rh = block.querySelector<HTMLElement>('[id^="kcol-"]')!;
    expect(rh.className).toContain('sticky');
    expect(rh.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the key metadata line when metadata is on, and hides it otherwise', () => {
    setup();
    const meta = screen.getAllByTestId('key-meta');
    expect(meta).toHaveLength(2);
    expect(meta[0].textContent).toContain('Greeting on the dashboard');
    expect(meta[0].textContent).toContain('max 60');
    expect(meta[0].textContent).toContain('ui');
    cleanup();
    setup({ view: { meta: false } });
    expect(screen.queryAllByTestId('key-meta')).toHaveLength(0);
  });

  it('row chrome: code, status, count against maxLength, placeholder check and flags', () => {
    setup();
    const nl = row('k1', 'nl');
    expect(within(nl).getByTestId('char-count').textContent).toBe('14 / 60');
    expect(within(nl).getByTestId('placeholder-check').getAttribute('aria-label')).toBe(
      'Plaatshouders kloppen met de bron',
    );
    expect(nl.dataset.status).toBe('reviewed');
    expect(nl.className).toContain('border-l-[3px]');
    const de = row('k1', 'de');
    expect(de.dataset.status).toBe('draft');
    expect(within(de).getByTestId('placeholder-check').getAttribute('aria-label')).toBe(
      'Plaatshouders wijken af van de bron',
    );
    expect(within(de).getByTestId('flag-stale')).toBeTruthy();
    expect(within(de).getByTestId('flag-issue')).toBeTruthy();
    const long = row('k2', 'nl');
    expect(within(long).getByTestId('flag-over-length')).toBeTruthy();
    expect(within(long).getByTestId('char-count').className).toContain('text-rose-600');
    expect(row('k2', 'de').dataset.status).toBe('untranslated');
    expect(row('k3', 'nl').dataset.status).toBe('needs_review');
    expect(within(row('k3', 'nl')).getByTestId('char-count').textContent).toBe('4');
    cleanup();
    setup({ view: { chrome: false } });
    expect(screen.queryAllByTestId('row-chrome')).toHaveLength(0);
  });

  it('warns at 90% of maxLength', () => {
    cleanup();
    render(
      <LanguageGrid
        keys={[key('w', 'ns', { en: 'abcdefghij', nl: 'abcdefghi' }, { maxLength: 10 })]}
        source="en"
        visible={['nl']}
        hidden={[]}
        view={DEFAULT_VIEW}
        keyColumnWidth={200}
        onKeyColumnWidth={() => {}}
        hasMore={false}
        loadingMore={false}
        onEndReached={() => {}}
        onSave={async () => true}
      />,
    );
    expect(within(row('w', 'nl')).getByTestId('char-count').className).toContain('text-amber-600');
  });

  it('an empty source row shows the placeholder', () => {
    setup();
    expect(within(row('k2', 'en')).getByTestId('row-placeholder').textContent).toBe(
      'Lege bron, druk op Enter om te schrijven',
    );
    expect(within(row('k2', 'de')).getByTestId('row-placeholder').textContent).toContain(
      'Nog niet vertaald',
    );
  });

  it('a 400-character value is clamped unless its row is focused', () => {
    setup();
    const r = row('k2', 'nl');
    const value = () => within(row('k2', 'nl')).getByTestId('row-value');
    expect(r.dataset.clamped).toBe('true');
    expect(value().className).toContain('line-clamp-3');
    act(() => r.focus());
    expect(row('k2', 'nl').dataset.clamped).toBe('false');
    expect(value().className).not.toContain('line-clamp-3');
    expect(value().textContent).toHaveLength(400);
    cleanup();
    setup({ view: { clamp: false } });
    expect(row('k2', 'nl').dataset.clamped).toBe('false');
  });

  it('Arrow Up/Down move real DOM focus across language rows, keys and groups', () => {
    const { onActiveChange } = setup();
    // Tab stop: the first stop (the first group row) until something is focused.
    const first = screen.getAllByTestId('namespace-group')[0];
    expect(first.tabIndex).toBe(0);
    act(() => first.focus());
    press('ArrowDown');
    expect(document.activeElement).toBe(row('k1', 'en'));
    press('ArrowDown');
    press('ArrowDown');
    expect(document.activeElement).toBe(row('k1', 'de'));
    press('ArrowDown'); // crosses into the next key
    expect(document.activeElement).toBe(row('k2', 'en'));
    expect(row('k2', 'en').tabIndex).toBe(0);
    expect(row('k1', 'de').tabIndex).toBe(-1);
    press('ArrowUp');
    expect(document.activeElement).toBe(row('k1', 'de'));
    expect(onActiveChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'k1' }), 'de');
    press('End', { ctrlKey: true });
    expect(document.activeElement).toBe(row('k3', 'de'));
    press('Home', { metaKey: true });
    expect(document.activeElement).toBe(first);
    press('PageDown'); // ten stops down
    expect(document.activeElement).toBe(row('k3', 'de'));
    press('PageUp');
    expect(document.activeElement).toBe(first);
    press('x'); // unhandled key: nothing moves
    expect(document.activeElement).toBe(first);
  });

  it('group rows collapse and expand with Left/Right, Enter and the chevron', () => {
    setup();
    const group = () => screen.getAllByTestId('namespace-group')[0];
    act(() => group().focus());
    press('ArrowLeft');
    expect(group().querySelector('button')!.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getAllByTestId('key-block')).toHaveLength(1);
    press('ArrowRight');
    expect(screen.getAllByTestId('key-block')).toHaveLength(3);
    press('Enter');
    expect(group().querySelector('button')!.getAttribute('aria-expanded')).toBe('false');
    press(' ');
    expect(group().querySelector('button')!.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(within(group()).getByRole('button'));
    expect(group().querySelector('button')!.getAttribute('aria-expanded')).toBe('false');
    expect(group().textContent).toContain('2 keys');
  });

  it('scrolls the focused row into view when it is outside the rendered window', async () => {
    virt.win = 2;
    setup();
    act(() => row('k1', 'de').focus());
    // k2 (item 2) is outside the window [0, 2): focus must scroll, then land.
    press('ArrowDown');
    expect(virt.scrolls).toContain(2);
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(row('k2', 'en'));
  });

  it('requests the next page before the end is reached', () => {
    const { onEndReached } = setup({ hasMore: true });
    expect(onEndReached).toHaveBeenCalled();
    cleanup();
    const again = setup({ hasMore: true, loadingMore: true });
    expect(again.onEndReached).not.toHaveBeenCalled();
    expect(screen.getByText('Meer laden…')).toBeTruthy();
  });

  it('Enter edits in CodeMirror; Enter saves and moves to the same language in the next key', async () => {
    const { onSave } = setup();
    act(() => row('k1', 'nl').focus());
    expect(screen.queryByTestId('cm-editor')).toBeNull();
    press('Enter');
    const view = await cmType('Hoi {{name}}');
    expect(document.querySelectorAll('[data-testid="cm-editor"]')).toHaveLength(1);
    expect(view.hasFocus || document.activeElement === view.contentDOM).toBe(true);
    await cmKey('Enter', { shiftKey: true }); // newline, not a save
    expect(view.state.doc.toString()).toBe('Hoi {{name}}\n');
    await cmType('Hoi {{name}}');
    await cmKey('Enter');
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'k1' }),
      'nl',
      'Hoi {{name}}',
      'active',
    );
    expect(document.activeElement).toBe(row('k2', 'nl'));
    expect(screen.queryByTestId('cm-editor')).toBeNull();
  });

  it('with Enter set to next row, focus goes to the next language row', async () => {
    setup({ view: { enter: 'nextRow' } });
    act(() => row('k1', 'nl').focus());
    press('F2');
    await cmKey('Enter');
    expect(document.activeElement).toBe(row('k1', 'de'));
  });

  it('Escape cancels; unchanged values and the last row do not move or save', async () => {
    const { onSave } = setup();
    act(() => row('k3', 'de').focus());
    press('Enter');
    await cmType('changed');
    await cmKey('Escape');
    expect(screen.queryByTestId('cm-editor')).toBeNull();
    expect(document.activeElement).toBe(row('k3', 'de'));
    expect(row('k3', 'de').textContent).toContain('Hoppla');
    press('Enter');
    await cmKey('Enter');
    expect(onSave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(row('k3', 'de'));
    // Keys typed in the editor do not reach grid navigation.
    press('Enter');
    await cmKey('ArrowUp');
    expect(screen.getByTestId('cm-editor')).toBeTruthy();
  });

  it('double click edits and blur saves without moving focus', async () => {
    const { onSave } = setup();
    fireEvent.doubleClick(row('k2', 'en'));
    const view = await cmType('Written');
    await act(async () => {
      fireEvent.blur(view.contentDOM);
    });
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'k2' }),
      'en',
      'Written',
      'active',
    );
    expect(screen.queryByTestId('cm-editor')).toBeNull();
  });

  it('ED-4: placeholders render as chips; Alt+Shift+n inserts source placeholder n', async () => {
    setup();
    expect(within(row('k1', 'en')).getByTestId('value-chip').textContent).toBe('{{name}}');
    act(() => row('k1', 'de').focus());
    press('Enter');
    const view = await cmType('Hallo ');
    await cmKey('!', { altKey: true, shiftKey: true, code: 'Digit1' });
    expect(view.state.doc.toString()).toBe('Hallo {{name}}');
    await cmKey('@', { altKey: true, shiftKey: true, code: 'Digit2' }); // no 2nd placeholder
    expect(view.state.doc.toString()).toBe('Hallo {{name}}');
    expect(
      screen.getByTestId('cm-editor').querySelector('[data-testid="placeholder-chip"]'),
    ).toBeTruthy();
  });

  it('ED-4: a target missing {{count}} shows an inline error and the issue icon; saving still works', async () => {
    cleanup();
    const onSave = vi.fn(async () => true);
    render(
      <LanguageGrid
        keys={[key('c', 'ns', { en: 'You have {{count}} items', nl: '' })]}
        source="en"
        visible={['nl']}
        hidden={[]}
        view={DEFAULT_VIEW}
        keyColumnWidth={200}
        onKeyColumnWidth={() => {}}
        hasMore={false}
        loadingMore={false}
        onEndReached={() => {}}
        onSave={onSave}
      />,
    );
    act(() => row('c', 'nl').focus());
    press('Enter');
    await cmType('Je hebt items');
    const err = within(row('c', 'nl'))
      .getByTestId('row-findings')
      .querySelector('[data-code="placeholder_mismatch"]')!;
    expect(err.getAttribute('data-severity')).toBe('error');
    expect(err.textContent).toContain('{{count}}');
    expect(within(row('c', 'nl')).getByTestId('flag-issue')).toBeTruthy();
    await cmKey('Enter');
    expect(onSave).toHaveBeenCalledWith(expect.anything(), 'nl', 'Je hebt items', 'active');
  });

  it('ED-4: the counter reads 42 / 60 and turns danger at 61', async () => {
    cleanup();
    render(
      <LanguageGrid
        keys={[key('m', 'ns', { en: 'src', nl: '' }, { maxLength: 60 })]}
        source="en"
        visible={['nl']}
        hidden={[]}
        view={DEFAULT_VIEW}
        keyColumnWidth={200}
        onKeyColumnWidth={() => {}}
        hasMore={false}
        loadingMore={false}
        onEndReached={() => {}}
        onSave={async () => true}
      />,
    );
    act(() => row('m', 'nl').focus());
    press('Enter');
    await cmType('a'.repeat(42));
    const count = () => within(row('m', 'nl')).getByTestId('char-count');
    expect(count().textContent).toBe('42 / 60');
    expect(count().className).not.toContain('rose');
    await cmType('a'.repeat(61));
    expect(count().textContent).toBe('61 / 60');
    expect(count().className).toContain('text-rose-600');
    expect(within(row('m', 'nl')).getByTestId('flag-over-length')).toBeTruthy();
  });

  it('ED-4: the next row is editable while the previous one is still saving', async () => {
    let release!: (ok: boolean) => void;
    const slow = vi.fn(
      () =>
        new Promise<boolean>((r) => {
          release = r;
        }),
    );
    setup({ onSave: slow });
    act(() => row('k1', 'nl').focus());
    press('Enter');
    await cmType('Hoi {{name}}');
    await cmKey('Enter');
    expect(row('k1', 'nl').dataset.save).toBe('pending');
    expect(row('k1', 'nl').textContent).toContain('Hoi');
    // Focus moved on to k2/nl; it opens and accepts typing right away.
    press('Enter');
    const view = await cmType('Lang');
    expect(view.state.doc.toString()).toBe('Lang');
    await act(async () => release(true));
    expect(row('k1', 'nl').dataset.save).toBe('saved');
    expect(within(row('k1', 'nl')).getByTestId('save-indicator').textContent).toBe('Opgeslagen');
  });

  it('ED-4: a failed save keeps the text, marks the row and retries with Enter', async () => {
    const onSave = vi.fn(async () => false);
    setup({ onSave });
    act(() => row('k3', 'nl').focus());
    press('Enter');
    await cmType('Oeps!');
    await cmKey('Escape'); // cancel keeps the old value
    press('Enter');
    await cmType('Oeps!!');
    await act(async () => {
      fireEvent.blur((await cmView()).contentDOM);
    });
    const r = row('k3', 'nl');
    expect(r.dataset.save).toBe('failed');
    expect(r.className).toContain('border-l-rose-600');
    expect(r.textContent).toContain('Oeps!!');
    expect(within(r).getByRole('alert').textContent).toContain('druk op Enter');
    onSave.mockImplementation(async () => true);
    act(() => r.focus());
    await act(async () => {
      press('Enter');
    });
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'k3' }),
      'nl',
      'Oeps!!',
      'active',
    );
    expect(row('k3', 'nl').dataset.save).toBe('saved');
  });

  it('ED-4: a thrown save counts as failed; re-editing a failed row with unchanged text retries', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('net');
    });
    setup({ onSave: onSave as any });
    act(() => row('k3', 'nl').focus());
    press('Enter');
    await cmType('X');
    await cmKey('Enter');
    expect(row('k3', 'nl').dataset.save).toBe('failed');
    act(() => row('k3', 'nl').focus());
    press('F2');
    const view = await cmView();
    expect(view.state.doc.toString()).toBe('X');
    await cmKey('Enter');
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('flat list without grouping; collapse shows only the active language on other keys', () => {
    setup({ view: { group: false, collapse: true } });
    expect(screen.queryAllByTestId('namespace-group')).toHaveLength(0);
    const langsOf = (i: number) =>
      within(screen.getAllByTestId('key-block')[i])
        .getAllByTestId('lang-row')
        .map((r) => r.dataset.lang);
    expect(langsOf(0)).toEqual(['en', 'nl']);
    act(() => row('k1', 'nl').focus());
    press('ArrowDown'); // the focused key expands to every visible language
    expect(langsOf(0)).toEqual(['en', 'nl', 'de']);
    expect(document.activeElement).toBe(row('k1', 'de'));
    expect(langsOf(2)).toEqual(['en', 'de']);
  });

  it('marks languages outside the view when showing empty hidden languages', () => {
    setup({ visible: ['nl'], hidden: ['de'], view: { showEmpty: true } });
    const r = row('k2', 'de');
    expect(r.dataset.kind).toBe('outside');
    expect(r.textContent).toContain('buiten weergave');
  });

  it('comfortable density uses roomier rows', () => {
    setup({ view: { density: 'comfortable' } });
    expect(row('k1', 'nl').className).toContain('py-2');
  });

  it('the key column is resizable from the header', () => {
    const { onKeyColumnWidth } = setup();
    const s = screen.getByTestId('splitter-key-column');
    fireEvent.keyDown(s, { key: 'ArrowRight' });
    expect(onKeyColumnWidth).toHaveBeenCalledWith(296);
    expect(screen.getAllByTestId('key-block')[0].style.gridTemplateColumns).toBe('296px 1fr');
  });

  it('5,000 keys × 8 languages: initial render well under 1 s (windowed)', () => {
    virt.win = 40;
    const langs = ['nl', 'de', 'fr', 'es', 'it', 'pt', 'pl'];
    const many: CatalogKey[] = Array.from({ length: 5000 }, (_, i) =>
      key(
        `p${i}`,
        `ns${i % 20}`,
        Object.fromEntries(['en', ...langs].map((l) => [l, `${l} value ${i} {{n}}`])),
      ),
    );
    const t0 = performance.now();
    render(
      <LanguageGrid
        keys={many}
        source="en"
        visible={langs}
        hidden={[]}
        view={DEFAULT_VIEW}
        keyColumnWidth={280}
        onKeyColumnWidth={() => {}}
        hasMore={false}
        loadingMore={false}
        onEndReached={() => {}}
        onSave={async () => true}
      />,
    );
    const ms = performance.now() - t0;
    expect(screen.getAllByTestId('key-block').length).toBeLessThanOrEqual(40);
    expect(ms).toBeLessThan(1000);
  });
});

describe('LanguageGrid approve (BUG-04)', () => {
  const draftKeys = () => [
    key(
      'd1',
      'tickets',
      { en: 'No tickets', nl: 'Geen tickets' },
      { meta: { nl: { contentStatus: 'draft' } } },
    ),
    key('e1', 'tickets', { en: 'Hi', nl: '' }),
  ];

  it('R approves a non-empty draft row', async () => {
    const onReview = vi.fn(async () => true);
    setup({ onReview, keys: draftKeys() });
    act(() => row('d1', 'nl').focus());
    expect(row('d1', 'nl').dataset.status).toBe('draft');
    await act(async () => {
      press('R');
    });
    expect(onReview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'd1' }),
      'nl',
      'approve',
      'Geen tickets',
    );
  });

  it('R still refuses an empty row', async () => {
    const onReview = vi.fn(async () => true);
    setup({ onReview, keys: draftKeys() });
    act(() => row('e1', 'nl').focus());
    await act(async () => {
      press('R');
    });
    expect(onReview).not.toHaveBeenCalled();
  });
});
