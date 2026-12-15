// @vitest-environment jsdom
/** ED-14: plural groups as one key block with CLDR tabs per language row. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import axe from 'axe-core';
import { usePaletteActions } from '@/components/palette-registry';
import { cmKey, cmType, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'pl', 'ja'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        { id: 'k1', identifier: 'files_few', translations: { pl: '{{count}} pliki' } },
        {
          id: 'k2',
          identifier: 'files_one',
          translations: { en: '{{count}} file', pl: '{{count}} plik', ja: '' },
        },
        {
          id: 'k3',
          identifier: 'files_other',
          translations: { en: '{{count}} files', pl: '{{count}} pliku', ja: '{{count}} ファイル' },
        },
        { id: 'k4', identifier: 'title', translations: { en: 'Title', pl: 'Tytuł' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 4 }],
  page: { limit: 100, nextCursor: null, total: 4 },
};

let patches: any[] = [];
let bulk: any[] = [];
let catalogGets = 0;
let patchStatus = 200;
beforeEach(() => {
  patches = [];
  bulk = [];
  catalogGets = 0;
  patchStatus = 200;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        patches.push(body);
        if (patchStatus !== 200) return new Response('{}', { status: patchStatus });
        return new Response(
          JSON.stringify({
            keyId: `new-${body.identifier}`,
            currentRevisionId: 'r1',
            changed: true,
          }),
        );
      }
      if (u.includes('/bulk')) {
        bulk.push(JSON.parse(String(init!.body)));
        return new Response(JSON.stringify({ done: 3, skipped: 0, pairs: [] }));
      }
      if (u.includes('/assist?')) return new Response(JSON.stringify({ suggestions: [] }));
      if (u.startsWith('/api/catalog/status')) return new Response('{}');
      if (u.startsWith('/api/intelligence')) return new Response('{}');
      catalogGets++;
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Palette() {
  const actions = usePaletteActions();
  return (
    <div>
      {actions.map((a) => (
        <button key={a.id} type="button" data-testid={a.id} onClick={a.run}>
          {a.label}
        </button>
      ))}
    </div>
  );
}

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
const at = (el: HTMLElement) => act(() => el.focus());
const tabs = (el: HTMLElement) =>
  within(el)
    .getAllByRole('tab')
    .map((t) => t.getAttribute('data-category'));
const activeTab = (el: HTMLElement) =>
  within(el).getByRole('tab', { selected: true }).getAttribute('data-category');
const G = 'pl:a:files';

async function mount() {
  render(
    <>
      <Palette />
      <EditorShell projectId="p1" userId="u1" />
    </>,
  );
  await screen.findByTestId('language-grid');
}

describe('ED-14 plurals', () => {
  it('one key block with a plural badge; tabs per CLDR category of the row language', async () => {
    await mount();
    const blocks = screen.getAllByTestId('key-block');
    expect(blocks.map((b) => b.getAttribute('data-key-id'))).toEqual([G, 'k4']);
    expect(within(blocks[0]).getByTestId('key-identifier').textContent).toBe('files');
    expect(within(blocks[0]).getByTestId('plural-badge').textContent).toBe('meervoud');
    expect(within(blocks[1]).queryByTestId('plural-badge')).toBeNull();
    expect(tabs(row(G, 'pl'))).toEqual(['one', 'few', 'many', 'other']);
    expect(tabs(row(G, 'en'))).toEqual(['one', 'other']);
    expect(tabs(row(G, 'ja'))).toEqual(['other']);
    expect(within(row(G, 'ja')).getByTestId('row-value').textContent).toBe('{{count}} ファイル');
    // Polish needs `many`; English and Japanese already have every CLDR form.
    expect(within(row(G, 'pl')).getByTestId('missing-plural').textContent).toBe('Ontbreekt: many');
    expect(row(G, 'pl').getAttribute('aria-label')).toContain('Ontbreekt: many');
    expect(within(row(G, 'en')).queryByTestId('missing-plural')).toBeNull();
    expect(within(row(G, 'ja')).queryByTestId('missing-plural')).toBeNull();
    expect(screen.getByTestId('plural-gap-count').textContent).toBe('1 ontbrekende meervoudsvorm');
    // Missing required form is marked; no extra rows for forms.
    const many = within(row(G, 'pl')).getByText('many');
    expect(many.getAttribute('data-filled')).toBe('false');
    expect(within(blocks[0]).getAllByTestId('lang-row')).toHaveLength(3);
    expect(within(row('k4', 'pl')).queryByTestId('plural-tabs')).toBeNull();
  });

  it('the missing-plural badge passes axe (WCAG A/AA)', async () => {
    await mount();
    const badge = within(row(G, 'pl')).getByTestId('missing-plural');
    expect(badge.textContent).toBe('Ontbreekt: many');
    expect(badge.getAttribute('title')).toBe(
      'Deze taal heeft deze CLDR-meervoudsvorm nodig. i18next gebruikt _other als die ontbreekt.',
    );
    const r = await axe.run(document.body, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
      // Colour contrast needs real layout; the browser pass checks it.
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(
      r.violations.map((v) => `${v.id} (${v.impact}) ${v.nodes[0]?.target.join(' ')}`),
    ).toEqual([]);
  });

  it('click a tab shows that form; the preview fills {{count}} for 0, 1, 2, 5, 21', async () => {
    await mount();
    at(row(G, 'pl'));
    fireEvent.click(within(row(G, 'pl')).getByText('few'));
    expect(activeTab(row(G, 'pl'))).toBe('few');
    expect(within(row(G, 'pl')).getByTestId('row-value').textContent).toBe('{{count}} pliki');
    expect(within(row(G, 'pl')).getByTestId('plural-preview').textContent).toBe(
      'Voorbeeld: 0: — · 1: 1 plik · 2: 2 pliki · 5: — · 21: —',
    );
    // The source row compares with its own form for the same category (else other).
    expect(screen.getByTestId('grid-announcer').textContent).toBe('pl: vorm few');
  });

  it('saving a missing form creates the suffixed key', async () => {
    await mount();
    at(row(G, 'pl'));
    fireEvent.click(within(row(G, 'pl')).getByText('many'));
    fireEvent.doubleClick(row(G, 'pl'));
    await cmType('{{count}} plików');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({
      namespace: 'a',
      identifier: 'files_many',
      languageCode: 'pl',
      value: '{{count}} plików',
    });
    await waitFor(() =>
      expect(within(row(G, 'pl')).getByText('many').getAttribute('data-filled')).toBe('true'),
    );
    expect(within(row(G, 'pl')).queryByTestId('missing-plural')).toBeNull();
    expect(screen.queryByTestId('plural-gap-count')).toBeNull();
    expect(within(row(G, 'pl')).getByTestId('row-value').textContent).toBe('{{count}} plików');
    // Switching tabs after the save shows the other form again.
    fireEvent.click(within(row(G, 'pl')).getByText('one'));
    expect(within(row(G, 'pl')).getByTestId('row-value').textContent).toBe('{{count}} plik');
  });

  it('editing an existing form saves that key', async () => {
    await mount();
    at(row(G, 'pl'));
    fireEvent.doubleClick(row(G, 'pl'));
    await cmType('!');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ identifier: 'files_one', languageCode: 'pl' });
    expect(patches[0].value.endsWith('!')).toBe(true);
  });

  it('bulk on a group row acts on every existing form', async () => {
    await mount();
    at(row(G, 'pl'));
    fireEvent.keyDown(row(G, 'pl'), { key: ' ' });
    fireEvent.click(await screen.findByText('Goedkeuren'));
    await waitFor(() => expect(bulk).toHaveLength(1));
    expect(bulk[0].pairs).toEqual([
      { keyId: 'k1', lang: 'pl' },
      { keyId: 'k2', lang: 'pl' },
      { keyId: 'k3', lang: 'pl' },
    ]);
  });

  it('Maak meervoud turns a plain key into _one/_other without overwriting', async () => {
    await mount();
    at(row(G, 'en'));
    fireEvent.click(screen.getByTestId('editor-v2:plural.make'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-statusbar').textContent).toContain(
        'Kies eerst een gewone key',
      ),
    );
    at(row('k4', 'pl'));
    const before = catalogGets;
    fireEvent.click(screen.getByTestId('editor-v2:plural.make'));
    await waitFor(() => expect(catalogGets).toBe(before + 1));
    expect(patches.map((p) => [p.identifier, p.languageCode, p.value, p.baseRevisionId])).toEqual([
      ['title_other', 'en', 'Title', null],
      ['title_one', 'en', 'Title', null],
      ['title_other', 'pl', 'Tytuł', null],
    ]);
    expect(screen.getByTestId('editor-statusbar').textContent).toContain(
      'Meervoud gemaakt: title_one / title_other.',
    );
    patchStatus = 409;
    fireEvent.click(screen.getByTestId('editor-v2:plural.make'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-statusbar').textContent).toContain('bestaat al'),
    );
    patchStatus = 500;
    fireEvent.click(screen.getByTestId('editor-v2:plural.make'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-statusbar').textContent).toContain(
        'Meervoud maken mislukt.',
      ),
    );
  });
});
