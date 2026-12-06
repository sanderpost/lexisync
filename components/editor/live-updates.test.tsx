// @vitest-environment jsdom
/** ED-19: live updates and presence in the editor. */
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

import { cmKey, cmType, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'nl'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        {
          id: 'k1',
          identifier: 'save',
          translations: { en: 'Save', nl: 'Opslaan' },
          meta: { nl: { currentRevisionId: 'r1' } },
        },
        { id: 'k2', identifier: 'title', translations: { en: 'Title', nl: 'Titel' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 2 }],
  page: { limit: 100, nextCursor: null, total: 2 },
};

const meta = (rev: string) => ({
  origin: 'human',
  stale: false,
  reviewStatus: 'unreviewed',
  contentStatus: 'active',
  currentRevisionId: rev,
  basedOnSourceRevisionId: null,
});
const change = (keyId: string, lang: string, value: string, rev = 'rB') => ({
  keyId,
  lang,
  value,
  meta: meta(rev),
});

let polls: URLSearchParams[] = [];
let replies: any[] = [];
let patches: any[] = [];
beforeEach(() => {
  polls = [];
  replies = [];
  patches = [];
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('/api/catalog/changes')) {
        polls.push(new URL(u, 'http://x').searchParams);
        const r = replies.shift() ?? { changes: [], presence: [] };
        return new Response(JSON.stringify({ cursor: `c${polls.length}`, ...r }));
      }
      if (init?.method === 'PATCH' && u.startsWith('/api/catalog')) {
        const b = JSON.parse(String(init.body));
        patches.push(b);
        return new Response(JSON.stringify({ currentRevisionId: 'rMine', changed: true }));
      }
      if (u.includes('/assist?')) return new Response(JSON.stringify({ suggestions: [] }));
      if (u.startsWith('/api/catalog/status')) return new Response('{}');
      if (u.startsWith('/api/intelligence')) return new Response('{}');
      if (u.startsWith('/api/projects/')) return new Response('{}');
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
const text = (k: string, l: string) => within(row(k, l)).queryByTestId('row-value')?.textContent;

async function mount() {
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
  await waitFor(() => expect(polls.length).toBeGreaterThan(0));
}

describe('ED-19 live updates and presence', () => {
  it("applies other users' changes and shows who edits where", async () => {
    replies.push({
      changes: [change('k2', 'nl', 'Titel van Ilse'), change('k9', 'nl', 'not loaded')],
      presence: [{ userId: 'u2', name: 'Ilse de Vries', keyId: 'k1', lang: 'nl' }],
    });
    await mount();
    expect(polls[0].get('projectId')).toBe('p1');
    expect(polls[0].get('since')).toBeNull();
    expect(polls[0].get('client')).toMatch(/^[a-z0-9]+$/);
    await waitFor(() => expect(text('k2', 'nl')).toBe('Titel van Ilse'));
    const badge = within(row('k1', 'nl')).getByTestId('row-presence');
    expect(badge.textContent).toBe('ID');
    expect(badge.getAttribute('aria-label')).toBe('Ilse de Vries bewerkt deze rij');
    expect(within(row('k1', 'en')).queryByTestId('row-presence')).toBeNull();
  });

  it("B's change to the cell A is editing waits; A's unsaved input is kept, then it lands", async () => {
    await mount();
    replies.push({ changes: [change('k1', 'nl', 'Bewaren (Ilse)')], presence: [] });
    fireEvent.doubleClick(row('k1', 'nl'));
    const view = await cmType('Mijn tekst');
    // Editing reports presence at once; the poll carries the edited cell.
    await waitFor(() => expect(polls.some((p) => p.get('editing') === 'k1:nl')).toBe(true));
    expect(polls.at(-1)!.get('since')).toBe('c1');
    await act(async () => {});
    expect(view.state.doc.toString()).toBe('Mijn tekst');
    // Esc: nothing saved, the held-back change appears.
    await cmKey('Escape');
    await waitFor(() => expect(text('k1', 'nl')).toBe('Bewaren (Ilse)'));
    expect(patches).toEqual([]);
    await waitFor(() => expect(polls.at(-1)!.get('editing')).toBeNull());
  });

  it('a change fetched before our own save of that cell is dropped', async () => {
    await mount();
    replies.push({ changes: [change('k1', 'nl', 'Ouder van Ilse')], presence: [] });
    fireEvent.doubleClick(row('k1', 'nl'));
    const view = await cmType('Mijn tekst');
    await waitFor(() => expect(polls.some((p) => p.get('editing') === 'k1:nl')).toBe(true));
    await act(async () => {
      fireEvent.blur(view.contentDOM);
    });
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ value: 'Mijn tekst', baseRevisionId: 'r1' });
    await waitFor(() => expect(text('k1', 'nl')).toBe('Mijn tekst'));
    await act(async () => {});
    expect(text('k1', 'nl')).toBe('Mijn tekst');
  });
});
