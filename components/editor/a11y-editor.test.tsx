// @vitest-environment jsdom
/** ED-20: axe (WCAG 2.1 A/AA) on the Editor v2 views, panels and dialogs. */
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

import axe from 'axe-core';
import { cmType, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';
import { GlossaryQuickAdd } from './glossary-quick-add';
import { PropagateOffer } from './propagate-offer';

polyfillLayout();

const rev = (id: string, revision: number, value: string, languageCode: string) => ({
  id,
  revision,
  value,
  languageCode,
  origin: 'human',
  authorEmail: 'ilse@example.com',
  createdAt: '2026-12-06T10:00:00.000Z',
});
const HISTORY = {
  sourceRevisions: [rev('s2', 2, 'Save {{name}}', 'en'), rev('s1', 1, 'Save', 'en')],
  translationRevisions: [rev('t1', 1, 'Opslaan', 'nl'), rev('t2', 2, 'Opslaan {{name}}', 'nl')],
};
const m = (o: Record<string, unknown> = {}) => ({ currentRevisionId: 'r1', ...o });
const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'nl', 'de'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'common',
      keys: [
        {
          id: 'k1',
          identifier: 'save',
          translations: { en: 'Save {{name}}', nl: 'Opslaan {{name}}', de: '' },
          meta: { nl: m({ reviewStatus: 'approved' }), de: m() },
          description: 'Button label',
          maxLength: 20,
          tags: ['ui'],
          openComments: { nl: 1 },
          duplicates: 2,
        },
        {
          id: 'k2',
          identifier: 'title',
          translations: { en: 'Title', nl: 'Titel' },
          meta: { nl: m({ stale: true }) },
        },
        {
          id: 'k3',
          identifier: 'items_one',
          translations: { en: '{{count}} item', nl: '{{count}} item' },
        },
        {
          id: 'k4',
          identifier: 'items_other',
          translations: { en: '{{count}} items', nl: '{{count}} items' },
        },
        { id: 'k5', identifier: 'welcome_male', translations: { en: 'Welcome', nl: 'Welkom' } },
        { id: 'k6', identifier: 'welcome_female', translations: { en: 'Welcome', nl: 'Welkom' } },
        {
          id: 'k7',
          identifier: 'count',
          translations: { en: '{n, plural, one {# file} other {# files}}', nl: '' },
        },
      ],
    },
  ],
  namespaceSummary: [{ name: 'common', keyCount: 7 }],
  page: { limit: 100, nextCursor: null, total: 7 },
};

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('/api/catalog/changes'))
        return new Response(
          JSON.stringify({
            changes: [],
            cursor: 'c',
            presence: [{ userId: 'u2', name: 'Ilse', keyId: 'k2', lang: 'nl' }],
          }),
        );
      if (u.startsWith('/api/projects/p1/comments'))
        return new Response(
          JSON.stringify({
            comments: [
              {
                id: 'c1',
                keyId: 'k1',
                languageCode: 'nl',
                body: 'Knop?',
                author: { id: 'u2', name: 'Ilse', email: 'i@x.nl' },
                mine: false,
                resolvedAt: null,
                editedAt: null,
                createdAt: '2026-12-06T10:00:00.000Z',
              },
            ],
          }),
        );
      if (u.includes('/propagate?')) return new Response(JSON.stringify({ others: [] }));
      if (u.startsWith('/api/projects/p1/screenshots'))
        return new Response(
          JSON.stringify({
            screenshots: [
              {
                id: 's1',
                width: 10,
                height: 10,
                contentType: 'image/png',
                bytes: 1,
                createdAt: '2026-12-06T10:00:00.000Z',
                url: '/x.png',
                rect: { x: 0, y: 0, w: 0.5, h: 0.5 },
              },
            ],
          }),
        );
      if (u.startsWith('/api/history')) return new Response(JSON.stringify(HISTORY));
      if (u.includes('/assist?')) return new Response(JSON.stringify({ suggestions: [] }));
      if (u.startsWith('/api/catalog/status')) return new Response('{}');
      if (u.startsWith('/api/intelligence')) return new Response('{}');
      if (init?.method === 'PATCH')
        return new Response(JSON.stringify({ currentRevisionId: 'r2' }));
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
async function violations(label: string) {
  const r = await axe.run(document.body, {
    runOnly: { type: 'tag', values: WCAG },
    rules: { 'color-contrast': { enabled: false } },
  });
  return r.violations.map(
    (v) =>
      `${label}: ${v.id} (${v.impact}) ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' ') + ' :: ' + n.failureSummary)
        .join(' | ')}`,
  );
}
const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
const key = (k: string, init: Record<string, unknown> = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init });

async function mount() {
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
}

