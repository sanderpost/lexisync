// @vitest-environment jsdom
/**
 * ED-3: every shortcut in the registry works without a mouse. The table
 * below must cover exactly the registry ids (checked first), so a new
 * shortcut without a test fails the suite.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHORTCUTS, type ShortcutId } from '@/lib/editor-v2/shortcuts';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => window.location.pathname,
}));
vi.mock('react-i18next', async () =>
  (await import('@/lib/editor-v2/test/i18n')).reactI18nextMock(() => 'nl'),
);
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import { CommandPalette } from '@/components/command-palette';
import { cmKey, cmType, cmView, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'nl', 'de'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        { id: 'k1', identifier: 'one', translations: { en: 'One {{n}}', nl: 'Een', de: 'Eins' } },
        {
          id: 'k2',
          identifier: 'two',
          translations: { en: 'Two', nl: 'Twee' },
          meta: { nl: { reviewStatus: 'approved' } },
        },
      ],
    },
    {
      name: 'b',
      keys: [
        { id: 'k3', identifier: 'three', translations: { en: 'Three', nl: 'Drie', de: 'Drei' } },
      ],
    },
  ],
  namespaceSummary: [
    { name: 'a', keyCount: 2 },
    { name: 'b', keyCount: 1 },
  ],
  page: { limit: 100, nextCursor: null, total: 3 },
};

let patches: any[] = [];
let posts: any[] = [];
let aiPosts: any[] = [];
beforeEach(() => {
  aiPosts = [];
  patches = [];
  posts = [];
  window.localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patches.push(JSON.parse(String(init.body)));
        return new Response('{}', { status: 200 });
      }
      if (init?.method === 'POST' && String(url).endsWith('/assist/ai')) {
        aiPosts.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({
            suggestion: {
              kind: 'ai',
              text: 'AI tekst',
              score: 0,
              label: 'AI',
              pick: { kind: 'ai', model: 'm' },
            },
          }),
        );
      }
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return new Response('{}', { status: 200 });
      }
      if (String(url).includes('/assist?')) {
        const lng = new URL(String(url), 'http://x').searchParams.get('lng');
        return new Response(
          JSON.stringify({
            keyId: 'k',
            lng,
            source: '',
            fuzzyAvailable: true,
            aiEnabled: true,
            glossary: [],
            suggestions: [
              {
                n: 1,
                kind: 'tm',
                text: 'TM tekst',
                score: 100,
                label: 'TM 100%',
                pick: { kind: 'tm', entryId: 'e1', match: 'exact', score: 100 },
              },
              {
                n: 2,
                kind: 'tm',
                text: 'Bijna',
                score: 80,
                label: 'TM 80%',
                pick: { kind: 'tm', entryId: 'e2', match: 'fuzzy', score: 80 },
              },
            ],
          }).replace(
            '"keyId":"k"',
            `"keyId":"${new URL(String(url), 'http://x').searchParams.get('keyId')}"`,
          ),
        );
      }
      if (String(url).includes('select=pairs')) {
        const keys = CATALOG.namespaces.flatMap((n) =>
          n.keys.map((k) => ({
            id: k.id,
            filled: Object.keys(k.translations).filter((l) => (k.translations as any)[l]),
          })),
        );
        return new Response(JSON.stringify({ total: keys.length, truncated: false, keys }));
      }
      return new Response(JSON.stringify(CATALOG), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount(url = '/projects/p1') {
  window.history.replaceState(null, '', url);
  render(
    <>
      <CommandPalette />
      <EditorShell projectId="p1" userId="u1" />
    </>,
  );
  await screen.findByTestId('language-grid');
}
/** ED-14: mount with an extra plural group (namespace c) for one scenario. */
async function withPlural(run: () => Promise<void>) {
  const ns = {
    name: 'c',
    keys: [
      {
        id: 'k8',
        identifier: 'files_one',
        translations: { en: '{{count}} file', nl: '{{count}} bestand' },
      },
      {
        id: 'k9',
        identifier: 'files_other',
        translations: { en: '{{count}} files', nl: '{{count}} bestanden' },
      },
    ],
  };
  (CATALOG.namespaces as any[]).push(ns);
  try {
    await run();
  } finally {
    (CATALOG.namespaces as any[]).pop();
  }
}
const activeTab = (el: HTMLElement) =>
  within(el).getByRole('tab', { selected: true }).getAttribute('data-category');

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
const group = (n: string) => document.querySelector<HTMLElement>(`[data-row-id="g:${n}"]`)!;
const at = (el: HTMLElement) => act(() => el.focus());
const key = (k: string, init: Record<string, unknown> = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init });
const active = () => document.activeElement as HTMLElement;
const announced = () => screen.getByTestId('grid-announcer').textContent;

