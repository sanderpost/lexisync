/** BUG-06: immutable hash route serves self-hosted fs storage with immutable caching. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/wait-until', () => ({ waitUntil: () => undefined }));

const ENV_KEYS = [
  'BLOB_PUBLIC_BASE_URL',
  'INTERNAL_APP_URL',
  'NEXT_PUBLIC_APP_URL',
  'CDN_STORAGE',
] as const;
const saved: Record<string, string | undefined> = {};
const fetchMock = vi.fn();

beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const ctx = (p: Record<string, string>) => ({ params: Promise.resolve(p) }) as never;

describe('GET /cdn/:projectId/immutable/:hash/:lng/:ns (BUG-06)', () => {
  it('serves fs storage via the internal file route with immutable cache headers', async () => {
    process.env.CDN_STORAGE = 'fs';
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('/api/internal/cdn-hit')) return new Response('{}');
      return new Response('{"a":"A"}', { status: 200, headers: { etag: '"e1"' } });
    });
    const { GET } = await import('./route');
    const res = await GET(
      new Request('https://lexisync.example.com/cdn/p1/immutable/abc123/en/common.json'),
      ctx({ projectId: 'p1', hash: 'abc123', lng: 'en', ns: 'common.json' }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"a":"A"}');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('etag')).toBe('"e1"');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://127.0.0.1:3000/api/cdn-files/cdn/p1/immutable/abc123/en/common.json',
    );
  });

  it('returns 404 for a missing object and 400 for unsafe segments', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 404 }));
    const { GET, OPTIONS } = await import('./route');
    const missing = await GET(
      new Request('http://localhost:3000/cdn/p1/immutable/abc/en/common'),
      ctx({ projectId: 'p1', hash: 'abc', lng: 'en', ns: 'common' }),
    );
    expect(missing.status).toBe(404);
    const bad = await GET(
      new Request('http://localhost:3000/cdn/p1/immutable/abc/en/common'),
      ctx({ projectId: '..', hash: 'abc', lng: 'en', ns: 'common' }),
    );
    expect(bad.status).toBe(400);
    expect((await OPTIONS()).status).toBe(204);
  });

  it('returns 502 when storage fails', async () => {
    fetchMock.mockResolvedValue(new Response('err', { status: 500 }));
    const { GET } = await import('./route');
    const res = await GET(
      new Request('http://localhost:3000/cdn/p1/immutable/abc/en/common'),
      ctx({ projectId: 'p1', hash: 'abc', lng: 'en', ns: 'common' }),
    );
    expect(res.status).toBe(502);
  });

  it('uses blob storage when BLOB_PUBLIC_BASE_URL is configured', async () => {
    process.env.BLOB_PUBLIC_BASE_URL = 'https://blob.example.com/';
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    const { GET } = await import('./route');
    const res = await GET(
      new Request('http://localhost:3000/cdn/p1/immutable/abc/en/common'),
      ctx({ projectId: 'p1', hash: 'abc', lng: 'en', ns: 'common' }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://blob.example.com/cdn/p1/immutable/abc/en/common.json',
    );
  });
});
