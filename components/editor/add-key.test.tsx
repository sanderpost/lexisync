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

import { polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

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
    { name: 'errors', keyCount: 0 },
  ],
  page: { limit: 100, nextCursor: null, total: 1 },
};

let posts: any[] = [];
let patches: any[] = [];
let postStatus = 201;
let patchStatus = 200;
let catalog: any = CATALOG;
beforeEach(() => {
  posts = [];
  patches = [];
  postStatus = 201;
  patchStatus = 200;
  catalog = CATALOG;
  window.localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/catalog' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        posts.push(body);
        if (postStatus === 0) throw new Error('offline');
        if (postStatus !== 201)
          return new Response(
            JSON.stringify(postStatus === 409 ? { error: 'Duplicate key' } : {}),
            {
              status: postStatus,
            },
          );
        return new Response(
          JSON.stringify({
            id: 'k9',
            identifier: body.identifier,
            namespace: body.namespace,
            description: body.description ?? null,
            maxLength: body.maxLength ?? null,
            tags: [],
          }),
          { status: 201 },
        );
      }
      if (init?.method === 'PATCH') {
        patches.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ currentRevisionId: 'r1' }), { status: patchStatus });
      }
      return new Response(JSON.stringify(catalog), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount() {
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('editor-add-key');
}
const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`);
const altN = () =>
  act(() => {
    fireEvent.keyDown(document.body, { key: 'n', altKey: true, code: 'KeyN' });
  });
const field = (id: string) => screen.getByTestId(`add-key-${id}`) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });

describe('Add key in Editor v2 (ED-21)', () => {
  it('creates a key with all fields by keyboard; it is focused in the grid', async () => {
    await mount();
    altN();
    const dialog = screen.getByRole('dialog', { name: 'Nieuwe key' });
    expect(document.activeElement).toBe(field('identifier'));
    expect(field('namespace').value).toBe('common');
    type('identifier', 'home.title');
    type('namespace', 'errors');
    type('description', 'Kop op de homepage');
    type('maxlength', '40');
    type('source', 'Welcome home');
    fireEvent.keyDown(field('source'), { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(document.activeElement).toBe(row('k9', 'nl')));
    expect(dialog.isConnected).toBe(false);
    expect(posts).toEqual([
      {
        projectId: 'p1',
        identifier: 'home.title',
        namespace: 'errors',
        description: 'Kop op de homepage',
        maxLength: 40,
      },
    ]);
    expect(patches).toEqual([
      expect.objectContaining({
        namespace: 'errors',
        identifier: 'home.title',
        languageCode: 'en',
        value: 'Welcome home',
        contentStatus: 'active',
      }),
    ]);
    expect(row('k9', 'en')?.textContent).toContain('Welcome home');
    expect(screen.getByTestId('editor-toast').textContent).toContain('Key “home.title” toegevoegd');
  });

  it('toolbar button opens it; without a source the source row is focused', async () => {
    await mount();
    fireEvent.click(screen.getByTestId('editor-add-key'));
    type('identifier', 'bare');
    fireEvent.keyDown(field('identifier'), { key: 'Enter' });
    await waitFor(() => expect(document.activeElement).toBe(row('k9', 'en')));
    expect(posts[0]).toEqual({ projectId: 'p1', identifier: 'bare', namespace: 'common' });
    expect(patches).toHaveLength(0);
  });

  it('works in an empty project too', async () => {
    catalog = {
      ...CATALOG,
      namespaces: [],
      namespaceSummary: [],
      page: { ...CATALOG.page, total: 0 },
    };
    await mount();
    altN();
    expect(field('namespace').value).toBe('common');
    type('identifier', 'first');
    fireEvent.click(screen.getByTestId('add-key-submit'));
    await waitFor(() => expect(document.activeElement).toBe(row('k9', 'en')));
  });

  it('validates fields without a request and shows server errors', async () => {
    await mount();
    altN();
    fireEvent.keyDown(field('identifier'), { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toBe('Vul een key in.');
    expect(field('identifier').getAttribute('aria-invalid')).toBe('true');
    type('identifier', 'x');
    type('maxlength', '0');
    fireEvent.keyDown(field('identifier'), { key: 'Enter' });
    expect(document.activeElement).toBe(field('maxlength'));
    expect(posts).toHaveLength(0);
    type('maxlength', '');
    postStatus = 409;
    fireEvent.keyDown(field('identifier'), { key: 'Enter' });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Deze key bestaat al in namespace “common”.',
    );
    postStatus = 500;
    fireEvent.click(screen.getByTestId('add-key-submit'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Key toevoegen mislukt'),
    );
    postStatus = 0;
    fireEvent.click(screen.getByTestId('add-key-submit'));
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('reports a failed source save but keeps the key', async () => {
    await mount();
    altN();
    type('identifier', 'k');
    type('source', 'Src');
    patchStatus = 500;
    fireEvent.keyDown(field('identifier'), { key: 'Enter' });
    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toContain(
        'Key toegevoegd, maar de brontekst is niet opgeslagen',
      ),
    );
    await waitFor(() => expect(document.activeElement).toBe(row('k9', 'en')));
  });

  it('Esc cancels and returns focus; Tab stays inside; Shift+Enter in a text area is a newline', async () => {
    await mount();
    const before = row('k1', 'nl')!;
    act(() => before.focus());
    altN();
    const dialog = screen.getByTestId('add-key-dialog');
    const items = within(dialog).getAllByRole('button');
    const last = items[items.length - 1];
    act(() => last.focus());
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(field('identifier'));
    fireEvent.keyDown(field('identifier'), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(field('identifier'), { key: 'Tab' });
    fireEvent.keyDown(field('description'), { key: 'Enter' });
    fireEvent.keyDown(field('description'), { key: 'Enter', shiftKey: true });
    expect(posts).toHaveLength(0);
    fireEvent.keyDown(field('description'), { key: 'Escape' });
    expect(screen.queryByTestId('add-key-dialog')).toBeNull();
    expect(document.activeElement).toBe(before);
    fireEvent.click(screen.getByTestId('editor-add-key'));
    fireEvent.click(screen.getByTestId('add-key-cancel'));
    expect(screen.queryByTestId('add-key-dialog')).toBeNull();
  });
});
