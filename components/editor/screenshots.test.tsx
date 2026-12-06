// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyScreenshots } from './key-screenshots';
import { KeyContextPanel } from './key-context-panel';

const shot = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  width: 1000,
  height: 500,
  contentType: 'image/png',
  bytes: 100,
  createdAt: '2026-12-06T10:00:00.000Z',
  url: `/api/projects/p1/screenshots/${id}`,
  rect: null,
  ...o,
});

let calls: { url: string; init?: RequestInit }[];
let server: { list: any[]; all: any[]; fail?: string };
const ok = (b: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => b }) as unknown as Response;

beforeEach(() => {
  calls = [];
  server = { list: [shot('s1', { rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } })], all: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const method = init?.method ?? 'GET';
      if (server.fail === method) return ok({ error: 'x' }, server.fail === 'POST' ? 502 : 500);
      if (method === 'GET' && url.includes('all=1')) return ok({ screenshots: server.all });
      if (method === 'GET') return ok({ screenshots: server.list });
      if (method === 'POST') return ok({ screenshot: shot('new') }, 201);
      if (method === 'PATCH') {
        const b = JSON.parse(String(init!.body));
        return ok({ screenshot: shot(b.screenshotId, { rect: b.rect ?? null }) });
      }
      return ok({ ok: true });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const png = (size = 10, type = 'image/png') => {
  const f = new File([new Uint8Array(1)], 'a.png', { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};
const thumbs = () => screen.queryAllByTestId('shot-thumb').map((t) => t.getAttribute('data-id'));

describe('KeyScreenshots (ED-18)', () => {
  it('shows the key screenshots with the highlight; empty and error states', async () => {
    const { unmount } = render(<KeyScreenshots projectId="p1" keyId="k1" />);
    expect(screen.getByTestId('key-screenshots').textContent).toContain('…');
    await waitFor(() => expect(thumbs()).toEqual(['s1']));
    expect(calls[0].url).toBe('/api/projects/p1/screenshots?keyId=k1');
    const img = screen.getByTestId('shot-thumb').querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/api/projects/p1/screenshots/s1');
    expect(screen.getByTestId('shot-rect').style.left).toBe('10%');
    expect(screen.getByTestId('shot-rect').style.height).toBe('40%');
    unmount();

    server.list = [];
    const second = render(<KeyScreenshots projectId="p1" keyId="k2" />);
    await screen.findByText('Nog geen screenshot bij deze key.');
    second.unmount();

    server.fail = 'GET';
    render(<KeyScreenshots projectId="p1" keyId="k3" />);
    await screen.findByText('Screenshots laden mislukt.');
  });

  it('uploads by file, paste and drop; checks size and type first', async () => {
    render(<KeyScreenshots projectId="p1" keyId="k1" />);
    await waitFor(() => expect(thumbs()).toEqual(['s1']));
    const input = screen.getByTestId('shot-file') as HTMLInputElement;
    expect(input.accept).toBe('image/png,image/jpeg,image/webp');

    fireEvent.change(input, { target: { files: [png(6 * 1024 * 1024)] } });
    expect((await screen.findByRole('alert')).textContent).toBe('Bestand te groot (max 5 MB).');
    fireEvent.change(input, { target: { files: [png(10, 'image/gif')] } });
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Alleen PNG, JPEG of WebP.'),
    );
    expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(0);

    fireEvent.change(input, { target: { files: [png()] } });
    await waitFor(() => expect(thumbs()).toEqual(['s1', 'new']));
    expect(screen.queryByRole('alert')).toBeNull();
    const post = calls.find((c) => c.init?.method === 'POST')!;
    const fd = post.init!.body as FormData;
    expect(fd.get('keyId')).toBe('k1');
    expect((fd.get('file') as File).type).toBe('image/png');

    const section = screen.getByTestId('key-screenshots');
    fireEvent.paste(section, { clipboardData: { files: [] } });
    fireEvent.paste(section, { clipboardData: { files: [png(10, 'image/webp')] } });
    await waitFor(() => expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(2));

    fireEvent.dragOver(section);
    expect(section.getAttribute('data-drop')).toBe('true');
    fireEvent.dragLeave(section);
    expect(section.getAttribute('data-drop')).toBeNull();
    fireEvent.drop(section, { dataTransfer: { files: [png(10, 'image/jpeg')] } });
    await waitFor(() => expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(3));
    fireEvent.drop(section, { dataTransfer: { files: [] } });

    // Server-side refusals map to the same messages.
    for (const [status, text] of [
      [413, 'Bestand te groot (max 5 MB).'],
      [415, 'Alleen PNG, JPEG of WebP.'],
      [500, 'Screenshot opslaan mislukt.'],
    ] as const) {
      (fetch as any).mockImplementationOnce(async () => ok({}, status));
      fireEvent.change(input, { target: { files: [png()] } });
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(text));
    }
    fireEvent.change(input, { target: { files: [] } });
    fireEvent.click(screen.getByTestId('shot-upload'));
  });

  it('links an existing project screenshot (already linked ones are left out)', async () => {
    server.all = [shot('s1', { keyCount: 1 }), shot('s2', { keyCount: 3 })];
    render(<KeyScreenshots projectId="p1" keyId="k1" />);
    await waitFor(() => expect(thumbs()).toEqual(['s1']));
    fireEvent.click(screen.getByTestId('shot-link'));
    const picks = await screen.findAllByTestId('shot-pick');
    expect(picks.map((p) => [p.getAttribute('data-id'), p.title])).toEqual([['s2', '3 keys']]);
    fireEvent.click(picks[0]);
    await waitFor(() => expect(thumbs()).toEqual(['s1', 's2']));
    expect(screen.queryByTestId('shot-picker')).toBeNull();
    const patch = calls.find((c) => c.init?.method === 'PATCH')!;
    expect(JSON.parse(String(patch.init!.body))).toEqual({ screenshotId: 's2', keyId: 'k1' });

    server.all = [shot('s1', { keyCount: 1 })];
    fireEvent.click(screen.getByTestId('shot-link'));
    await screen.findByText('Geen andere screenshots in dit project.');
    server.all = [shot('s9')];
    fireEvent.click(screen.getByTestId('shot-link'));
    const pick = await screen.findByTestId('shot-pick');
    expect(pick.title).toBe('0 keys');
    server.fail = 'PATCH';
    fireEvent.click(pick);
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Screenshot opslaan mislukt.'),
    );
    expect(screen.getByTestId('shot-picker')).toBeTruthy();

    server.fail = 'GET';
    fireEvent.click(screen.getByTestId('shot-link'));
    await waitFor(() => expect(calls.filter((c) => c.url.includes('all=1'))).toHaveLength(4));
    server.fail = undefined;
    (fetch as any).mockImplementationOnce(async () => ok({ nope: 1 }));
    fireEvent.click(screen.getByTestId('shot-link'));
    await waitFor(() => expect(calls.filter((c) => c.url.includes('all=1'))).toHaveLength(4));
  });

  it('enlarges on click: drag sets the highlight, clear, unlink, Esc closes', async () => {
    server.all = [shot('s1', { keyCount: 1 })];
    render(<KeyScreenshots projectId="p1" keyId="k1" />);
    await waitFor(() => expect(thumbs()).toEqual(['s1']));
    expect(screen.getAllByTestId('shot-thumb')[0].title).toBe('Vergroten (1000×500)');
    fireEvent.click(screen.getByTestId('shot-thumb'));
    const view = screen.getByTestId('shot-view');
    const canvas = screen.getByTestId('shot-canvas');
    canvas.getBoundingClientRect = () =>
      ({ left: 100, top: 100, width: 1000, height: 500 }) as DOMRect;
    // A move without a press and a tiny drag change nothing.
    fireEvent.mouseMove(canvas, { clientX: 300, clientY: 300 });
    fireEvent.mouseUp(canvas, { clientX: 300, clientY: 300 });
    fireEvent.mouseDown(canvas, { clientX: 300, clientY: 300 });
    fireEvent.mouseUp(canvas, { clientX: 302, clientY: 301 });
    expect(calls.filter((c) => c.init?.method === 'PATCH')).toHaveLength(0);

    fireEvent.mouseDown(canvas, { clientX: 600, clientY: 350 });
    fireEvent.mouseMove(canvas, { clientX: 350, clientY: 225 });
    const live = view.querySelector('[data-testid="shot-rect"]') as HTMLElement;
    expect([live.style.left, live.style.top, live.style.width, live.style.height]).toEqual([
      '25%',
      '25%',
      '25%',
      '25%',
    ]);
    fireEvent.mouseUp(canvas, { clientX: 350, clientY: 225 });
    await waitFor(() => expect(calls.filter((c) => c.init?.method === 'PATCH')).toHaveLength(1));
    expect(JSON.parse(String(calls.at(-1)!.init!.body))).toEqual({
      screenshotId: 's1',
      keyId: 'k1',
      rect: { x: 0.25, y: 0.25, w: 0.25, h: 0.25 },
    });

    fireEvent.click(await screen.findByTestId('shot-clear'));
    await waitFor(() => expect(screen.queryByTestId('shot-clear')).toBeNull());
    expect(JSON.parse(String(calls.at(-1)!.init!.body)).rect).toBeNull();

    // Zero-size box (not laid out yet) maps to the origin.
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 }) as DOMRect;
    fireEvent.mouseDown(canvas, { clientX: 5, clientY: 5 });
    fireEvent.mouseUp(canvas, { clientX: 9, clientY: 9 });

    fireEvent.keyDown(view, { key: 'a' });
    fireEvent.keyDown(view, { key: 'Escape' });
    expect(screen.queryByTestId('shot-view')).toBeNull();

    fireEvent.click(screen.getByTestId('shot-thumb'));
    server.fail = 'DELETE';
    fireEvent.click(within(screen.getByTestId('shot-view')).getByTestId('shot-unlink'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Screenshot opslaan mislukt.'),
    );
    server.fail = undefined;
    fireEvent.click(within(screen.getByTestId('shot-view')).getByTestId('shot-unlink'));
    await waitFor(() => expect(thumbs()).toEqual([]));
    expect(screen.queryByTestId('shot-view')).toBeNull();
    expect(calls.at(-1)!.url).toBe('/api/projects/p1/screenshots?keyId=k1&screenshotId=s1');

    fireEvent.click(screen.getByTestId('shot-link'));
    fireEvent.click(await screen.findByTestId('shot-pick'));
    await waitFor(() => expect(thumbs()).toEqual(['s1']));
    fireEvent.click(screen.getByTestId('shot-thumb'));
    fireEvent.click(screen.getByTestId('shot-close'));
    expect(screen.queryByTestId('shot-view')).toBeNull();
  });

  it('unlinks from the thumbnail list without opening the viewer', async () => {
    render(<KeyScreenshots projectId="p1" keyId="k1" />);
    await waitFor(() => expect(thumbs()).toEqual(['s1']));
    const listUnlink = screen.getByTestId('shot-unlink');
    expect(listUnlink.textContent).toBe('Ontkoppelen');
    expect(screen.queryByTestId('shot-view')).toBeNull();
    fireEvent.click(listUnlink);
    await waitFor(() => expect(thumbs()).toEqual([]));
    expect(calls.at(-1)!.url).toBe('/api/projects/p1/screenshots?keyId=k1&screenshotId=s1');
    expect(calls.at(-1)!.init?.method).toBe('DELETE');
  });

  it('is part of the Context tab and follows the focused key', async () => {
    const key = {
      id: 'k1',
      identifier: 'hello',
      namespace: 'common',
      translations: { en: 'Hello' },
      meta: {},
    };
    const { rerender } = render(
      <KeyContextPanel
        projectId="p1"
        keyData={key}
        source="en"
        lang="en"
        onSaved={() => {}}
        screenshots={<KeyScreenshots projectId="p1" keyId="k1" />}
      />,
    );
    await waitFor(() => expect(thumbs()).toEqual(['s1']));
    fireEvent.click(screen.getByTestId('shot-thumb'));
    server.list = [];
    await act(async () => {
      rerender(
        <KeyContextPanel
          projectId="p1"
          keyData={{ ...key, id: 'k2' }}
          source="en"
          lang="en"
          onSaved={() => {}}
          screenshots={<KeyScreenshots projectId="p1" keyId="k2" />}
        />,
      );
    });
    await screen.findByText('Nog geen screenshot bij deze key.');
    expect(screen.queryByTestId('shot-view')).toBeNull();
    expect(calls.at(-1)!.url).toBe('/api/projects/p1/screenshots?keyId=k2');
  });
});
