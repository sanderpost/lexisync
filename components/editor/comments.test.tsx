// @vitest-environment jsdom
/** ED-17: comments per key in the right panel; open-comment icons on rows. */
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
  languages: ['en', 'nl'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        {
          id: 'k1',
          identifier: 'save',
          translations: { en: 'Save', nl: 'Opslaan' },
          openComments: { nl: 1 },
        },
        { id: 'k2', identifier: 'title', translations: { en: 'Title', nl: 'Titel' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 2 }],
  page: { limit: 100, nextCursor: null, total: 2 },
};

const comment = (o: Record<string, unknown> = {}) => {
  const row = {
    id: 'c1',
    keyId: 'k1',
    languageCode: 'nl',
    body: 'Is dit een knop?',
    author: { id: 'u2', name: 'Ilse', email: 'ilse@example.com' },
    mine: false,
    canDelete: false,
    resolvedAt: null,
    editedAt: null,
    createdAt: '2026-12-06T10:00:00.000Z',
    ...o,
  };
  return { ...row, canDelete: o.canDelete !== undefined ? o.canDelete : row.mine };
};

let thread: any[] = [];
let gets = 0;
let sent: { method: string; body: any }[] = [];
let failWrites = false;
beforeEach(() => {
  thread = [comment()];
  gets = 0;
  sent = [];
  failWrites = false;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('/api/projects/p1/comments')) {
        if (!init?.method || init.method === 'GET') {
          gets++;
          return new Response(JSON.stringify({ comments: thread }));
        }
        if (init.method === 'DELETE') {
          const id = new URL(u, 'http://x').searchParams.get('commentId');
          sent.push({ method: 'DELETE', body: { commentId: id } });
          if (failWrites) return new Response('{}', { status: 500 });
          thread = thread.filter((c) => c.id !== id);
          return new Response(JSON.stringify({ ok: true }));
        }
        const body = JSON.parse(String(init.body));
        sent.push({ method: init.method, body });
        if (failWrites) return new Response('{}', { status: 500 });
        if (init.method === 'POST') {
          const c = comment({
            id: `c${thread.length + 1}`,
            body: body.body,
            languageCode: body.languageCode,
            mine: true,
            author: { id: 'u1', name: null, email: 'me@example.com' },
          });
          thread = [...thread, c];
          return new Response(JSON.stringify({ comment: c }), { status: 201 });
        }
        const cur = thread.find((c) => c.id === body.commentId);
        const next = {
          ...cur,
          ...(body.body !== undefined ? { body: body.body, editedAt: '2026-12-06T11:00:00Z' } : {}),
          ...(body.resolved !== undefined
            ? { resolvedAt: body.resolved ? '2026-12-06T11:00:00Z' : null }
            : {}),
        };
        thread = thread.map((c) => (c.id === next.id ? next : c));
        return new Response(JSON.stringify({ comment: next }));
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
  vi.useRealTimers();
});

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
const at = (el: HTMLElement) => act(() => el.focus());
const icon = (k: string, l: string) => within(row(k, l)).queryByTestId('row-comments');
const comments = () => screen.getAllByTestId('comment');

async function mount() {
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
}
async function openTab(k = 'k1', l = 'nl') {
  fireEvent.click(screen.getByRole('tab', { name: 'Reacties' }));
  at(row(k, l));
  await screen.findByTestId('key-comments');
}

