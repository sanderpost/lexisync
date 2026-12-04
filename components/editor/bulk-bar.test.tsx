// @vitest-environment jsdom
/** ED-11: selection by key checkbox, bulk bar actions and the AI job in the status bar. */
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

import { polyfillLayout } from './cm-test-helpers';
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
          identifier: 'one',
          translations: { en: 'One {{n}}', nl: 'Een {{n}}', de: 'Eins', fr: 'Un' },
          tags: ['ui'],
        },
        { id: 'k2', identifier: 'two', translations: { en: 'Two', nl: 'Twee' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 2 }],
  page: { limit: 100, nextCursor: null, total: 2 },
};

let bulk: any[] = [];
let bulkReply: (body: any) => Response;
let intel: any[] = [];
let jobPolls = 0;
let catalogLoads = 0;
beforeEach(() => {
  bulk = [];
  intel = [];
  jobPolls = 0;
  catalogLoads = 0;
  bulkReply = () => new Response('{}', { status: 500 });
  window.localStorage.clear();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/bulk')) {
        const body = JSON.parse(String(init!.body));
        bulk.push(body);
        return bulkReply(body);
      }
      if (u === '/api/intelligence') {
        intel.push(JSON.parse(String(init!.body)));
        return new Response('{}');
      }
      if (u.startsWith('/api/intelligence?')) {
        jobPolls++;
        const done = Math.min(jobPolls, 2);
        const cancelled = intel.some((b) => b.action === 'cancel_job');
        return new Response(
          JSON.stringify({
            job: {
              doneCount: done,
              itemCount: 2,
              status: cancelled ? 'cancelled' : done === 2 ? 'completed' : 'running',
            },
          }),
        );
      }
      if (u.includes('/assist?')) return new Response('{}', { status: 500 });
      if (u.startsWith('/api/catalog/status')) return new Response('{}');
      catalogLoads++;
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`);
const checkbox = (k: string) =>
  document.querySelector<HTMLInputElement>(`[data-key-id="${k}"] [data-testid="key-select"]`)!;
const selectedIds = () =>
  [...document.querySelectorAll<HTMLElement>('[data-selected="true"]')].map((e) => e.dataset.rowId);
const status = () => screen.getByTestId('editor-statusbar').textContent;
async function mount() {
  // fr is hidden; with showEmpty, k2's empty fr shows as an outside row.
  window.history.replaceState(null, '', '/projects/p1?langs=nl,de&showEmpty=1');
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('ED-11 selection and bulk bar', () => {
  it('key checkbox selects the visible language rows only (hidden non-empty ones are not added)', async () => {
    await mount();
    expect(row('k1', 'fr')).toBeNull();
    fireEvent.click(checkbox('k1'));
    expect(selectedIds()).toEqual(['c:k1:nl', 'c:k1:de']);
    expect(checkbox('k1').checked).toBe(true);
    fireEvent.click(checkbox('k2'));
    expect(selectedIds()).toEqual(['c:k1:nl', 'c:k1:de', 'c:k2:nl', 'c:k2:de', 'c:k2:fr']);
    // Partly selected key shows as indeterminate; clicking again selects it fully.
    act(() => row('k2', 'nl')!.focus());
    fireEvent.keyDown(row('k2', 'nl')!, { key: ' ' });
    expect(checkbox('k2').indeterminate).toBe(true);
    fireEvent.click(checkbox('k2'));
    expect(checkbox('k2').checked).toBe(true);
    fireEvent.click(checkbox('k2'));
    expect(selectedIds()).toEqual(['c:k1:nl', 'c:k1:de']);
    click('Selectie wissen');
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
  });

  it('approve reports skipped error rows and patches the approved cells', async () => {
    bulkReply = () =>
      new Response(
        JSON.stringify({
          done: 1,
          failed: 0,
          skippedErrors: 1,
          skipped: 0,
          pairs: [{ keyId: 'k1', lang: 'nl' }],
        }),
      );
    await mount();
    fireEvent.click(checkbox('k1'));
    click('Goedkeuren');
    await waitFor(() => expect(status()).toContain('1 bijgewerkt, 1 overgeslagen wegens fouten.'));
    expect(bulk[0]).toEqual({
      action: 'approve',
      pairs: [
        { keyId: 'k1', lang: 'nl' },
        { keyId: 'k1', lang: 'de' },
      ],
    });
    expect(row('k1', 'nl')!.dataset.status).toBe('reviewed');
    // Selection stays for the next action.
    expect(selectedIds()).toEqual(['c:k1:nl', 'c:k1:de']);
  });

  it('reopen, copy source, clear (confirmed), tag and errors', async () => {
    await mount();
    fireEvent.click(checkbox('k2'));
    bulkReply = () =>
      new Response(
        JSON.stringify({ done: 1, failed: 0, skipped: 2, pairs: [{ keyId: 'k2', lang: 'nl' }] }),
      );
    click('Opnieuw beoordelen');
    await waitFor(() => expect(status()).toContain('1 bijgewerkt, 2 overgeslagen.'));
    bulkReply = () =>
      new Response(
        JSON.stringify({
          done: 2,
          skipped: 1,
          pairs: [
            { keyId: 'k2', lang: 'de', value: 'Two' },
            { keyId: 'zz', lang: 'de', value: 'x' },
          ],
        }),
      );
    click('Bron kopiëren');
    await waitFor(() => expect(row('k2', 'de')!.textContent).toContain('Two'));
    bulkReply = () => new Response(JSON.stringify({ done: 1, skipped: 0, pairs: [] }));
    click('Wissen');
    await waitFor(() => expect(bulk.at(-1).action).toBe('clear'));
    expect(window.confirm).toHaveBeenCalledWith('3 vertalingen wissen? Dit maakt nieuwe revisies.');
    bulkReply = () => new Response(JSON.stringify({ done: 1, keyIds: ['k2', 'gone'] }));
    fireEvent.change(screen.getByTestId('bulk-tag-input'), { target: { value: 'Checkout' } });
    fireEvent.submit(screen.getByTestId('bulk-tag-input').closest('form')!);
    await waitFor(() => expect(status()).toContain('Tag "Checkout" toegevoegd aan 1 keys.'));
    expect(bulk.at(-1)).toMatchObject({ action: 'tag', tag: 'Checkout' });
    fireEvent.submit(screen.getByTestId('bulk-tag-input').closest('form')!);
    expect(bulk.at(-1).action).toBe('tag');
    bulkReply = () => new Response('{}', { status: 500 });
    click('Opnieuw beoordelen');
    await waitFor(() => expect(status()).toContain('Bulkactie mislukt.'));
    bulkReply = () => {
      throw new Error('offline');
    };
    click('Opnieuw beoordelen');
    await waitFor(() => expect(bulk).toHaveLength(6));
    (window.confirm as any).mockReturnValueOnce(false);
    click('Wissen');
    expect(bulk).toHaveLength(6);
  });

  it('AI translate: one job for the selection, progress in the status bar, Drafts reloaded', async () => {
    bulkReply = () =>
      new Response(JSON.stringify({ jobId: 'j1', status: 'queued', itemCount: 2, skipped: 1 }));
    await mount();
    fireEvent.click(checkbox('k2'));
    const loadsBefore = catalogLoads;
    click('AI vertalen');
    await waitFor(() => expect(status()).toContain('AI vertalen klaar: 2 / 2 als concept.'));
    expect(bulk[0].action).toBe('ai');
    expect(intel.filter((b) => b.action === 'process_segment').every((b) => b.jobId === 'j1')).toBe(
      true,
    );
    expect(catalogLoads).toBeGreaterThan(loadsBefore);
    // Selection survives the reload.
    await waitFor(() => expect(selectedIds()).toEqual(['c:k2:nl', 'c:k2:de', 'c:k2:fr']));
  });

  it('AI translate can be cancelled; 403 when AI is off; nothing to do starts no job', async () => {
    bulkReply = () =>
      new Response(JSON.stringify({ jobId: 'j2', status: 'queued', itemCount: 2, skipped: 0 }));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const base = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        String(url) === '/api/intelligence' &&
        JSON.parse(String(init!.body)).action === 'process_segment'
      ) {
        await gate;
      }
      return base(url, init);
    });
    await mount();
    fireEvent.click(checkbox('k2'));
    click('AI vertalen');
    await screen.findByTestId('job-progress');
    expect(screen.getByTestId('job-progress').textContent).toContain('AI vertalen: 0 / 2');
    fireEvent.click(screen.getByTestId('job-cancel'));
    await waitFor(() => expect(intel.some((b) => b.action === 'cancel_job')).toBe(true));
    release();
    await waitFor(() => expect(status()).toContain('AI vertalen geannuleerd.'));
    bulkReply = () => new Response('{}', { status: 403 });
    click('AI vertalen');
    await waitFor(() => expect(status()).toContain('AI staat uit in de platforminstellingen.'));
    bulkReply = () =>
      new Response(JSON.stringify({ jobId: 'j3', status: 'queued', itemCount: 0, skipped: 3 }));
    click('AI vertalen');
    await waitFor(() =>
      expect(status()).toContain(
        'AI vertalen gestart voor 0 vertalingen (3 overgeslagen: al vertaald).',
      ),
    );
  });

  it('Cmd/Ctrl+A failure is reported', async () => {
    await mount();
    (globalThis.fetch as any).mockImplementationOnce(
      async () => new Response('{}', { status: 500 }),
    );
    act(() => row('k1', 'nl')!.focus());
    fireEvent.keyDown(row('k1', 'nl')!, { key: 'a', metaKey: true });
    await waitFor(() => expect(status()).toContain('Selecteren mislukt.'));
  });
});
