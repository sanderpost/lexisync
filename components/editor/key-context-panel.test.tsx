// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeyContextPanel } from './key-context-panel';
import type { CatalogKey } from './use-catalog';

const KEY: CatalogKey = {
  id: 'k1',
  identifier: 'hello',
  namespace: 'common',
  translations: { en: 'Hello', nl: 'Hallo' },
  meta: {},
  description: 'Greeting',
  maxLength: 40,
  tags: ['ui'],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(keyData = KEY, lang: string | null = 'nl') {
  const onSaved = vi.fn();
  const utils = render(
    <KeyContextPanel projectId="p1" keyData={keyData} source="en" lang={lang} onSaved={onSaved} />,
  );
  return { onSaved, ...utils };
}

describe('KeyContextPanel', () => {
  it('shows the key, namespace, source and current metadata', () => {
    mount();
    const ctx = screen.getByTestId('key-context');
    expect(ctx.textContent).toContain('hello');
    expect(ctx.textContent).toContain('common');
    expect(ctx.textContent).toContain('Brontekst (en) → nl');
    expect(ctx.textContent).toContain('Hello');
    expect((screen.getByTestId('ctx-description') as HTMLTextAreaElement).value).toBe('Greeting');
    expect((screen.getByTestId('ctx-maxLength') as HTMLInputElement).value).toBe('40');
    expect((screen.getByTestId('ctx-tags') as HTMLInputElement).value).toBe('ui');
  });

  it('saves metadata through PATCH /api/catalog/key', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id: 'k1',
            description: 'Hi there',
            maxLength: 30,
            tags: ['ui', 'home'],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { onSaved } = mount();
    fireEvent.change(screen.getByTestId('ctx-description'), { target: { value: ' Hi there ' } });
    fireEvent.change(screen.getByTestId('ctx-maxLength'), { target: { value: '30' } });
    fireEvent.change(screen.getByTestId('ctx-tags'), { target: { value: 'ui, home, ' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('ctx-save'));
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/catalog/key');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(String(init.body))).toEqual({
      projectId: 'p1',
      keyId: 'k1',
      description: 'Hi there',
      maxLength: 30,
      tags: ['ui', 'home'],
    });
    expect(onSaved).toHaveBeenCalledWith('k1', {
      description: 'Hi there',
      maxLength: 30,
      tags: ['ui', 'home'],
    });
    expect(screen.getByRole('status').textContent).toBe('Metadata opgeslagen');
  });

  it('clearing fields sends nulls; missing response fields fall back', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ id: 'k1' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { onSaved } = mount(
      { ...KEY, description: null, maxLength: null, tags: undefined },
      null,
    );
    expect(screen.getByTestId('key-context').textContent).toContain('Brontekst (en)');
    await act(async () => {
      fireEvent.click(screen.getByTestId('ctx-save'));
    });
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body).toMatchObject({ description: null, maxLength: null, tags: [] });
    expect(onSaved).toHaveBeenCalledWith('k1', { description: null, maxLength: null, tags: [] });
  });

  it('reports a failed save with the server error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ error: 'maxLength too large' }), { status: 400 }),
      ),
    );
    const { onSaved } = mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId('ctx-save'));
    });
    expect(screen.getByRole('status').textContent).toBe(
      'Metadata opslaan mislukt: maxLength too large',
    );
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('falls back to the HTTP status, and handles network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 500 })),
    );
    mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId('ctx-save'));
    });
    expect(screen.getByRole('status').textContent).toBe('Metadata opslaan mislukt: HTTP 500');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw 'offline';
      }),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('ctx-save'));
    });
    expect(screen.getByRole('status').textContent).toBe('Metadata opslaan mislukt');
  });

  it('resets the form when another key is focused; empty source shows the placeholder', () => {
    const { rerender } = mount();
    fireEvent.change(screen.getByTestId('ctx-description'), { target: { value: 'dirty' } });
    rerender(
      <KeyContextPanel
        projectId="p1"
        keyData={{ ...KEY, id: 'k2', identifier: 'bye', description: null, translations: {} }}
        source="en"
        lang="en"
        onSaved={() => {}}
      />,
    );
    expect((screen.getByTestId('ctx-description') as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByTestId('key-context').textContent).toContain('Lege bron');
    expect(screen.getByTestId('key-context').textContent).not.toContain('→');
  });
});