describe('ED-17 comments', () => {
  it('row icon shows open comments; the tab shows the thread', async () => {
    await mount();
    expect(icon('k1', 'nl')?.textContent).toBe('💬 1');
    expect(icon('k1', 'nl')?.getAttribute('aria-label')).toBe('1 open reactie');
    expect(icon('k1', 'en')).toBeNull();
    expect(icon('k2', 'nl')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Reacties' }));
    expect(screen.getByText(/Kies een key/)).toBeTruthy();
    await openTab();
    await waitFor(() => expect(comments()).toHaveLength(1));
    expect(comments()[0].textContent).toContain('Ilse');
    expect(comments()[0].textContent).toContain('Is dit een knop?');
    // Not mine (and not an admin): no edit or delete button.
    expect(within(comments()[0]).queryByTestId('comment-edit')).toBeNull();
    expect(within(comments()[0]).queryByTestId('comment-delete')).toBeNull();
  });

  it('Cmd/Ctrl+Enter posts (key-level or this language) and the row icon follows', async () => {
    await mount();
    await openTab();
    await waitFor(() => expect(comments()).toHaveLength(1));
    const input = screen.getByTestId('comment-input');
    fireEvent.change(input, { target: { value: 'Ja, een knop.' } });
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(comments()).toHaveLength(2));
    expect(sent[0]).toEqual({
      method: 'POST',
      body: { keyId: 'k1', body: 'Ja, een knop.', languageCode: null },
    });
    expect((input as HTMLTextAreaElement).value).toBe('');
    expect(comments()[1].textContent).toContain('hele key');
    await waitFor(() => expect(icon('k1', 'nl')?.textContent).toBe('💬 2'));
    expect(icon('k1', 'en')?.textContent).toBe('💬 1');
    fireEvent.change(screen.getByTestId('comment-scope'), { target: { value: 'lang' } });
    fireEvent.change(input, { target: { value: 'Alleen NL' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body.languageCode).toBe('nl');
    // Plain Enter does not post.
    fireEvent.change(input, { target: { value: 'x' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(sent).toHaveLength(2);
    failWrites = true;
    fireEvent.click(screen.getByTestId('comment-post'));
    await waitFor(() => expect(screen.getByText('Opslaan van de reactie mislukt.')).toBeTruthy());
  });

  it('resolve / reopen; edit your own comment', async () => {
    thread = [comment(), comment({ id: 'c2', mine: true, body: 'Mijn vraag' })];
    await mount();
    await openTab();
    await waitFor(() => expect(comments()).toHaveLength(2));
    fireEvent.click(within(comments()[0]).getByTestId('comment-resolve'));
    await waitFor(() => expect(comments()[0].getAttribute('data-resolved')).toBe('true'));
    expect(sent[0].body).toEqual({ commentId: 'c1', resolved: true });
    expect(comments()[0].textContent).toContain('opgelost');
    await waitFor(() => expect(icon('k1', 'nl')?.textContent).toBe('💬 1'));
    fireEvent.click(within(comments()[0]).getByText('Heropenen'));
    await waitFor(() => expect(comments()[0].getAttribute('data-resolved')).toBe('false'));
    fireEvent.click(within(comments()[1]).getByTestId('comment-edit'));
    const edit = screen.getByTestId('comment-edit-input');
    fireEvent.keyDown(edit, { key: 'Escape' });
    expect(screen.queryByTestId('comment-edit-input')).toBeNull();
    fireEvent.click(within(comments()[1]).getByTestId('comment-edit'));
    fireEvent.change(screen.getByTestId('comment-edit-input'), {
      target: { value: 'Mijn betere vraag' },
    });
    fireEvent.keyDown(screen.getByTestId('comment-edit-input'), { key: 'Enter', metaKey: true });
    await waitFor(() => expect(comments()[1].textContent).toContain('Mijn betere vraag'));
    expect(comments()[1].textContent).toContain('(bewerkt)');
    fireEvent.click(within(comments()[1]).getByTestId('comment-edit'));
    fireEvent.click(screen.getByTestId('comment-edit-save'));
    await waitFor(() => expect(screen.queryByTestId('comment-edit-input')).toBeNull());
  });

  it('polls while the tab is open so other users see new comments', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mount();
    await openTab();
    await waitFor(() => expect(gets).toBe(1));
    thread = [...thread, comment({ id: 'c9', body: 'Van iemand anders' })];
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await waitFor(() => expect(comments()).toHaveLength(2));
    expect(gets).toBe(2);
  });

  it('load failure and an empty thread', async () => {
    await mount();
    vi.mocked(fetch).mockImplementationOnce(async () => new Response('{}', { status: 500 }));
    await openTab('k2', 'nl');
    expect(await screen.findByText('Reacties laden mislukt.')).toBeTruthy();
    thread = [];
    at(row('k1', 'en'));
    expect(await screen.findByText('Nog geen reacties op deze key.')).toBeTruthy();
    expect(screen.queryByTestId('comment-scope')).toBeNull();
  });

  it('authors and admins can delete a comment (confirm first)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    thread = [comment(), comment({ id: 'c2', mine: true, canDelete: true, body: 'Mijn vraag' })];
    await mount();
    await openTab();
    await waitFor(() => expect(comments()).toHaveLength(2));
    // Other people's comments: no delete unless canDelete (admin).
    expect(within(comments()[0]).queryByTestId('comment-delete')).toBeNull();
    fireEvent.click(within(comments()[1]).getByTestId('comment-delete'));
    expect(confirm).toHaveBeenCalledWith('Deze reactie verwijderen?');
    expect(sent).toEqual([]);
    expect(comments()).toHaveLength(2);

    confirm.mockReturnValue(true);
    fireEvent.click(within(comments()[1]).getByTestId('comment-delete'));
    await waitFor(() => expect(comments()).toHaveLength(1));
    expect(sent[0]).toEqual({ method: 'DELETE', body: { commentId: 'c2' } });
    await waitFor(() => expect(icon('k1', 'nl')?.textContent).toBe('💬 1'));

    // Admin can delete someone else's comment.
    thread = [comment({ canDelete: true })];
    at(row('k2', 'nl'));
    at(row('k1', 'nl'));
    await waitFor(() => expect(comments()).toHaveLength(1));
    fireEvent.click(within(comments()[0]).getByTestId('comment-delete'));
    await waitFor(() => expect(screen.queryAllByTestId('comment')).toHaveLength(0));
    expect(sent[1]).toEqual({ method: 'DELETE', body: { commentId: 'c1' } });

    thread = [comment({ id: 'c3', mine: true, canDelete: true })];
    at(row('k2', 'en'));
    at(row('k1', 'nl'));
    await waitFor(() => expect(comments()).toHaveLength(1));
    failWrites = true;
    fireEvent.click(within(comments()[0]).getByTestId('comment-delete'));
    await waitFor(() =>
      expect(screen.getByText('Verwijderen van de reactie mislukt.')).toBeTruthy(),
    );
    confirm.mockRestore();
  });
});
