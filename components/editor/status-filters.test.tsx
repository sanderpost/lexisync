// @vitest-environment jsdom
/**
 * ED-6: status/flag filters in the sidebar, URL persistence, progress chips
 * and the server query they produce.
 */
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
      keys: [{ id: 'k1', identifier: 'one', translations: { en: 'One', nl: 'Een' } }],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 1 }],
  page: { limit: 100, nextCursor: null, total: 1 },
};
const COUNTS = (language: string) => ({
  totalKeys: 4,
  language,
  statuses: { untranslated: 1, draft: 1, needs_review: 1, reviewed: 1 },
  flags: { stale: 2, issues: 0, over_length: 1, ai: 3 },
  progress: {
    en: { translated: 4, reviewed: 4, toReview: 0 },
    nl: { translated: 3, reviewed: 1, toReview: 2 },
    de: { translated: 1, reviewed: 0, toReview: 1 },
  },
});

let catalogUrls: URLSearchParams[] = [];
let countUrls: URLSearchParams[] = [];
beforeEach(() => {
  catalogUrls = [];
  countUrls = [];
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url, 'http://x');
      if (u.pathname === '/api/catalog/status') {
        countUrls.push(u.searchParams);
        return new Response(JSON.stringify(COUNTS(u.searchParams.get('language')!)));
      }
      catalogUrls.push(u.searchParams);
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount(url = '/projects/p1') {
  window.history.replaceState(null, '', url);
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
  await screen.findByTestId('progress-translated-nl');
}
const search = () => new URLSearchParams(window.location.search);
const last = () => catalogUrls[catalogUrls.length - 1];

describe('ED-6 filters', () => {
  it('restores filters from the URL and queries the server with them (cursor paging stays server-side)', async () => {
    await mount('/projects/p1?status=needs_review&flags=stale,ai&flang=nl');
    expect(catalogUrls[0].get('status')).toBe('needs_review');
    expect(catalogUrls[0].get('flags')).toBe('stale,ai');
    expect(catalogUrls[0].get('language')).toBe('nl');
    expect(catalogUrls[0].get('include')).toBe('all');
    expect(screen.getByTestId('filter-status-needs_review').getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByTestId('filter-flag-ai').getAttribute('aria-pressed')).toBe('true');
    expect(countUrls[0].get('language')).toBe('nl');
  });

  it('sidebar shows counts and updates the URL and the query', async () => {
    await mount();
    expect(last().get('status')).toBeNull();
    expect(screen.getByTestId('filter-status-draft').textContent).toBe('Concept1');
    expect(screen.getByTestId('filter-flag-ai').textContent).toBe('Door AI vertaald3');
    fireEvent.click(screen.getByTestId('filter-status-draft'));
    await waitFor(() => expect(last().get('status')).toBe('draft'));
    expect(search().get('status')).toBe('draft');
    expect(search().get('flang')).toBe('nl');
    fireEvent.click(screen.getByTestId('filter-flag-stale'));
    await waitFor(() => expect(last().get('flags')).toBe('stale'));
    expect(search().get('flags')).toBe('stale');
    // Same status again clears it; the flag stays.
    fireEvent.click(screen.getByTestId('filter-status-draft'));
    await waitFor(() => expect(search().get('status')).toBeNull());
    expect(last().get('flags')).toBe('stale');
    fireEvent.click(screen.getByTestId('filter-status-reviewed'));
    fireEvent.click(screen.getByText('Alle statussen'));
    await waitFor(() => expect(search().get('status')).toBeNull());
    fireEvent.click(screen.getByTestId('filter-clear'));
    await waitFor(() => expect(last().get('flags')).toBeNull());
    expect(window.location.search).toBe('');
    expect(screen.queryByTestId('filter-clear')).toBeNull();
  });

  it('the filter language can be switched', async () => {
    await mount('/projects/p1?status=untranslated&flang=nl');
    fireEvent.change(screen.getByTestId('filter-lang'), { target: { value: 'de' } });
    await waitFor(() => expect(last().get('language')).toBe('de'));
    expect(search().get('flang')).toBe('de');
    await waitFor(() => expect(countUrls[countUrls.length - 1].get('language')).toBe('de'));
  });

  it('progress chips show translated/reviewed % and filter without changing visible languages', async () => {
    await mount();
    const chip = screen.getByTestId('progress-chip-nl');
    expect(chip.getAttribute('title')).toBe('nl: 75% vertaald, 25% gereviewd');
    expect(screen.getByTestId('progress-translated-de').textContent).toBe('25%');
    fireEvent.click(screen.getByTestId('progress-translated-de'));
    await waitFor(() => expect(last().get('status')).toBe('untranslated'));
    expect(last().get('language')).toBe('de');
    expect(screen.getByRole('option', { name: 'nl · 2 te reviewen' })).toBeTruthy();
    expect(screen.getByTestId('progress-to-review-nl').textContent).toBe('2');
    fireEvent.click(screen.getByTestId('progress-to-review-de'));
    await waitFor(() => expect(last().get('status')).toBe('needs_review'));
    expect(last().get('language')).toBe('de');
    fireEvent.click(screen.getByTestId('progress-reviewed-nl'));
    await waitFor(() => expect(last().get('language')).toBe('nl'));
    expect(last().get('status')).toBe('needs_review');
    expect(screen.getByTestId('progress-chip-nl')).toBeTruthy();
    expect(screen.getByTestId('progress-chip-de')).toBeTruthy();
  });

  it('a hand-written URL without flang gets the first visible target', async () => {
    await mount('/projects/p1?status=draft');
    await waitFor(() => expect(search().get('flang')).toBe('nl'));
    await waitFor(() => expect(last().get('status')).toBe('draft'));
    expect(last().get('language')).toBe('nl');
  });

  it('a failing counts request leaves the sidebar without numbers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url).startsWith('/api/catalog/status')
          ? new Response('{}', { status: 500 })
          : new Response(JSON.stringify(CATALOG)),
      ),
    );
    window.history.replaceState(null, '', '/projects/p1');
    render(<EditorShell projectId="p1" userId="u1" />);
    await screen.findByTestId('language-grid');
    await act(async () => {});
    expect(screen.getByTestId('filter-status-draft').textContent).toBe('Concept');
    expect(screen.queryByTestId('progress-translated-nl')).toBeNull();
  });

  it('UX-02: ?status=incomplete&lang= pre-selects the incomplete filter and queries the server', async () => {
    await mount('/projects/p1/translations?status=incomplete&lang=nl');
    expect(catalogUrls[0].get('status')).toBe('incomplete');
    expect(catalogUrls[0].get('language')).toBe('nl');
    const btn = screen.getByTestId('filter-status-incomplete');
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.textContent).toContain('Onvolledig');
    // Count = needs review + draft + untranslated for nl.
    const n = (id: string) => Number(screen.getByTestId(id).textContent!.replace(/\D+/g, ''));
    expect(n('filter-status-incomplete')).toBe(
      n('filter-status-needs_review') + n('filter-status-draft') + n('filter-status-untranslated'),
    );
    expect(search().get('status')).toBe('incomplete');
  });

  it('UX-02: legacy ?status=missing still selects untranslated', async () => {
    await mount('/projects/p1/translations?lang=nl&status=missing');
    expect(catalogUrls[0].get('status')).toBe('untranslated');
    expect(screen.getByTestId('filter-status-untranslated').getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
});
