// @vitest-environment jsdom
/** ED-13: glossary underline in the source, cell warnings and quick add. */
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

import { polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'nl', 'de'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        {
          id: 'k1',
          identifier: 'cart',
          translations: { en: 'Open cart {{n}}', nl: 'Open mandje {{n}}', de: 'Warenkorb' },
        },
        { id: 'k2', identifier: 'pay', translations: { en: 'Pay', nl: 'Naar checkout' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 2 }],
  page: { limit: 100, nextCursor: null, total: 2 },
};
const TERMS = [
  {
    id: 't1',
    sourceTerm: 'cart',
    targetTerm: 'winkelwagen',
    kind: 'required',
    caseSensitive: false,
    languageCode: 'nl',
    enabled: true,
  },
  {
    id: 't2',
    sourceTerm: 'checkout',
    targetTerm: 'afrekenen',
    kind: 'forbidden',
    caseSensitive: false,
    languageCode: null,
    enabled: true,
  },
  {
    id: 't3',
    sourceTerm: 'Pay',
    targetTerm: 'x',
    kind: 'required',
    caseSensitive: false,
    languageCode: null,
    enabled: false,
  },
];

let posts: any[] = [];
let listCalls = 0;
let postStatus = 200;
let listOk = true;
beforeEach(() => {
  posts = [];
  listCalls = 0;
  postStatus = 200;
  listOk = true;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('/api/intelligence')) {
        if (init?.method === 'POST') {
          posts.push(JSON.parse(String(init.body)));
          return postStatus === 200
            ? new Response(JSON.stringify({ term: {} }))
            : postStatus === 400
              ? new Response(JSON.stringify({ error: 'kapot' }), { status: 400 })
              : new Response('nope', { status: postStatus });
        }
        listCalls++;
        if (!listOk) return new Response('x', { status: 500 });
        return new Response(JSON.stringify({ terms: TERMS }));
      }
      if (u.includes('/assist?')) {
        return new Response(JSON.stringify({ suggestions: [], glossary: [] }));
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
const at = (el: HTMLElement) => act(() => el.focus());
const key = (k: string, init: Record<string, unknown> = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init });

async function mount() {
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
  await waitFor(() =>
    expect(document.querySelector('[data-testid="glossary-term"]')).not.toBeNull(),
  );
}
function select(el: HTMLElement) {
  act(() => {
    const range = document.createRange();
    range.selectNodeContents(el);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
}

describe('ED-13 glossary in the editor', () => {
  it('underlines source terms with a hint; placeholders keep their chips', async () => {
    await mount();
    const term = within(row('k1', 'en')).getByTestId('glossary-term');
    expect(term.textContent).toBe('cart');
    expect(term.getAttribute('title')).toBe('nl: "winkelwagen" (verplicht)');
    expect(within(row('k1', 'en')).getByTestId('value-chip').textContent).toBe('{{n}}');
    // Disabled terms are ignored.
    expect(within(row('k2', 'en')).queryByTestId('glossary-term')).toBeNull();
    // Target rows are not underlined.
    expect(within(row('k1', 'nl')).queryByTestId('glossary-term')).toBeNull();
  });

  it('shows the terms on focus and warns in the cell (never blocking)', async () => {
    await mount();
    // Warnings are visible without focus.
    expect(within(row('k1', 'nl')).getByTestId('row-findings').textContent).toContain(
      'Glossary: "cart" vertalen als "winkelwagen"',
    );
    expect(within(row('k2', 'nl')).getByTestId('row-findings').textContent).toContain(
      'Glossary: "checkout" niet gebruiken, gebruik "afrekenen"',
    );
    // de has no required term for "cart" (nl only).
    expect(within(row('k1', 'de')).queryByTestId('row-findings')).toBeNull();
    at(row('k1', 'en'));
    expect(within(row('k1', 'en')).getByTestId('glossary-hints').textContent).toContain(
      'cart → nl: "winkelwagen" (verplicht)',
    );
    at(row('k1', 'de'));
    expect(within(row('k1', 'de')).queryByTestId('glossary-hints')).toBeNull();
    at(row('k1', 'nl'));
    expect(within(row('k1', 'nl')).getByTestId('glossary-hints')).toBeTruthy();
    // Approving with only glossary warnings is allowed.
    key('r');
    await waitFor(() => expect(row('k1', 'nl').dataset.status).toBe('reviewed'));
  });

  it('quick add from the source row: all languages, forbidden needs no target, Esc cancels', async () => {
    await mount();
    at(row('k2', 'en'));
    select(within(row('k2', 'en')).getByTestId('row-value'));
    key('g', { ctrlKey: true, shiftKey: true });
    let dialog = await screen.findByTestId('glossary-quick-add');
    expect((within(dialog).getByTestId('glossary-lang') as HTMLSelectElement).value).toBe('');
    fireEvent.submit(dialog);
    expect(within(dialog).getByTestId('glossary-error').textContent).toBe(
      'Vul een doelterm in (niet nodig bij verboden).',
    );
    expect(posts).toHaveLength(0);
    fireEvent.change(within(dialog).getByTestId('glossary-kind'), {
      target: { value: 'forbidden' },
    });
    fireEvent.change(within(dialog).getByTestId('glossary-lang'), { target: { value: 'de' } });
    fireEvent.click(within(dialog).getByTestId('glossary-case'));
    const before = listCalls;
    fireEvent.submit(dialog);
    await waitFor(() => expect(screen.queryByTestId('glossary-quick-add')).toBeNull());
    expect(posts[0]).toMatchObject({
      sourceTerm: 'Pay',
      targetTerm: null,
      kind: 'forbidden',
      languageCode: 'de',
      caseSensitive: true,
    });
    await waitFor(() => expect(listCalls).toBe(before + 1));
    expect(document.activeElement).toBe(row('k2', 'en'));

    select(within(row('k2', 'en')).getByTestId('row-value'));
    key('g', { ctrlKey: true, shiftKey: true });
    dialog = await screen.findByTestId('glossary-quick-add');
    fireEvent.keyDown(within(dialog).getByTestId('glossary-target'), { key: 'Escape' });
    expect(screen.queryByTestId('glossary-quick-add')).toBeNull();
    select(within(row('k2', 'en')).getByTestId('row-value'));
    key('g', { ctrlKey: true, shiftKey: true });
    fireEvent.click(
      within(await screen.findByTestId('glossary-quick-add')).getByText('Annuleren (Esc)'),
    );
    expect(screen.queryByTestId('glossary-quick-add')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
  });

  it('reports a failed quick add and keeps the dialog open', async () => {
    await mount();
    at(row('k1', 'nl'));
    for (const [status, why] of [
      [400, 'kapot'],
      [500, '500'],
    ] as const) {
      postStatus = status;
      select(within(row('k1', 'en')).getByTestId('glossary-term'));
      key('g', { metaKey: true, shiftKey: true });
      const dialog = await screen.findByTestId('glossary-quick-add');
      fireEvent.change(within(dialog).getByTestId('glossary-target'), {
        target: { value: 'wagen' },
      });
      // "cart" (nl) exists: the first Enter asks to confirm, the second saves.
      fireEvent.submit(dialog);
      fireEvent.submit(dialog);
      await waitFor(() =>
        expect(screen.getByTestId('editor-statusbar').textContent).toContain(
          `Glossaryterm toevoegen mislukt: ${why}`,
        ),
      );
      expect(screen.getByTestId('glossary-quick-add')).toBeTruthy();
      fireEvent.click(within(dialog).getByText('Annuleren (Esc)'));
    }
  });

  it('warns and asks to confirm before overwriting an entry for the same term + language', async () => {
    await mount();
    at(row('k1', 'nl'));
    select(within(row('k1', 'en')).getByTestId('glossary-term'));
    key('g', { metaKey: true, shiftKey: true });
    const dialog = await screen.findByTestId('glossary-quick-add');
    expect(within(dialog).getByTestId('glossary-existing').textContent).toBe(
      'Deze term bestaat al: nl: "winkelwagen" (verplicht). Toevoegen overschrijft die.',
    );
    fireEvent.change(within(dialog).getByTestId('glossary-target'), { target: { value: 'wagen' } });
    fireEvent.submit(dialog);
    expect(posts).toHaveLength(0);
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'Bestaande term overschrijven? nl: "winkelwagen" (verplicht). Druk nogmaals op Enter om te bevestigen.',
    );
    expect(within(dialog).getByText('Overschrijven (Enter)')).toBeTruthy();
    // Another language: no existing entry, the confirmation is dropped.
    fireEvent.change(within(dialog).getByTestId('glossary-lang'), { target: { value: 'de' } });
    expect(within(dialog).queryByTestId('glossary-existing')).toBeNull();
    fireEvent.change(within(dialog).getByTestId('glossary-lang'), { target: { value: 'nl' } });
    fireEvent.submit(dialog);
    expect(posts).toHaveLength(0);
    fireEvent.submit(dialog);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ sourceTerm: 'cart', targetTerm: 'wagen', languageCode: 'nl' });
  });

  it('a disabled entry also counts as existing', async () => {
    await mount();
    at(row('k2', 'en'));
    select(within(row('k2', 'en')).getByTestId('row-value'));
    key('g', { metaKey: true, shiftKey: true });
    const dialog = await screen.findByTestId('glossary-quick-add');
    expect(within(dialog).getByTestId('glossary-existing').textContent).toContain(
      'alle talen: "x"',
    );
  });

  it('works without a glossary (list fails)', async () => {
    listOk = false;
    render(<EditorShell projectId="p1" userId="u1" />);
    await screen.findByTestId('language-grid');
    await waitFor(() => expect(listCalls).toBe(1));
    expect(document.querySelector('[data-testid="glossary-term"]')).toBeNull();
    expect(within(row('k1', 'en')).getByTestId('row-value').textContent).toBe('Open cart {{n}}');
  });
});
