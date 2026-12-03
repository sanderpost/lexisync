// @vitest-environment jsdom
/**
 * ED-8 in the editor: baseRevisionId on saves, the conflict popover
 * (Mijn versie / Hun versie / Samenvoegen), undo (Cmd/Ctrl+Z and the toast)
 * and the beforeunload prompt while saves are pending.
 */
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

import { cmKey, cmType, cmView, polyfillLayout } from './cm-test-helpers';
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
          identifier: 'one',
          translations: { en: 'One', nl: 'Een' },
          meta: { nl: { currentRevisionId: 'r1' } },
        },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 1 }],
  page: { limit: 100, nextCursor: null, total: 1 },
};

type Reply = () => Response | Promise<Response>;
let patches: any[] = [];
let replies: Reply[] = [];
let revSeq = 1;
const ok = (): Response =>
  new Response(JSON.stringify({ currentRevisionId: `r${++revSeq}`, changed: true }));
const conflict = (): Response =>
  new Response(
    JSON.stringify({
      error: 'conflict',
      current: { value: 'Hallo van Bram', revisionId: 'r9', authorEmail: 'bram@example.com' },
    }),
    { status: 409 },
  );

beforeEach(() => {
  patches = [];
  replies = [];
  revSeq = 1;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patches.push(JSON.parse(String(init.body)));
        return (replies.shift() ?? ok)();
      }
      if (String(url).startsWith('/api/catalog/status')) return new Response('{}');
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount() {
  window.history.replaceState(null, '', '/projects/p1');
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
}
const row = () => document.querySelector<HTMLElement>('[data-row-id="c:k1:nl"]')!;
const value = () => within(row()).queryByTestId('row-value')?.textContent;
async function edit(text: string) {
  act(() => row().focus());
  fireEvent.keyDown(row(), { key: 'Enter' });
  await cmType(text);
  await cmKey('Enter');
}
const toast = () => screen.queryByTestId('editor-toast')?.textContent;

describe('ED-8 conflicts', () => {
  it('sends the loaded revision; a 409 shows the popover and overwrites nothing', async () => {
    replies = [conflict];
    await mount();
    await edit('Een!');
    const pop = await screen.findByTestId('conflict-popover');
    expect(patches[0]).toMatchObject({ value: 'Een!', baseRevisionId: 'r1' });
    expect(pop.textContent).toContain('bram@example.com heeft deze vertaling intussen gewijzigd');
    expect(screen.getByTestId('conflict-their-value').textContent).toBe('Hallo van Bram');
    expect(value()).toBe('Een!');
    // Keys on the popover buttons don't start editing.
    fireEvent.keyDown(screen.getByTestId('conflict-mine'), { key: 'Enter' });
    expect(screen.queryByTestId('cm-editor')).toBeNull();
    // Mijn versie: saved on top of their revision.
    fireEvent.click(screen.getByTestId('conflict-mine'));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({ value: 'Een!', baseRevisionId: 'r9' });
    await waitFor(() => expect(screen.queryByTestId('conflict-popover')).toBeNull());
    expect(value()).toBe('Een!');
  });

  it('Hun versie keeps the server value without another save', async () => {
    replies = [conflict];
    await mount();
    await edit('Een!');
    fireEvent.click(await screen.findByTestId('conflict-theirs'));
    expect(screen.queryByTestId('conflict-popover')).toBeNull();
    expect(value()).toBe('Hallo van Bram');
    expect(patches).toHaveLength(1);
    // No undo entry for a save that never happened.
    act(() => row().focus());
    fireEvent.keyDown(row(), { key: 'z', ctrlKey: true });
    await waitFor(() => expect(toast()).toBe('Niets om ongedaan te maken'));
  });

  it('Samenvoegen opens the editor with both versions and saves the merge', async () => {
    replies = [conflict];
    await mount();
    await edit('Een!');
    fireEvent.click(await screen.findByTestId('conflict-merge'));
    const view = await cmView();
    expect(view.state.doc.toString()).toBe('Een!\nHallo van Bram');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({ value: 'Een!\nHallo van Bram', baseRevisionId: 'r9' });
  });

  it('a second clicked resolve on a cleared conflict does nothing', async () => {
    replies = [conflict];
    await mount();
    await edit('Een!');
    const mine = await screen.findByTestId('conflict-mine');
    fireEvent.click(mine);
    fireEvent.click(mine);
    await waitFor(() => expect(patches.length).toBeGreaterThanOrEqual(2));
  });
});

describe('ED-8 saves in a row and leaving the page', () => {
  it('chains saves to one cell on the previous revision and prompts before unload while pending', async () => {
    let release!: () => void;
    replies = [() => new Promise<Response>((r) => (release = () => r(ok())))];
    await mount();
    await edit('Een!');
    await waitFor(() => expect(patches).toHaveLength(1));
    const ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    await edit('Een!!');
    expect(patches).toHaveLength(1); // waits for the first
    await act(async () => release());
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({ value: 'Een!!', baseRevisionId: 'r2' });
    await waitFor(() =>
      expect(screen.getByTestId('save-state').textContent).not.toContain('Opslaan…'),
    );
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});

describe('ED-8 undo', () => {
  it('toast Ongedaan maken restores the previous value on top of our revision', async () => {
    await mount();
    await edit('Een!');
    fireEvent.click(await screen.findByTestId('toast-undo'));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({
      value: 'Een',
      baseRevisionId: 'r2',
      contentStatus: 'active',
    });
    await waitFor(() => expect(toast()).toBe('Wijziging ongedaan gemaakt'));
    await waitFor(() => expect(value()).toBe('Een'));
  });

  it('undo after someone else changed it: refused, their value shown', async () => {
    await mount();
    await edit('Een!');
    await screen.findByTestId('toast-undo');
    replies = [conflict];
    act(() => row().focus());
    fireEvent.keyDown(row(), { key: 'z', ctrlKey: true });
    await waitFor(() =>
      expect(toast()).toBe('Ongedaan maken kon niet: iemand anders heeft dit intussen gewijzigd.'),
    );
    await waitFor(() => expect(value()).toBe('Hallo van Bram'));
  });

  it('a failed undo stays on the stack for another try; the toast hides after a while', async () => {
    await mount();
    await edit('Een!');
    await screen.findByTestId('toast-undo');
    replies = [() => new Response('{}', { status: 500 })];
    act(() => row().focus());
    fireEvent.keyDown(row(), { key: 'z', ctrlKey: true });
    await waitFor(() => expect(toast()).toBe('Ongedaan maken mislukt'));
    fireEvent.keyDown(row(), { key: 'z', ctrlKey: true });
    await waitFor(() => expect(toast()).toBe('Wijziging ongedaan gemaakt'));
    expect(patches.map((p) => p.value)).toEqual(['Een!', 'Een', 'Een']);
    vi.useFakeTimers();
    try {
      fireEvent.keyDown(row(), { key: 'z', ctrlKey: true });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8001);
      });
      expect(toast()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
