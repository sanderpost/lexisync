// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLiveUpdates } from './use-live-updates';

let urls: URLSearchParams[] = [];
let replies: (() => Promise<Response>)[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  urls = [];
  replies = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(new URL(url, 'http://x').searchParams);
      const r = replies.shift();
      return r ? r() : new Response(JSON.stringify({ changes: [], cursor: 'c', presence: [] }));
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const json =
  (b: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(b), { status });
const flush = () => act(async () => {});

describe('useLiveUpdates (ED-19)', () => {
  it('polls on start and every 15 s, not while hidden; pages while "more"', async () => {
    const onChanges = vi.fn();
    replies.push(
      json({ changes: [{ keyId: 'k1' }], cursor: 'c1', more: true, presence: [{ userId: 'u2' }] }),
      json({ changes: [], cursor: 'c2', presence: 'bad' }),
    );
    const { result } = renderHook(() => useLiveUpdates('p1', true, null, onChanges));
    await flush();
    expect(urls.map((u) => u.get('since'))).toEqual([null, 'c1']);
    expect(onChanges).toHaveBeenCalledTimes(1);
    expect(onChanges.mock.calls[0][0]).toEqual([{ keyId: 'k1' }]);
    expect(typeof onChanges.mock.calls[0][1]).toBe('number');
    expect(result.current.presence).toEqual([]);

    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(urls).toHaveLength(3);
    expect(urls[2].get('since')).toBe('c2');

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(urls).toHaveLength(3);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  it('stops paging after 10 rounds; errors and bad bodies are ignored', async () => {
    for (let i = 0; i < 12; i++)
      replies.push(json({ changes: [], cursor: `c${i}`, more: true, presence: [] }));
    renderHook(() => useLiveUpdates('p1', true, null, vi.fn()));
    await flush();
    expect(urls).toHaveLength(10);
    replies.length = 0;
    replies.push(json({}, 500), json({ nope: 1 }), async () => new Response('not json'));
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        vi.advanceTimersByTime(15_000);
      });
    }
    expect(urls).toHaveLength(13);
    (fetch as any).mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(urls).toHaveLength(13);
  });

  it('sends the edited cell at once (again after a running poll); disabled does nothing', async () => {
    let release!: () => void;
    replies.push(
      () =>
        new Promise<Response>((res) => {
          release = () =>
            res(
              new Response(
                JSON.stringify({ changes: [], cursor: 'c1', presence: [{ userId: 'u2' }] }),
              ),
            );
        }),
    );
    replies.push(json({ changes: [], cursor: 'c2', presence: [{ userId: 'u3' }] }));
    const { rerender, result } = renderHook(
      ({ editing, on }: { editing: string | null; on: boolean }) =>
        useLiveUpdates('p1', on, editing, vi.fn()),
      { initialProps: { editing: null as string | null, on: true } },
    );
    await flush();
    rerender({ editing: 'k1:nl', on: true });
    await flush();
    expect(urls).toHaveLength(1);
    await act(async () => release());
    await flush();
    expect(urls).toHaveLength(2);
    expect(urls[1].get('editing')).toBe('k1:nl');
    expect(result.current.presence).toEqual([{ userId: 'u3' }]);
    rerender({ editing: 'k1:nl', on: false });
    expect(result.current.presence).toEqual([]);
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(urls).toHaveLength(2);
  });
});