const SCENARIOS: Record<ShortcutId, () => Promise<void>> = {
  'nav.down': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('ArrowDown');
    expect(active()).toBe(row('k1', 'de'));
  },
  'nav.up': async () => {
    await mount();
    at(row('k2', 'en'));
    key('ArrowUp');
    expect(active()).toBe(row('k1', 'de'));
  },
  'nav.sameLangNext': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('ArrowDown', { altKey: true }); // skips k1/de and k2/en
    expect(active()).toBe(row('k2', 'nl'));
    key('ArrowDown', { altKey: true }); // skips the group row
    expect(active()).toBe(row('k3', 'nl'));
  },
  'nav.sameLangPrev': async () => {
    // de is hidden; show-empty gives k2 (no de value) an "outside" de row, k1 has none.
    await mount('/projects/p1?langs=nl&showEmpty=1');
    at(row('k2', 'de')); // outside row (empty, hidden language)
    key('ArrowUp', { altKey: true }); // k1 does not show de
    expect(active()).toBe(row('k1', 'en'));
    expect(screen.getByTestId('grid-announcer').textContent).toContain('de staat niet in deze key');
    key('ArrowUp', { altKey: true }); // nothing before k1
    expect(active()).toBe(row('k1', 'en'));
  },
  'nav.nextKey': async () => {
    await mount();
    at(row('k1', 'de'));
    key('ArrowDown', { ctrlKey: true }); // keeps the language
    expect(active()).toBe(row('k2', 'de'));
    key(']'); // crosses the group row
    expect(active()).toBe(row('k3', 'de'));
  },
  'nav.prevKey': async () => {
    await mount();
    at(row('k3', 'nl'));
    key('ArrowUp', { metaKey: true });
    expect(active()).toBe(row('k2', 'nl'));
    key('[');
    expect(active()).toBe(row('k1', 'nl'));
  },
  'nav.pageDown': async () => {
    await mount();
    at(group('a'));
    key('PageDown'); // ten stops, across the group row
    expect(active()).toBe(row('k3', 'de'));
  },
  'nav.pageUp': async () => {
    await mount();
    at(row('k3', 'de'));
    key('PageUp');
    expect(active()).toBe(group('a'));
  },
  'nav.first': async () => {
    await mount();
    at(row('k3', 'de'));
    key('Home', { ctrlKey: true });
    expect(active()).toBe(group('a'));
  },
  'nav.last': async () => {
    await mount();
    at(group('a'));
    key('End', { metaKey: true });
    expect(active()).toBe(row('k3', 'de'));
  },
  'group.collapse': async () => {
    await mount();
    at(group('a'));
    key('ArrowLeft');
    expect(group('a').querySelector('button')!.getAttribute('aria-expanded')).toBe('false');
    expect(row('k1', 'en')).toBeNull();
  },
  'group.expand': async () => {
    await mount();
    at(group('a'));
    key('ArrowLeft');
    key('ArrowRight');
    expect(row('k1', 'en')).toBeTruthy();
    // Enter and Space toggle too; arrows on a cell do nothing.
    key('Enter');
    key(' ');
    expect(group('a').querySelector('button')!.getAttribute('aria-expanded')).toBe('true');
    at(row('k1', 'en'));
    key('ArrowLeft');
    expect(active()).toBe(row('k1', 'en'));
  },
  'edit.start': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('F2');
    await cmView();
    await cmKey('Escape');
    key('Enter');
    expect(await cmView()).toBeTruthy();
  },
  'edit.save': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('Enter');
    await cmType('Een!');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({
      identifier: 'one',
      languageCode: 'nl',
      value: 'Een!',
      contentStatus: 'active',
    });
    expect(active()).toBe(row('k2', 'nl')); // default: same language, next key
  },
  'edit.saveDraft': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('Enter');
    await cmKey('Enter', { altKey: true }); // unchanged text, new status
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ value: 'Een', contentStatus: 'draft' });
    await waitFor(() => expect(row('k1', 'nl').dataset.status).toBe('draft'));
    // Enter on the draft makes it active again.
    at(row('k1', 'nl'));
    key('Enter');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({ value: 'Een', contentStatus: 'active' });
  },
  'edit.newline': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('Enter');
    const view = await cmKey('Enter', { shiftKey: true });
    expect(view.state.doc.toString()).toBe('Een\n');
  },
  'edit.cancel': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('Enter');
    await cmType('weg');
    await cmKey('Escape');
    expect(screen.queryByTestId('cm-editor')).toBeNull();
    expect(row('k1', 'nl').textContent).toContain('Een');
    expect(patches).toHaveLength(0);
  },
  'edit.insertPlaceholder': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('Enter');
    await cmType('Een ');
    const view = await cmKey('!', { altKey: true, shiftKey: true, code: 'Digit1' });
    expect(view.state.doc.toString()).toBe('Een {{n}}');
  },
  'nav.nextAttention': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('n'); // k2 nl is reviewed: skipped
    expect(active()).toBe(row('k3', 'nl'));
    key('n');
    expect(active()).toBe(row('k3', 'nl'));
    expect(announced()).toContain('Niets meer dat aandacht nodig heeft in nl');
    at(group('a'));
    key('n');
    expect(active()).toBe(group('a'));
  },
  'nav.prevAttention': async () => {
    await mount();
    at(row('k3', 'nl'));
    key('p');
    expect(active()).toBe(row('k1', 'nl'));
    at(row('k3', 'nl'));
    key('N', { shiftKey: true });
    expect(active()).toBe(row('k1', 'nl'));
  },
  'assist.accept': async () => {
    await mount();
    at(row('k3', 'nl'));
    // Alt+n follows the open panel tab (ED-16): Assist → suggestion n.
    fireEvent.click(screen.getByRole('tab', { name: 'Assist' }));
    await act(() => new Promise((r) => setTimeout(r, 200)));
    // Grid mode: opens the editor with suggestion 1; not saved yet.
    key('1', { altKey: true, code: 'Digit1' });
    const view = await cmView();
    expect(view.state.doc.toString()).toBe('TM tekst');
    expect(patches).toHaveLength(0);
    // Edit mode: Alt+2 replaces the text; Alt+9 has no suggestion.
    await cmKey('2', { altKey: true, code: 'Digit2' });
    expect(view.state.doc.toString()).toBe('Bijna');
    await cmKey('9', { altKey: true, code: 'Digit9' });
    expect(screen.getByTestId('editor-statusbar').textContent).toContain('Geen voorstel 9.');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({
      value: 'Bijna',
      assist: { kind: 'tm', entryId: 'e2', match: 'fuzzy', score: 80, text: 'Bijna' },
    });
  },
  'assist.ai': async () => {
    await mount();
    at(row('k3', 'nl'));
    await act(() => new Promise((r) => setTimeout(r, 200)));
    key('a');
    await waitFor(() =>
      expect(screen.getByTestId('editor-statusbar').textContent).toContain(
        'AI-voorstel staat in Assist als 3 (Alt+3).',
      ),
    );
    expect(aiPosts).toEqual([{ keyId: 'k3', lng: 'nl' }]);
    expect(patches).toHaveLength(0);
    key('3', { altKey: true, code: 'Digit3' });
    const view = await cmView();
    expect(view.state.doc.toString()).toBe('AI tekst');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0].assist).toEqual({ kind: 'ai', model: 'm', text: 'AI tekst' });
  },
  'assist.aiEdit': async () => {
    await mount();
    at(row('k3', 'nl'));
    await act(() => new Promise((r) => setTimeout(r, 200)));
    key('Enter');
    await cmView();
    await cmKey('g', { metaKey: true });
    await waitFor(() => expect(aiPosts).toEqual([{ keyId: 'k3', lng: 'nl' }]));
    await cmKey('3', { altKey: true, code: 'Digit3' });
    expect((await cmView()).state.doc.toString()).toBe('AI tekst');
  },
  'glossary.quickAdd': async () => {
    await mount();
    at(row('k3', 'nl'));
    key('G', { metaKey: true, shiftKey: true });
    expect(announced()).toBe('Selecteer eerst een woord in de brontekst (Cmd/Ctrl+Shift+G).');
    const text = within(row('k3', 'en')).getByTestId('row-value');
    act(() => {
      const range = document.createRange();
      range.selectNodeContents(text);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    });
    key('G', { metaKey: true, shiftKey: true });
    const dialog = await screen.findByTestId('glossary-quick-add');
    expect(dialog.textContent).toContain('Glossaryterm toevoegen: "Three"');
    expect((within(dialog).getByTestId('glossary-lang') as HTMLSelectElement).value).toBe('nl');
    fireEvent.change(within(dialog).getByTestId('glossary-target'), { target: { value: 'Drie' } });
    fireEvent.submit(dialog);
    await waitFor(() => expect(screen.queryByTestId('glossary-quick-add')).toBeNull());
    expect(posts).toEqual([
      {
        projectId: 'p1',
        action: 'upsert_glossary_term',
        enabled: true,
        sourceTerm: 'Three',
        targetTerm: 'Drie',
        kind: 'required',
        languageCode: 'nl',
        caseSensitive: false,
      },
    ]);
    expect(screen.getByTestId('editor-statusbar').textContent).toContain(
      'Glossaryterm "Three" toegevoegd.',
    );
  },
  'plural.next': () =>
    withPlural(async () => {
      await mount();
      at(row('k1', 'nl'));
      key('ArrowRight', { altKey: true });
      expect(announced()).toBe('Deze key heeft geen meervoudsvormen of varianten.');
      const r = () => row('pl:c:files', 'nl');
      at(r());
      expect(activeTab(r())).toBe('one');
      expect(within(r()).getByTestId('row-value').textContent).toBe('{{count}} bestand');
      key('ArrowRight', { altKey: true });
      await waitFor(() => expect(activeTab(r())).toBe('other'));
      expect(within(r()).getByTestId('row-value').textContent).toBe('{{count}} bestanden');
      expect(announced()).toBe('nl: vorm other');
      // A plural group is one key block; tabs add no rows.
      expect(
        document.querySelectorAll('[data-key-id="pl:c:files"] [data-testid="lang-row"]'),
      ).toHaveLength(3);
    }),
  'plural.prev': () =>
    withPlural(async () => {
      await mount();
      const r = () => row('pl:c:files', 'en');
      at(r());
      key('ArrowLeft', { altKey: true });
      await waitFor(() => expect(activeTab(r())).toBe('other'));
      key('ArrowLeft', { altKey: true });
      await waitFor(() => expect(activeTab(r())).toBe('one'));
    }),
  'select.toggle': async () => {
    await mount();
    at(row('k1', 'nl'));
    key(' ');
    expect(row('k1', 'nl').dataset.selected).toBe('true');
    expect(screen.getByTestId('selection-count').textContent).toBe('1 geselecteerd');
    expect(screen.getByTestId('bulk-count').textContent).toBe('1 vertaling geselecteerd (1 key)');
    key(' ');
    expect(row('k1', 'nl').dataset.selected).toBeUndefined();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    at(row('k1', 'en'));
    key(' ');
    expect(announced()).toBe('De bronrij is niet te selecteren.');
    // Space on a group row still folds the group.
    at(group('a'));
    key(' ');
    expect(row('k1', 'nl')).toBeNull();
  },
  'select.extendDown': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('ArrowDown', { shiftKey: true });
    key('ArrowDown', { shiftKey: true });
    key('ArrowDown', { shiftKey: true });
    // Crosses the key boundary; the source row of k2 is skipped.
    expect(active()).toBe(row('k2', 'nl'));
    expect(
      [...document.querySelectorAll<HTMLElement>('[data-selected="true"]')].map(
        (el) => el.dataset.rowId,
      ),
    ).toEqual(['c:k1:nl', 'c:k1:de', 'c:k2:nl']);
  },
  'select.extendUp': async () => {
    await mount();
    at(row('k2', 'nl'));
    key('ArrowUp', { shiftKey: true });
    key('ArrowUp', { shiftKey: true });
    expect(active()).toBe(row('k1', 'de'));
    expect(screen.getByTestId('bulk-count').textContent).toBe(
      '2 vertalingen geselecteerd (2 keys)',
    );
  },
  'select.all': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('a', { ctrlKey: true });
    await waitFor(() =>
      expect(screen.getByTestId('bulk-count').textContent).toBe(
        '6 vertalingen geselecteerd (3 keys)',
      ),
    );
    expect(screen.getByTestId('editor-statusbar').textContent).toContain(
      '6 taalrijen geselecteerd uit 3 keys.',
    );
  },
  'edit.undo': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('z', { ctrlKey: true });
    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toBe('Niets om ongedaan te maken'),
    );
    key('Enter');
    await cmType('Een!');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('toast-undo')).toBeTruthy());
    at(row('k1', 'nl'));
    key('z', { metaKey: true });
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({ identifier: 'one', languageCode: 'nl', value: 'Een' });
    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toBe('Wijziging ongedaan gemaakt'),
    );
    await waitFor(() =>
      expect(within(row('k1', 'nl')).getByTestId('row-value').textContent).toBe('Een'),
    );
  },
  'review.approve': async () => {
    await mount();
    // k1 nl drops the {{n}} placeholder: an error blocks approving.
    at(row('k1', 'nl'));
    key('r');
    await waitFor(() => expect(announced()).toContain('Niet goedgekeurd'));
    expect(posts).toEqual([]);
    at(row('k1', 'en'));
    key('r');
    await waitFor(() => expect(announced()).toBe('De brontaal hoeft niet gereviewd te worden.'));
    at(row('k3', 'nl'));
    key('r');
    await waitFor(() => expect(announced()).toBe('Goedgekeurd'));
    expect(posts).toEqual([
      {
        projectId: 'p1',
        op: 'review',
        action: 'edit_and_approve',
        keyId: 'k3',
        languageCode: 'nl',
        value: 'Drie',
      },
    ]);
    // Now reviewed: N from k1 finds nothing after it.
    at(row('k1', 'nl'));
    key('n');
    expect(announced()).toContain('Niets meer');
  },
  'review.reject': async () => {
    await mount();
    at(row('k1', 'en'));
    key('x');
    await waitFor(() => expect(announced()).toBe('De brontaal hoeft niet gereviewd te worden.'));
    at(row('k3', 'nl'));
    key('x');
    const input = await screen.findByTestId('reject-reason-input');
    const submit = screen.getByTestId('reject-reason-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'Verkeerde term' } });
    fireEvent.click(submit);
    await waitFor(() => expect(announced()).toBe('Afgekeurd'));
    expect(posts.at(-1)).toMatchObject({
      op: 'review',
      action: 'reject',
      keyId: 'k3',
      languageCode: 'nl',
      reason: 'Verkeerde term',
    });
    expect(screen.queryByTestId('reject-reason')).toBeNull();
  },
  'review.reopen': async () => {
    await mount();
    at(row('k2', 'nl'));
    key('u');
    await waitFor(() => expect(announced()).toBe('Opnieuw geopend voor review'));
    expect(posts[0]).toMatchObject({ action: 'reopen', keyId: 'k2', languageCode: 'nl' });
    expect(posts[0].value).toBeUndefined();
  },
  'meta.description': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('e');
    await waitFor(() => expect(active()).toBe(screen.getByTestId('ctx-description')));
    // Also from a collapsed panel.
    at(row('k1', 'nl'));
    key('.', { ctrlKey: true });
    expect(screen.queryByTestId('editor-v2-panel')).toBeNull();
    key('e');
    await waitFor(() => expect(active()).toBe(screen.getByTestId('ctx-description')));
  },
  'view.toggleSidebar': async () => {
    await mount();
    key('b', { metaKey: true });
    expect(screen.queryByTestId('editor-v2-sidebar')).toBeNull();
    key('b', { ctrlKey: true });
    expect(screen.getByTestId('editor-v2-sidebar')).toBeTruthy();
  },
  'view.togglePanel': async () => {
    await mount();
    key('.', { ctrlKey: true });
    expect(screen.queryByTestId('editor-v2-panel')).toBeNull();
  },
  'view.settings': async () => {
    await mount();
    key(',', { metaKey: true });
    expect(screen.getByTestId('view-settings')).toBeTruthy();
  },
  'view.presetSourcePlusOne': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('1');
    fireEvent.click(
      within(screen.getByTestId('preset-picker')).getByRole('button', { name: /^de/ }),
    );
    expect(row('k1', 'nl')).toBeNull();
    expect(row('k1', 'de')).toBeTruthy();
  },
  'search.focus': async () => {
    await mount();
    at(row('k1', 'nl'));
    key('/');
    expect(active()).toBe(screen.getByTestId('editor-v2-search'));
    // Typing "/" in the search box is just text.
    key('?', { shiftKey: true });
    expect(screen.queryByTestId('shortcut-help')).toBeNull();
  },
  'key.add': async () => {
    const orig = (fetch as any).getMockImplementation();
    (fetch as any).mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/api/catalog' && init?.method === 'POST'
        ? new Response(
            JSON.stringify({ id: 'k7', identifier: 'new.key', namespace: 'a', tags: [] }),
            { status: 201 },
          )
        : orig(url, init),
    );
    await mount();
    at(row('k1', 'nl'));
    // macOS: Option+N is a dead key; the physical key code still matches.
    key('Dead', { altKey: true, code: 'KeyN' });
    const id = await screen.findByTestId('add-key-identifier');
    expect(active()).toBe(id);
    fireEvent.change(id, { target: { value: 'new.key' } });
    key('Enter');
    await waitFor(() => expect(active()).toBe(row('k7', 'en')));
    expect(screen.queryByTestId('add-key-dialog')).toBeNull();
    // Not while typing (Option+N types ñ on a Mac).
    fireEvent.keyDown(screen.getByTestId('editor-v2-search'), {
      key: 'Dead',
      altKey: true,
      code: 'KeyN',
    });
    expect(screen.queryByTestId('add-key-dialog')).toBeNull();
  },
  'help.open': async () => {
    await mount();
    key('?', { shiftKey: true });
    expect(screen.getByTestId('shortcut-help')).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId('shortcut-help-search'), { key: 'Escape' });
    expect(screen.queryByTestId('shortcut-help')).toBeNull();
  },
  'palette.open': async () => {
    await mount();
    key('k', { metaKey: true });
    const input = await screen.findByTestId('command-palette-input');
    fireEvent.change(input, { target: { value: 'sneltoetsen' } });
    fireEvent.click(screen.getByRole('button', { name: /Alle sneltoetsen/ }));
    expect(screen.getByTestId('shortcut-help')).toBeTruthy();
  },
};

