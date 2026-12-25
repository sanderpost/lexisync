// @vitest-environment jsdom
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
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import { cmType, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

// jsdom has no PointerEvent; a MouseEvent subclass carries clientX + pointerId.
if (typeof window.PointerEvent === 'undefined') {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  (window as any).PointerEvent = PointerEventPolyfill;
}

const CATALOG = {
  project: { id: 'p1', name: 'My App', referenceLng: 'en' },
  languages: [
    { code: 'en', name: 'English', isSource: true },
    { code: 'nl', name: 'Nederlands', isSource: false },
  ],
  namespaces: [
    {
      name: 'common',
      keys: [{ id: 'k1', identifier: 'hello', translations: { en: 'Hello', nl: 'Hallo' } }],
    },
  ],
  namespaceSummary: [
    { name: 'common', keyCount: 1 },
    { name: 'errors', keyCount: 4 },
  ],
  page: { limit: 100, nextCursor: null, total: 1 },
};

let calls: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  calls = [];
  window.localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.startsWith('/api/publish')) {
        return new Response(JSON.stringify({ version: 'production' }), { status: 200 });
      }
      if (init?.method === 'PATCH') return new Response('{}', { status: 200 });
      return new Response(JSON.stringify(CATALOG), { status: 200 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function mount() {
  const utils = render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
  return utils;
}

describe('EditorShell (ED-1)', () => {
  it('renders three panes, top bar and status bar filling the viewport', async () => {
    await mount();
    const shell = screen.getByTestId('editor-v2-shell');
    expect(shell.style.height).toContain('100dvh');
    expect(screen.getByTestId('editor-v2-sidebar').style.width).toBe('240px');
    expect(screen.getByTestId('editor-v2-panel').style.width).toBe('360px');
    expect(screen.getByTestId('editor-topbar')).toBeTruthy();
    expect(screen.getByTestId('save-state').textContent).toBe('Alles opgeslagen');
    expect(screen.queryByTestId('editor-project-name')).toBeNull();
    expect(screen.getByTestId('project-tab-link-translations').getAttribute('aria-current')).toBe(
      'page',
    );
    const tabs = within(screen.getByTestId('editor-v2-panel')).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Context', 'Assist', 'Historie', 'Reacties']);
  });

  it('has no nested scroll containers besides the grid and the panels', async () => {
    await mount();
    const shell = screen.getByTestId('editor-v2-shell');
    const scrollers = [...shell.querySelectorAll<HTMLElement>('*')].filter((el) =>
      /\boverflow(-[xy])?-(auto|scroll)\b/.test(el.className),
    );
    expect(scrollers.map((el) => el.dataset.scrollRegion).sort()).toEqual([
      'grid',
      'panel',
      'sidebar',
    ]);
  });

  it('splitters are tabbable separators with aria-valuenow and resize by 16px', async () => {
    await mount();
    const sidebar = screen.getByTestId('splitter-sidebar');
    const panel = screen.getByTestId('splitter-panel');
    for (const s of [sidebar, panel]) {
      expect(s.getAttribute('role')).toBe('separator');
      expect(s.tabIndex).toBe(0);
    }
    expect(sidebar.getAttribute('aria-valuenow')).toBe('240');
    fireEvent.keyDown(sidebar, { key: 'ArrowRight' });
    expect(sidebar.getAttribute('aria-valuenow')).toBe('256');
    expect(screen.getByTestId('editor-v2-sidebar').style.width).toBe('256px');
    fireEvent.keyDown(sidebar, { key: 'ArrowLeft' });
    fireEvent.keyDown(sidebar, { key: 'ArrowLeft' });
    expect(sidebar.getAttribute('aria-valuenow')).toBe('224');
    fireEvent.keyDown(sidebar, { key: 'x' });
    expect(sidebar.getAttribute('aria-valuenow')).toBe('224');
    // Right panel splitter: ArrowLeft widens the panel.
    fireEvent.keyDown(panel, { key: 'ArrowLeft' });
    expect(panel.getAttribute('aria-valuenow')).toBe('376');
  });

  it('splitters resize by pointer drag', async () => {
    await mount();
    const sidebar = screen.getByTestId('splitter-sidebar');
    fireEvent.pointerDown(sidebar, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(sidebar, { clientX: 150, pointerId: 1 });
    fireEvent.pointerUp(sidebar, { pointerId: 1 });
    fireEvent.pointerMove(sidebar, { clientX: 400, pointerId: 1 });
    expect(sidebar.getAttribute('aria-valuenow')).toBe('290');
    const panel = screen.getByTestId('splitter-panel');
    fireEvent.pointerDown(panel, { clientX: 500, pointerId: 2 });
    fireEvent.pointerMove(panel, { clientX: 2000, pointerId: 2 });
    expect(panel.getAttribute('aria-valuenow')).toBe('240');
  });

  it('widths and collapsed state survive a reload (per user)', async () => {
    const { unmount } = await mount();
    fireEvent.keyDown(screen.getByTestId('splitter-sidebar'), { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: '.', ctrlKey: true });
    unmount();
    expect(window.localStorage.getItem('lexisync.editorV2.layout:u1')).toContain(
      '"sidebarWidth":256',
    );
    await mount();
    expect(screen.getByTestId('editor-v2-sidebar').style.width).toBe('256px');
    expect(screen.queryByTestId('editor-v2-panel')).toBeNull();
  });

  it('Cmd/Ctrl+B toggles the sidebar and Cmd/Ctrl+. the right panel', async () => {
    await mount();
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(screen.queryByTestId('editor-v2-sidebar')).toBeNull();
    fireEvent.keyDown(window, { key: 'B', metaKey: true });
    expect(screen.getByTestId('editor-v2-sidebar')).toBeTruthy();
    fireEvent.keyDown(window, { key: '.', metaKey: true });
    expect(screen.queryByTestId('editor-v2-panel')).toBeNull();
    fireEvent.keyDown(window, { key: '.', ctrlKey: true });
    expect(screen.getByTestId('editor-v2-panel')).toBeTruthy();
    // Without a modifier (or with Alt) nothing happens.
    fireEvent.keyDown(window, { key: 'b' });
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true, altKey: true });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByTestId('editor-v2-sidebar')).toBeTruthy();
    // Sidebar toggle button is removed from the topbar (Ctrl/Cmd+B still toggles it); panel button remains.
    expect(screen.queryByTestId('toggle-sidebar')).toBeNull();
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    fireEvent.click(screen.getByTestId('toggle-panel'));
    expect(screen.queryByTestId('editor-v2-sidebar')).toBeNull();
    expect(screen.queryByTestId('editor-v2-panel')).toBeNull();
  });

  it('never requests the removed AI translate route', async () => {
    await mount();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.some((c) => c.url.includes(['ai', 'translate'].join('/')))).toBe(false);
  });

  it('filters by namespace from the sidebar and searches with a debounce', async () => {
    await mount();
    fireEvent.click(screen.getAllByTestId('sidebar-namespace')[1]);
    await waitFor(() => expect(calls.at(-1)?.url).toContain('namespace=errors'));
    fireEvent.change(screen.getByTestId('editor-v2-search'), { target: { value: 'he' } });
    await waitFor(() => expect(calls.at(-1)?.url).toContain('q=he'));
    fireEvent.click(screen.getByText('Alle namespaces'));
    await waitFor(() => expect(calls.at(-1)?.url).not.toContain('namespace='));
  });

  it('saves a cell via PATCH and reports save state', async () => {
    await mount();
    const nl = screen.getAllByTestId('lang-row').find((c) => c.getAttribute('data-lang') === 'nl')!;
    fireEvent.doubleClick(nl);
    const view = await cmType('Hoi');
    await act(async () => {
      fireEvent.blur(view.contentDOM);
    });
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'PATCH')).toBe(true));
    const patch = calls.find((c) => c.init?.method === 'PATCH')!;
    expect(JSON.parse(String(patch.init!.body))).toMatchObject({
      projectId: 'p1',
      namespace: 'common',
      identifier: 'hello',
      languageCode: 'nl',
      value: 'Hoi',
    });
    await waitFor(() =>
      expect(screen.getByTestId('save-state').getAttribute('data-state')).toBe('idle'),
    );
  });

  it('marks a failed save in the status bar', async () => {
    (fetch as any).mockImplementation(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (init?.method === 'PATCH') return new Response('{}', { status: 500 });
      return new Response(JSON.stringify(CATALOG), { status: 200 });
    });
    await mount();
    const row = screen
      .getAllByTestId('lang-row')
      .find((c) => c.getAttribute('data-lang') === 'nl')!;
    fireEvent.doubleClick(row);
    const view = await cmType('X');
    await act(async () => {
      fireEvent.blur(view.contentDOM);
    });
    await waitFor(() =>
      expect(screen.getByTestId('save-state').getAttribute('data-state')).toBe('failed'),
    );
  });

  it('publishes through the Publish dialog with Approved only toggle (UX-01)', async () => {
    await mount();
    expect(screen.queryByTestId('editor-v2-publish-approved')).toBeNull();
    fireEvent.click(screen.getByTestId('editor-v2-publish'));
    const dialog = await screen.findByTestId('publish-dialog');
    expect(within(dialog).getByTestId('publish-only-approved-toggle')).toBeTruthy();
    fireEvent.click(within(dialog).getByTestId('publish-dialog-submit'));
    await screen.findByTestId('publish-dialog-success');
    await screen.findByText('Gepubliceerd als “production”');
    fireEvent.click(screen.getByTestId('publish-dialog-done'));
    expect(screen.queryByTestId('publish-dialog')).toBeNull();
  });

  it('ED-P1 / UX-01: shows published vs draft counts in the Publish dialog summary', async () => {
    const base = (fetch as any).getMockImplementation();
    (fetch as any).mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/catalog/status')) {
        return new Response(
          JSON.stringify({
            totalKeys: 1,
            language: 'nl',
            statuses: { untranslated: 0, draft: 1, needs_review: 0, reviewed: 0 },
            flags: {},
            progress: {},
            publish: { published: 7, draft: 2, approved: 5 },
          }),
        );
      }
      return base(url, init);
    });
    await mount();
    const chip = await screen.findByTestId('publish-counts');
    expect(chip.textContent).toBe('7 gepubliceerd · 2 concepten niet');
    expect(chip.getAttribute('title')).toContain('Concepten worden niet gepubliceerd');
    fireEvent.click(screen.getByTestId('editor-v2-publish'));
    const summary = await screen.findByTestId('publish-dialog-summary');
    expect(summary.textContent).toContain('2 concepten worden niet gepubliceerd.');
    expect(summary.textContent).toContain('7');
    fireEvent.click(screen.getByTestId('publish-only-approved-toggle'));
    expect(summary.textContent).toContain('5');
  });

  it('UX-01: hides Contentvariant switcher at 0 active variants and shows it at >= 1', async () => {
    await mount();
    expect(screen.queryByTestId('content-variant-toolbar')).toBeNull();
    cleanup();
    const base = (fetch as any).getMockImplementation();
    (fetch as any).mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/projects/p1/variants') {
        return new Response(
          JSON.stringify({
            variants: [{ id: 'v1', slug: 'acme', name: 'Acme', parentSlug: null }],
          }),
          { status: 200 },
        );
      }
      return base(url, init);
    });
    await mount();
    const toolbar = await screen.findByTestId('content-variant-toolbar');
    expect(toolbar).toBeTruthy();
    expect(within(toolbar).getByText('Acme')).toBeTruthy();
  });

  it('shows a load error', async () => {
    (fetch as any).mockImplementation(
      async () => new Response(JSON.stringify({ error: 'nope' }), { status: 500 }),
    );
    render(<EditorShell projectId="p1" />);
    expect((await screen.findByRole('alert')).textContent).toContain('nope');
  });

  it('top bar has project route tabs instead of the Meer menu (ED-22)', async () => {
    await mount();
    const tabs = screen.getByRole('navigation', { name: 'Projectonderdelen' });
    const links = within(tabs).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/projects/p1',
      '/projects/p1/translations',
      '/projects/p1/variants',
      '/projects/p1/quality',
      '/projects/p1/intelligence',
      '/projects/p1/releases',
      '/projects/p1/cdn',
      '/projects/p1/settings',
    ]);
    expect(links[1].getAttribute('aria-current')).toBe('page');
    expect(screen.queryByTestId('editor-more')).toBeNull();
    expect(screen.queryByTestId('project-tabs-more')).toBeNull();
  });

  it('never renders a v1 view for an old ?view= URL (ED-22)', async () => {
    window.history.replaceState(null, '', '/projects/p1?view=releases&cols=en');
    await mount();
    expect(screen.queryByText(/Terug naar de editor/)).toBeNull();
  });

  it('search sits in the sidebar above Namespaces; "/" opens a collapsed sidebar (ED-23)', async () => {
    await mount();
    const sidebar = screen.getByTestId('editor-v2-sidebar');
    const search = within(sidebar).getByTestId('editor-v2-search');
    expect(search.getAttribute('placeholder')).toBe('Zoek keys, tekst');
    const heading = within(sidebar).getByText('Namespaces');
    expect(search.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByTestId('editor-topbar')).queryByRole('searchbox')).toBeNull();
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(screen.queryByTestId('editor-v2-search')).toBeNull();
    act(() => {
      fireEvent.keyDown(document.body, { key: '/' });
    });
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId('editor-v2-search')),
    );
    expect(screen.getByTestId('editor-v2-sidebar')).toBeTruthy();
  });

  it('right panel tabs switch with click and arrow keys', async () => {
    await mount();
    const panel = within(screen.getByTestId('editor-v2-panel'));
    fireEvent.click(panel.getByRole('tab', { name: 'Assist' }));
    expect(panel.getByRole('tabpanel').textContent).toContain('Focus een vertaling');
    act(() => {
      fireEvent.keyDown(panel.getByRole('tablist'), { key: 'ArrowRight' });
    });
    expect(panel.getByRole('tab', { selected: true }).textContent).toBe('Historie');
    fireEvent.keyDown(panel.getByRole('tablist'), { key: 'ArrowRight' });
    fireEvent.keyDown(panel.getByRole('tablist'), { key: 'ArrowRight' });
    expect(panel.getByRole('tab', { selected: true }).textContent).toBe('Context');
    fireEvent.keyDown(panel.getByRole('tablist'), { key: 'ArrowLeft' });
    expect(panel.getByRole('tab', { selected: true }).textContent).toBe('Reacties');
    fireEvent.keyDown(panel.getByRole('tablist'), { key: 'Enter' });
    expect(panel.getByRole('tab', { selected: true }).textContent).toBe('Reacties');
  });

  it('ED-2: the grid replaces the column grid; focusing a row fills the Context tab', async () => {
    (fetch as any).mockImplementation(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url === '/api/catalog/key') {
        return new Response(
          JSON.stringify({
            id: 'k1',
            description: 'Shown on login',
            maxLength: 20,
            tags: ['auth'],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(CATALOG), { status: 200 });
    });
    await mount();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Key',
      'Vertalingen',
    ]);
    expect(screen.queryByTestId('key-context')).toBeNull();
    const nl = screen.getAllByTestId('lang-row').find((r) => r.dataset.lang === 'nl')!;
    act(() => nl.focus());
    const ctx = await screen.findByTestId('key-context');
    expect(ctx.textContent).toContain('hello');
    fireEvent.change(screen.getByTestId('ctx-description'), {
      target: { value: 'Shown on login' },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('ctx-save'));
    });
    await waitFor(() =>
      expect(screen.getByTestId('key-meta').textContent).toContain('Shown on login'),
    );
    expect(screen.getByTestId('key-meta').textContent).toContain('max 20');
    // Key column width persists with the pane layout.
    fireEvent.keyDown(screen.getByTestId('splitter-key-column'), { key: 'ArrowLeft' });
    expect(window.localStorage.getItem('lexisync.editorV2.layout:u1')).toContain(
      '"keyColumnWidth":264',
    );
  });

  it('ED-2: shows the empty state when the project has no keys', async () => {
    (fetch as any).mockImplementation(
      async () => new Response(JSON.stringify({ ...CATALOG, namespaces: [] }), { status: 200 }),
    );
    render(<EditorShell projectId="p1" userId="u1" />);
    expect(await screen.findByText('Geen keys gevonden.')).toBeTruthy();
  });
});