describe('ED-20 axe (WCAG 2.1/2.2 A + AA) on Editor v2', () => {
  // color-contrast needs real layout; it is checked in the browser pass.
  it('grid, panels and the cell editor', async () => {
    const out: string[] = [];
    await mount();
    await waitFor(() =>
      expect(document.querySelector('[data-testid="row-presence"]')).toBeTruthy(),
    );
    out.push(...(await violations('grid')));
    act(() => row('k1', 'nl').focus());
    await screen.findByTestId('key-context');
    await screen.findByTestId('shot-thumb');
    out.push(...(await violations('context')));
    fireEvent.click(screen.getByTestId('shot-thumb'));
    out.push(...(await violations('screenshot view')));
    fireEvent.click(screen.getByTestId('shot-close'));
    fireEvent.click(screen.getByTestId('shot-link'));
    await screen.findByTestId('shot-picker');
    out.push(...(await violations('screenshot picker')));
    for (const tab of ['Assist', 'Historie', 'Reacties']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      await act(async () => {});
      out.push(...(await violations(tab)));
    }
    await screen.findAllByTestId('comment');
    out.push(...(await violations('comments')));
    const plural = document
      .querySelector('[data-testid="plural-badge"]')!
      .closest('[data-testid="key-block"]')!
      .querySelector<HTMLElement>('[data-lang="nl"]')!;
    act(() => plural.focus());
    expect(plural.querySelector('[role="tablist"]')).toBeTruthy();
    out.push(...(await violations('plural row')));
    fireEvent.doubleClick(row('k1', 'de'));
    await cmType('Speichern');
    out.push(...(await violations('editing')));
    expect(out).toEqual([]);
  }, 30_000);

  it('dialogs, popovers and the bulk bar', async () => {
    const out: string[] = [];
    await mount();
    act(() => row('k1', 'nl').focus());
    key('?', { shiftKey: true });
    await screen.findByTestId('shortcut-help');
    out.push(...(await violations('shortcut help')));
    fireEvent.keyDown(screen.getByTestId('shortcut-help-search'), { key: 'Escape' });

    fireEvent.click(screen.getByTestId('view-button'));
    await screen.findByTestId('view-settings');
    out.push(...(await violations('view settings')));
    fireEvent.keyDown(screen.getByTestId('view-settings'), { key: 'Escape' });

    act(() => row('k1', 'nl').focus());
    fireEvent.keyDown(document.body, { key: 'n', altKey: true, code: 'KeyN' });
    await screen.findByTestId('add-key-dialog');
    out.push(...(await violations('add key')));
    fireEvent.click(screen.getByTestId('add-key-cancel'));

    fireEvent.click(
      document.querySelector<HTMLInputElement>('[data-key-id="k1"] [data-testid="key-select"]')!,
    );
    await screen.findByTestId('bulk-bar');
    out.push(...(await violations('bulk bar')));
    expect(out).toEqual([]);
  }, 30_000);

  it('inline offers: glossary quick add, propagate, conflict', async () => {
    const out: string[] = [];
    const q = render(
      <GlossaryQuickAdd
        state={{ sourceTerm: 'Save', lang: 'nl' }}
        languages={['en', 'nl', 'de']}
        busy={false}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );
    out.push(...(await violations('glossary quick add')));
    q.unmount();
    const other = { keyId: 'k2', identifier: 'title', namespace: 'common', value: 'X' };
    const o = render(
      <PropagateOffer
        offer={{
          fromKeyId: 'k1',
          lang: 'nl',
          value: 'Opslaan',
          empty: [other],
          different: [{ ...other, keyId: 'k3' }],
          chosen: new Set(),
        }}
        onToggle={() => {}}
        onYes={() => {}}
        onNo={() => {}}
      />,
    );
    out.push(...(await violations('propagate offer')));
    o.unmount();

    (fetch as any).mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'PATCH' && u === '/api/catalog')
        return new Response(
          JSON.stringify({
            error: 'conflict',
            conflict: true,
            current: { value: 'Speichern!', revisionId: 'r9', authorEmail: 'ilse@x.nl' },
          }),
          { status: 409 },
        );
      if (u.startsWith('/api/catalog/changes'))
        return new Response(JSON.stringify({ changes: [], cursor: 'c', presence: [] }));
      if (u.includes('/assist?')) return new Response(JSON.stringify({ suggestions: [] }));
      if (u.startsWith('/api/projects/') || u.startsWith('/api/history')) return new Response('{}');
      if (u.startsWith('/api/catalog/status') || u.startsWith('/api/intelligence'))
        return new Response('{}');
      return new Response(JSON.stringify(CATALOG));
    });
    await mount();
    fireEvent.doubleClick(row('k1', 'de'));
    const view = await cmType('Speichern');
    await act(async () => {
      fireEvent.blur(view.contentDOM);
    });
    await waitFor(() => expect(row('k1', 'de').getAttribute('data-save')).toBe('conflict'));
    out.push(...(await violations('conflict')));
    expect(out).toEqual([]);
  }, 30_000);

  it('language rows announce key, language, status and value; saves are announced politely', async () => {
    await mount();
    expect(row('k1', 'nl').getAttribute('role')).toBe('row');
    expect(row('k1', 'nl').getAttribute('aria-label')).toBe(
      'save · nl · Gereviewd · Opslaan {{name}}',
    );
    expect(row('k1', 'en').getAttribute('aria-label')).toBe(
      'save · en (bron) · Gereviewd · Save {{name}}',
    );
    expect(row('k1', 'de').getAttribute('aria-label')).toBe('save · de · Niet vertaald · leeg');
    // The visual key column describes every language row of the key.
    const desc = document.getElementById(row('k1', 'nl').getAttribute('aria-describedby')!)!;
    expect(desc.getAttribute('aria-hidden')).toBe('true');
    expect(desc.textContent).toContain('Button label');
    // Row numbers count language rows (header = 1, group row = 2).
    expect(row('k1', 'en').getAttribute('aria-rowindex')).toBe('3');
    expect(row('k1', 'nl').getAttribute('aria-rowindex')).toBe('4');
    expect(row('k2', 'en').getAttribute('aria-rowindex')).toBe('6');
    const grid = screen.getByTestId('language-grid');
    expect(Number(grid.getAttribute('aria-rowcount'))).toBeGreaterThan(10);
    const announcer = screen.getByTestId('grid-announcer');
    expect(announcer.getAttribute('aria-live')).toBe('polite');
    expect(grid.contains(announcer)).toBe(false);

    fireEvent.doubleClick(row('k1', 'de'));
    const view = await cmType('Speichern');
    await act(async () => {
      fireEvent.blur(view.contentDOM);
    });
    await waitFor(() => expect(announcer.textContent).toBe('save (de) opgeslagen.'));
  }, 30_000);
});
