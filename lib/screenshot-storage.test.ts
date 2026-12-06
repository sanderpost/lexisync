import { mkdtemp, mkdir, readFile, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const put = vi.fn();
const get = vi.fn();
vi.mock('@vercel/blob', () => ({
  put: (...a: unknown[]) => put(...a),
  get: (...a: unknown[]) => get(...a),
}));

const { putScreenshot, readScreenshot, screenshotBlobAccess } =
  await import('./screenshot-storage');
const cdnFiles = await import('@/app/api/cdn-files/[...path]/route');

const ENV = [
  'CDN_STORAGE',
  'CDN_DATA_DIR',
  'BLOB_READ_WRITE_TOKEN',
  'SCREENSHOT_BLOB_ACCESS',
  'SCREENSHOT_BLOB_READ_WRITE_TOKEN',
];
let saved: Record<string, string | undefined>;
let dir: string;
beforeEach(async () => {
  vi.clearAllMocks();
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  for (const k of ENV) delete process.env[k];
  dir = await mkdtemp(path.join(os.tmpdir(), 'lx-shots-'));
});
afterEach(async () => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  await rm(dir, { recursive: true, force: true });
});

describe('screenshot storage (ED-18)', () => {
  it('fs: private folder on the CDN volume, not served by /api/cdn-files', async () => {
    process.env.CDN_STORAGE = 'fs';
    process.env.CDN_DATA_DIR = dir;
    const p = '_private/screenshots/p1/s1.png';
    expect(await putScreenshot(p, Uint8Array.from([1, 2, 3]), 'image/png')).toBe(p);
    expect([...(await readFile(path.join(dir, p)))]).toEqual([1, 2, 3]);
    expect([...((await readScreenshot(p)) as Uint8Array)]).toEqual([1, 2, 3]);
    expect(await readScreenshot('_private/screenshots/p1/missing.png')).toBeNull();

    const serve = (parts: string[]) =>
      cdnFiles.GET(new Request('http://x'), { params: Promise.resolve({ path: parts }) });
    expect((await serve(['_private', 'screenshots', 'p1', 's1.png'])).status).toBe(404);
    expect((await serve(['.', '_private', 'screenshots', 'p1', 's1.png'])).status).toBe(404);
    expect((await serve(['%5Fprivate', 'screenshots', 'p1', 's1.png'])).status).toBe(404);
    // Public CDN files are still served.
    await mkdir(path.join(dir, 'cdn/p1'), { recursive: true });
    await writeFile(path.join(dir, 'cdn/p1/a.json'), '{"a":"b"}');
    const ok = await serve(['cdn', 'p1', 'a.json']);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('{"a":"b"}');
  });

  it('blob: access mode and token from env, random suffix, stream read', async () => {
    process.env.CDN_STORAGE = 'blob';
    await expect(putScreenshot('_private/x.png', new Uint8Array([1]), 'image/png')).rejects.toThrow(
      /BLOB_READ_WRITE_TOKEN/,
    );
    expect(await readScreenshot('_private/x.png')).toBeNull();

    process.env.BLOB_READ_WRITE_TOKEN = 'cdn-token';
    expect(screenshotBlobAccess()).toBe('public');
    put.mockResolvedValue({ pathname: '_private/x-AbC.png' });
    expect(await putScreenshot('_private/x.png', new Uint8Array([1]), 'image/png')).toBe(
      '_private/x-AbC.png',
    );
    expect(put.mock.calls[0][2]).toEqual({
      access: 'public',
      addRandomSuffix: true,
      contentType: 'image/png',
      token: 'cdn-token',
    });

    process.env.SCREENSHOT_BLOB_ACCESS = 'Private';
    process.env.SCREENSHOT_BLOB_READ_WRITE_TOKEN = 'shot-token';
    await putScreenshot('_private/y.png', new Uint8Array([1]), 'image/png');
    expect(put.mock.calls[1][2]).toMatchObject({ access: 'private', token: 'shot-token' });

    get.mockResolvedValueOnce({
      statusCode: 200,
      stream: new Response(new Uint8Array([7, 8])).body,
    });
    expect([...((await readScreenshot('_private/y-1.png')) as Uint8Array)]).toEqual([7, 8]);
    expect(get).toHaveBeenLastCalledWith('_private/y-1.png', {
      access: 'private',
      token: 'shot-token',
    });
    get.mockResolvedValueOnce(null);
    expect(await readScreenshot('gone')).toBeNull();
    get.mockResolvedValueOnce({ statusCode: 304, stream: null });
    expect(await readScreenshot('cached')).toBeNull();
  });
});
