// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/catalog-editor', () => ({ CatalogEditor: () => null }));
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import { EditorShell } from './editor-shell';

const CATALOG = {
  project: { id: 'p1', name: 'My App', referenceLng: 'en' },
  languages: ['en', 'nl', 'de', 'fr'].map((code) => ({
    code,
    name: code,
    isSource: code === 'en',
  })),
  namespaces: [
    {
      name: 'common',
      keys: [{ id: 'k1', identifier: 'hello', translations: { en: 'Hello', nl: 'Hallo', de: '' } }],
    },
  ],
  namespaceSummary: [{ name: 'common', keyCount: 1 }],
  page: { limit: 100, nextCursor: null, total: 1 },
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(CATALOG), { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount() {
  const utils = render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
  return utils;
}

const cellLangs = () => [
  ...new Set(screen.getAllByTestId('lang-row').map((c) => c.getAttribute('data-lang'))),
];

function openView() {
  fireEvent.click(screen.getByTestId('view-button'));
  return within(screen.getByTestId('view-settings'));
}

describe('Weergave (ED-5)', () => {
  it('defaults: source + all project languages, source first', async () => {
    await mount();
    expect(cellLangs()).toEqual(['en', 'nl', 'de', 'fr']);
  });

  it('reload restores the last settings for that project', async () => {
    const { unmount } = await mount();
    const pop = openView();
    fireEvent.click(pop.getByTestId('view-meta'));
    fireEvent.click(pop.getByTestId('view-density-comfortable'));
    fireEvent.click(pop.getByTestId('view-enter-nextRow'));
    expect(window.location.search).toContain('density=comfortable');
    expect(window.location.search).toContain('meta=0');
    expect(window.location.search).toContain('enter=nextRow');
    unmount();
    window.history.replaceState(null, '', '/projects/p1');
    await mount();
    const again = openView();
    expect((again.getByTestId('view-meta') as HTMLInputElement).checked).toBe(false);
    expect((again.getByTestId('view-density-comfortable') as HTMLInputElement).checked).toBe(true);
    expect((again.getByTestId('view-enter-nextRow') as HTMLInputElement).checked).toBe(true);
    // Another project does not inherit it.
    expect(window.localStorage.getItem('lexisync.editorV2.view:u1:p2')).toBeNull();
  });

  it('opening a URL with langs, showEmpty, density, meta, collapse and enter applies them', async () => {
    window.localStorage.setItem(
      'lexisync.editorV2.view:u1:p1',
      JSON.stringify({ density: 'compact', meta: true }),
    );
    window.history.replaceState(
      null,
      '',
      '/projects/p1?langs=de,nl&showEmpty=1&density=comfortable&meta=0&collapse=1&enter=nextRow',
    );
    await mount();
    // collapse=1: an unfocused key shows the source plus the first visible language.
    expect(cellLangs()).toEqual(['en', 'de']);
    const pop = openView();
    expect(pop.getAllByTestId('view-lang-row').map((r) => r.dataset.lang)).toEqual([
      'de',
      'nl',
      'fr',
    ]);
    expect((pop.getByTestId('view-showEmpty') as HTMLInputElement).checked).toBe(true);
    expect((pop.getByTestId('view-density-comfortable') as HTMLInputElement).checked).toBe(true);
    expect((pop.getByTestId('view-meta') as HTMLInputElement).checked).toBe(false);
    expect((pop.getByTestId('view-collapse') as HTMLInputElement).checked).toBe(true);
    expect((pop.getByTestId('view-enter-nextRow') as HTMLInputElement).checked).toBe(true);
  });

  it('hiding de removes de; the source stays first whatever the order', async () => {
    await mount();
    const pop = openView();
    const de = pop.getAllByTestId('view-lang-row').find((r) => r.dataset.lang === 'de')!;
    fireEvent.click(within(de).getByTestId('view-lang-toggle'));
    expect(cellLangs()).toEqual(['en', 'nl', 'fr']);
    // Move fr to the top of the targets with Alt+ArrowUp (twice): source still first.
    const fr = pop.getAllByTestId('view-lang-row').find((r) => r.dataset.lang === 'fr')!;
    fireEvent.keyDown(fr, { key: 'ArrowUp', altKey: true });
    expect(cellLangs()).toEqual(['en', 'fr', 'nl']);
    fireEvent.click(within(fr).getByRole('button', { name: 'fr omhoog' }));
    expect(cellLangs()).toEqual(['en', 'fr', 'nl']);
    fireEvent.click(within(fr).getByRole('button', { name: 'fr omlaag' }));
    expect(cellLangs()).toEqual(['en', 'nl', 'fr']);
    // Plain arrows or hidden rows do nothing.
    fireEvent.keyDown(fr, { key: 'ArrowUp' });
    const hiddenDe = pop.getAllByTestId('view-lang-row').find((r) => r.dataset.lang === 'de')!;
    fireEvent.keyDown(hiddenDe, { key: 'ArrowUp', altKey: true });
    expect(cellLangs()).toEqual(['en', 'nl', 'fr']);
    expect(window.location.search).toContain('langs=nl%2Cfr');
  });

  it('drag and drop reorders visible languages', async () => {
    await mount();
    const pop = openView();
    const rows = () => pop.getAllByTestId('view-lang-row');
    const fr = rows().find((r) => r.dataset.lang === 'fr')!;
    const nl = rows().find((r) => r.dataset.lang === 'nl')!;
    fireEvent.dragStart(fr);
    fireEvent.dragOver(nl);
    fireEvent.drop(nl);
    expect(cellLangs()).toEqual(['en', 'fr', 'nl', 'de']);
    fireEvent.drop(nl); // no active drag: no-op
    expect(cellLangs()).toEqual(['en', 'fr', 'nl', 'de']);
  });

  it('toggles the source row off and back on', async () => {
    await mount();
    const pop = openView();
    fireEvent.click(pop.getByTestId('view-showSource'));
    expect(cellLangs()).toEqual(['nl', 'de', 'fr']);
    fireEvent.click(pop.getByTestId('view-showSource'));
    expect(cellLangs()[0]).toBe('en');
  });

  it('preset Source + nl from the popover leaves en + nl and a shareable URL', async () => {
    await mount();
    const pop = openView();
    fireEvent.change(pop.getByTestId('preset-lang'), { target: { value: 'nl' } });
    fireEvent.click(pop.getByTestId('preset-apply'));
    expect(cellLangs()).toEqual(['en', 'nl']);
    expect(new URLSearchParams(window.location.search).get('langs')).toBe('nl');
  });

  it('shortcut 1 opens the language picker and applies the preset', async () => {
    await mount();
    fireEvent.keyDown(document.body, { key: '1' });
    const picker = within(screen.getByTestId('preset-picker'));
    fireEvent.click(picker.getByRole('button', { name: /^de/ }));
    expect(cellLangs()).toEqual(['en', 'de']);
    expect(screen.queryByTestId('preset-picker')).toBeNull();
    // Escape closes the picker without changes.
    fireEvent.keyDown(document.body, { key: '1' });
    fireEvent.keyDown(screen.getByTestId('preset-picker'), { key: 'Escape' });
    expect(screen.queryByTestId('preset-picker')).toBeNull();
  });

  it('shortcut 1 is ignored while typing, with Alt, and when single keys are off', async () => {
    await mount();
    fireEvent.keyDown(screen.getByTestId('editor-v2-search'), { key: '1' });
    fireEvent.keyDown(document.body, { key: '1', altKey: true });
    expect(screen.queryByTestId('preset-picker')).toBeNull();
    const pop = openView();
    fireEvent.click(pop.getByTestId('view-singleKeys'));
    fireEvent.keyDown(screen.getByTestId('view-settings'), { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: '1' });
    expect(screen.queryByTestId('preset-picker')).toBeNull();
  });

  it('with a single target language, 1 applies the preset directly', async () => {
    (fetch as any).mockImplementation(
      async () =>
        new Response(JSON.stringify({ ...CATALOG, languages: CATALOG.languages.slice(0, 2) }), {
          status: 200,
        }),
    );
    await mount();
    fireEvent.keyDown(document.body, { key: '1' });
    expect(screen.queryByTestId('preset-picker')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('langs')).toBe('nl');
  });

  it('Cmd/Ctrl+, toggles the popover; Escape closes it', async () => {
    await mount();
    fireEvent.keyDown(window, { key: ',', ctrlKey: true });
    expect(screen.getByTestId('view-settings')).toBeTruthy();
    fireEvent.keyDown(window, { key: ',', metaKey: true });
    expect(screen.queryByTestId('view-settings')).toBeNull();
    fireEvent.keyDown(window, { key: ',', ctrlKey: true });
    fireEvent.keyDown(screen.getByTestId('view-settings'), { key: 'Escape' });
    expect(screen.queryByTestId('view-settings')).toBeNull();
  });

  it('group by namespace off renders a flat list', async () => {
    await mount();
    expect(screen.getAllByTestId('namespace-group')).toHaveLength(1);
    const pop = openView();
    fireEvent.click(pop.getByTestId('view-group'));
    expect(screen.queryAllByTestId('namespace-group')).toHaveLength(0);
    expect(window.location.search).toContain('group=0');
  });
});