describe('ED-3 shortcut map', () => {
  it('has a keyboard-only scenario for exactly the registry entries', () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual(SHORTCUTS.map((s) => s.id).sort());
  });

  for (const s of SHORTCUTS) {
    it(`${s.id} (${s.keys.join(', ')})`, SCENARIOS[s.id]);
  }

  it('Enter-after-save (b): next visible row, also across keys', async () => {
    await mount('/projects/p1?enter=nextRow');
    at(row('k1', 'de'));
    key('Enter');
    await cmType('Eins!');
    await cmKey('Enter');
    expect(active()).toBe(row('k2', 'en'));
  });

  it('single-key shortcuts never fire while typing, and can be switched off', async () => {
    await mount();
    at(row('k1', 'nl'));
    key('Enter');
    const view = await cmView();
    fireEvent.keyDown(view.contentDOM, { key: '?', shiftKey: true });
    fireEvent.keyDown(view.contentDOM, { key: 'e' });
    expect(screen.queryByTestId('shortcut-help')).toBeNull();
    await cmKey('Escape');
    // Off in Weergave: ?, E, [, ], 1 and / do nothing; modifier combos still work.
    key(',', { ctrlKey: true });
    fireEvent.click(screen.getByTestId('view-singleKeys'));
    fireEvent.keyDown(screen.getByTestId('view-settings'), { key: 'Escape' });
    at(row('k1', 'nl'));
    for (const k of ['?', 'e', ']', '1', '/', 'x']) key(k);
    expect(active()).toBe(row('k1', 'nl'));
    expect(screen.queryByTestId('shortcut-help')).toBeNull();
    expect(screen.queryByTestId('preset-picker')).toBeNull();
    expect(screen.queryByTestId('reject-reason')).toBeNull();
    key('ArrowDown', { ctrlKey: true });
    expect(active()).toBe(row('k2', 'nl'));
  });

  it('palette lists the editor commands with their keys while the editor is open', async () => {
    await mount();
    key('k', { ctrlKey: true });
    await screen.findByTestId('command-palette-input');
    const labels = screen.getAllByRole('button').map((b) => b.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Zijbalk tonen of verbergenCtrl+B', 'Zoeken/']));
    cleanup();
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await screen.findByTestId('command-palette-input');
    expect(screen.queryByText('Zijbalk tonen of verbergen')).toBeNull();
  });
});
