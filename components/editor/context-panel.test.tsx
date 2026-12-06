// @vitest-environment jsdom
/** ED-16: Context panel (other languages, stale source diff) and History tab. */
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

import { cmKey, cmView, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'nl', 'de', 'fr'].map((code) => ({
    code,
    name: code,
    isSource: code === 'en',
  })),
  namespaces: [
    {
      name: 'a',
      keys: [
        {
          id: 'k1',
          identifier: 'save',
          translations: {
            en: 'Save all files',
            nl: 'Bewaar het bestand',
            de: '',
            fr: 'Enregistrer',
          },
          meta: {
            nl: { stale: true, basedOnSourceRevisionId: 's1', currentRevisionId: 't2' },
          },
        },
        { id: 'k2', identifier: 'title', translations: { en: 'Title', nl: 'Titel' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 2 }],
  page: { limit: 100, nextCursor: null, total: 2 },
};

const rev = (id: string, revision: number, value: string, languageCode: string) => ({
  id,
  revision,
  languageCode,
  value,
  valueHash: 'h',
  origin: revision === 1 ? 'ai' : 'human',
  actorEmail: revision === 1 ? null : 'sander@example.com',
  createdAt: '2026-12-01T10:00:00.000Z',
});
const HISTORY = {
  sourceRevisions: [rev('s2', 2, 'Save all files', 'en'), rev('s1', 1, 'Save the file', 'en')],
  translationRevisions: [
    rev('t1', 1, 'Sla het bestand op', 'nl'),
    rev('t2', 2, 'Bewaar het bestand', 'nl'),
    rev('e1', 1, 'Save all files', 'en'),
  ],
};

let historyGets: string[] = [];
let posts: any[] = [];
let restoreStatus = 200;
beforeEach(() => {
  historyGets = [];
  posts = [];
  restoreStatus = 200;
  window.localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1?langs=nl,de');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('/api/history')) {
        if (init?.method === 'POST') {
          posts.push(JSON.parse(String(init.body)));
          if (restoreStatus !== 200) return new Response('{}', { status: restoreStatus });
          return new Response(JSON.stringify({ ok: true, revisionId: 't3' }));
        }
        historyGets.push(u);
        return new Response(JSON.stringify(HISTORY));
      }
      if (u.includes('/assist?')) return new Response(JSON.stringify({ suggestions: [] }));
      if (u.startsWith('/api/catalog/status')) return new Response('{}');
      if (u.startsWith('/api/intelligence')) return new Response('{}');
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
const at = (el: HTMLElement) => act(() => el.focus());
const status = () => screen.getByTestId('editor-statusbar').textContent;
const others = () =>
  screen.getAllByTestId('ctx-other').map((li) => [li.getAttribute('data-lang'), li.textContent]);

async function mount() {
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
}

describe('ED-16 context panel', () => {
  it('lists the other languages, hidden ones too, numbered for Alt+n', async () => {
    await mount();
    at(row('k1', 'nl'));
    await screen.findByTestId('ctx-others');
    expect(others()).toEqual([
      ['en', '1 enSave all files'],
      ['de', 'deleeg'],
      ['fr', '2 frEnregistrerverborgenToon rij'],
    ]);
    // Click copies into the editor (not saved).
    fireEvent.click(within(screen.getAllByTestId('ctx-other')[2]).getByTestId('ctx-copy'));
    const view = await cmView();
    expect(view.state.doc.toString()).toBe('Enregistrer');
    expect(status()).toContain('fr gekopieerd naar de editor');
    // Alt+1 in the editor copies the source.
    await cmKey('1', { altKey: true, code: 'Digit1' });
    expect(view.state.doc.toString()).toBe('Save all files');
    await cmKey('9', { altKey: true, code: 'Digit9' });
    expect(status()).toContain('Geen taal 9 met een waarde.');
  });

  it('reveals a hidden language row for this key only, without changing the view', async () => {
    await mount();
    at(row('k1', 'nl'));
    expect(row('k1', 'fr')).toBeNull();
    fireEvent.click(await screen.findByTestId('ctx-reveal'));
    await waitFor(() => expect(row('k1', 'fr')).not.toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(row('k1', 'fr')));
    expect(row('k2', 'fr')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('langs')).toBe('nl,de');
    expect(status()).toContain('fr getoond voor deze key.');
  });

  it('a stale row shows exactly the changed source words', async () => {
    await mount();
    at(row('k1', 'nl'));
    const stale = await screen.findByTestId('ctx-stale');
    await waitFor(() => expect(within(stale).queryAllByTestId('diff-del')).toHaveLength(1));
    expect(within(stale).getByTestId('diff-del').textContent).toBe('the file');
    expect(within(stale).getByTestId('diff-add').textContent).toBe('all files');
    expect(stale.textContent).toContain('Bron sinds revisie #1:');
    expect(historyGets[0]).toBe('/api/history?projectId=p1&keyId=k1');
    // Not stale: no section, no fetch.
    at(row('k2', 'nl'));
    await waitFor(() => expect(screen.queryByTestId('ctx-stale')).toBeNull());
    expect(historyGets).toHaveLength(1);
  });
});

describe('ED-16 history tab', () => {
  it('timeline with author, origin and diff; restore asks first and makes a new revision', async () => {
    await mount();
    fireEvent.click(screen.getByRole('tab', { name: 'Historie' }));
    expect(screen.getByText('Kies een taalrij om de historie te zien.')).toBeTruthy();
    at(row('k1', 'nl'));
    const list = await screen.findByTestId('key-history');
    const entries = within(list).getAllByTestId('history-entry');
    expect(entries.map((e) => e.getAttribute('data-revision'))).toEqual(['2', '1']);
    expect(entries[0].textContent).toContain('sander@example.com');
    expect(entries[0].textContent).toContain('handmatig');
    expect(entries[0].textContent).toContain('Huidige versie');
    expect(entries[1].textContent).toContain('onbekend');
    expect(entries[1].textContent).toContain('AI');
    expect(
      within(entries[0])
        .getAllByTestId('diff-del')
        .map((d) => d.textContent),
    ).toEqual(['Sla', 'op']);
    expect(within(entries[0]).getByTestId('diff-add').textContent).toBe('Bewaar');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    fireEvent.click(within(entries[1]).getByTestId('history-restore'));
    expect(confirm).toHaveBeenCalledWith(
      'Revisie #1 (nl) herstellen? Dit maakt een nieuwe revisie met die waarde.',
    );
    expect(posts).toHaveLength(0);
    confirm.mockReturnValueOnce(true);
    fireEvent.click(within(entries[1]).getByTestId('history-restore'));
    await waitFor(() => expect(posts).toEqual([{ action: 'restore', revisionId: 't1' }]));
    await waitFor(() =>
      expect(within(row('k1', 'nl')).getByTestId('row-value').textContent).toBe(
        'Sla het bestand op',
      ),
    );
    expect(status()).toContain('Revisie #1 hersteld (nieuwe revisie).');
    await waitFor(() => expect(historyGets.length).toBeGreaterThan(1));
    restoreStatus = 500;
    confirm.mockReturnValueOnce(true);
    fireEvent.click(
      within(screen.getAllByTestId('history-entry')[0]).getByTestId('history-restore'),
    );
    await waitFor(() => expect(status()).toContain('Herstellen mislukt.'));
    confirm.mockRestore();
  });

  it('empty history and a failed load', async () => {
    await mount();
    fireEvent.click(screen.getByRole('tab', { name: 'Historie' }));
    at(row('k2', 'de'));
    expect(await screen.findByText('Nog geen revisies voor de.')).toBeTruthy();
    vi.mocked(fetch).mockImplementationOnce(async () => new Response('{}', { status: 500 }));
    at(row('k1', 'de'));
    expect(await screen.findByText('Historie laden mislukt.')).toBeTruthy();
  });
});
