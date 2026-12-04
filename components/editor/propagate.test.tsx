// @vitest-environment jsdom
/** ED-12: duplicate badge, Assist list and the propagate offer after a save. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  languages: ['en', 'nl'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        { id: 'k1', identifier: 'save', translations: { en: 'Save', nl: '' }, duplicates: 3 },
        { id: 'k9', identifier: 'unique', translations: { en: 'Unique', nl: '' }, duplicates: 0 },
      ],
    },
    {
      name: 'b',
      keys: [
        { id: 'k2', identifier: 'b.save', translations: { en: 'save', nl: '' }, duplicates: 3 },
        {
          id: 'k3',
          identifier: 'c.save',
          translations: { en: 'Save ', nl: 'Bewaren' },
          duplicates: 3,
        },
      ],
    },
  ],
  namespaceSummary: [
    { name: 'a', keyCount: 2 },
    { name: 'b', keyCount: 2 },
  ],
  page: { limit: 100, nextCursor: null, total: 4 },
};
const OTHERS: Record<string, any[]> = {
  k1: [
    { keyId: 'k2', identifier: 'b.save', namespace: 'b', value: '' },
    { keyId: 'k3', identifier: 'c.save', namespace: 'b', value: 'Bewaren' },
  ],
};

let posts: any[] = [];
let others = OTHERS;
let postStatus = 200;
beforeEach(() => {
  posts = [];
  others = OTHERS;
  postStatus = 200;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'PATCH') {
        return new Response(JSON.stringify({ currentRevisionId: 'r2', changed: true }));
      }
      if (u.includes('/propagate')) {
        if (init?.method === 'POST') {
          const body = JSON.parse(String(init.body));
          posts.push(body);
          return new Response(JSON.stringify({ value: 'Opslaan', written: body.keyIds }), {
            status: postStatus,
          });
        }
        const keyId = new URL(u, 'http://x').searchParams.get('keyId')!;
        return new Response(JSON.stringify({ others: others[keyId] ?? [] }));
      }
      if (u.includes('/assist?')) {
        return new Response(
          JSON.stringify({
            keyId: 'k1',
            lng: 'nl',
            source: 'Save',
            suggestions: [],
            glossary: [],
            fuzzyAvailable: true,
            duplicates: [
              { keyId: 'k2', identifier: 'b.save', namespace: 'b', value: '' },
              { keyId: 'k3', identifier: 'c.save', namespace: 'b', value: 'Bewaren' },
            ],
          }),
        );
      }
      if (u.startsWith('/api/catalog/status')) return new Response('{}');
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
async function mount() {
  window.history.replaceState(null, '', '/projects/p1');
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
}
async function saveK1(text: string) {
  act(() => row('k1', 'nl').focus());
  fireEvent.keyDown(row('k1', 'nl'), { key: 'Enter' });
  const view = await cmView();
  act(() => view.dispatch({ changes: { from: 0, insert: text } }));
  await cmKey('Enter');
}
const status = () => screen.getByTestId('editor-statusbar').textContent;

describe('ED-12 duplicates', () => {
  it('shows the badge only on keys in a group and lists duplicates in Assist', async () => {
    await mount();
    const badges = screen.getAllByTestId('dup-badge');
    expect(badges.map((b) => b.textContent)).toEqual([
      '3× zelfde bron',
      '3× zelfde bron',
      '3× zelfde bron',
    ]);
    fireEvent.click(screen.getByRole('tab', { name: 'Assist' }));
    act(() => row('k1', 'nl').focus());
    const list = await screen.findByTestId('assist-duplicates');
    expect(list.textContent).toContain('b:b.save (nog leeg)');
    expect(list.textContent).toContain('b:c.save Bewaren');
  });

  it('after a save: Enter applies to the empty keys only', async () => {
    await mount();
    await saveK1('Opslaan');
    const offer = await screen.findByTestId('propagate-offer');
    expect(offer.textContent).toContain('Ook toepassen op 1 andere key?');
    expect(offer.textContent).toContain('c.save(Bewaren)');
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    await waitFor(() => expect(status()).toContain('Toegepast op 1 key.'));
    expect(posts).toEqual([{ fromKeyId: 'k1', lng: 'nl', keyIds: ['k2'], overwriteKeyIds: [] }]);
    expect(row('k2', 'nl').textContent).toContain('Opslaan');
    expect(row('k3', 'nl').textContent).toContain('Bewaren');
    expect(screen.queryByTestId('propagate-offer')).toBeNull();
  });

  it('a different translation is overwritten only when ticked; Esc says no', async () => {
    await mount();
    await saveK1('Opslaan');
    await screen.findByTestId('propagate-offer');
    fireEvent.click(screen.getByTestId('propagate-overwrite'));
    fireEvent.keyDown(screen.getByTestId('propagate-overwrite'), { key: 'Enter' });
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ keyIds: ['k2', 'k3'], overwriteKeyIds: ['k3'] });
    await waitFor(() => expect(row('k3', 'nl').textContent).toContain('Opslaan'));
    // Next save: Esc dismisses, nothing is written.
    others = { k1: [{ keyId: 'k2', identifier: 'b.save', namespace: 'b', value: '' }] };
    await saveK1('Bewaar');
    await screen.findByTestId('propagate-offer');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByTestId('propagate-offer')).toBeNull();
    expect(posts).toHaveLength(1);
  });

  it('no offer when nothing differs; Nee and an unticked overwrite; failures are reported', async () => {
    others = { k1: [{ keyId: 'k3', identifier: 'c.save', namespace: 'b', value: 'Opslaan' }] };
    await mount();
    await saveK1('Opslaan');
    await waitFor(() => expect(row('k1', 'nl').dataset.save).not.toBe('saving'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.queryByTestId('propagate-offer')).toBeNull();
    // Only a different one: ticking twice leaves it out, so yes writes nothing.
    others = { k1: [{ keyId: 'k3', identifier: 'c.save', namespace: 'b', value: 'Bewaren' }] };
    await saveK1('X');
    await screen.findByTestId('propagate-offer');
    fireEvent.click(screen.getByTestId('propagate-overwrite'));
    fireEvent.click(screen.getByTestId('propagate-overwrite'));
    fireEvent.click(screen.getByRole('button', { name: 'Ja (Enter)' }));
    expect(posts).toHaveLength(0);
    others = OTHERS;
    await saveK1('Y');
    await screen.findByTestId('propagate-offer');
    fireEvent.click(screen.getByRole('button', { name: 'Nee (Esc)' }));
    expect(screen.queryByTestId('propagate-offer')).toBeNull();
    postStatus = 500;
    await saveK1('Z');
    await screen.findByTestId('propagate-offer');
    fireEvent.click(screen.getByRole('button', { name: 'Ja (Enter)' }));
    await waitFor(() => expect(status()).toContain('Toepassen op andere keys mislukt.'));
  });

  it('keys without duplicates and drafts get no offer', async () => {
    await mount();
    act(() => row('k9', 'nl').focus());
    fireEvent.keyDown(row('k9', 'nl'), { key: 'Enter' });
    const view = await cmView();
    act(() => view.dispatch({ changes: { from: 0, insert: 'Uniek' } }));
    await cmKey('Enter');
    await saveK1Draft();
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.queryByTestId('propagate-offer')).toBeNull();
  });
});

async function saveK1Draft() {
  act(() => row('k1', 'nl').focus());
  fireEvent.keyDown(row('k1', 'nl'), { key: 'Enter' });
  const view = await cmView();
  act(() => view.dispatch({ changes: { from: 0, insert: 'Concept' } }));
  await cmKey('Enter', { altKey: true });
}
