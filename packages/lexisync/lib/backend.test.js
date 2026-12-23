import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LexiSyncBackend from './backend.js';

function jsonRes(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

describe('LexiSyncBackend', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes type and defaults options', () => {
    expect(LexiSyncBackend.type).toBe('backend');
    const b = new LexiSyncBackend({}, { projectId: 'p', lng: 'nl' });
    expect(b.type).toBe('backend');
    expect(b.options.version).toBe('latest');
    expect(b.options.referenceLng).toBe('nl');
    expect(b.options.sourceLng).toBe('nl'); // deprecated mirror
    expect(b.options.referenceLng).toBe('nl');
  });

  it('init merges options and defaults version', () => {
    const b = new LexiSyncBackend({}, { projectId: 'p', version: 'production' });
    b.init({}, { apiKey: 'sk' });
    expect(b.options.apiKey).toBe('sk');
    expect(b.options.version).toBe('production');
    b.options.version = undefined;
    b.init({}, {});
    expect(b.options.version).toBe('latest');
  });

  it('read requires projectId', () => {
    const b = new LexiSyncBackend({}, {});
    const cb = vi.fn();
    b.read('en', 'common', cb);
    expect(cb).toHaveBeenCalledWith(expect.any(Error), null);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('read uses latest when version is empty', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ ok: 1 }));
    const b = new LexiSyncBackend(
      {},
      { projectId: 'p', version: '', cdnUrl: 'https://cdn.example.com' },
    );
    const cb = vi.fn();
    b.read('en', 'common', cb);
    await vi.waitFor(() => expect(cb).toHaveBeenCalled());
    expect(String(fetch.mock.calls[0][0])).toContain('/latest/');
  });

  it('read success and failure', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    const b = new LexiSyncBackend(
      {},
      { projectId: 'p', version: 'production', cdnUrl: 'https://cdn.example.com' },
    );
    const cb = vi.fn();
    b.read('en', 'common', cb);
    await vi.waitFor(() => expect(cb).toHaveBeenCalled());
    expect(cb).toHaveBeenCalledWith(null, { a: '1' });

    fetch.mockResolvedValueOnce(jsonRes('missing', 404));
    const cb2 = vi.fn();
    b.read('en', 'common', cb2);
    await vi.waitFor(() => expect(cb2).toHaveBeenCalled());
    expect(cb2.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(cb2.mock.calls[0][1]).toBeNull();
  });

  it('create no-ops without apiKey/projectId', () => {
    const b = new LexiSyncBackend({}, { projectId: 'p' });
    b.create('en', 'common', 'k', 'v');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('create writes to sourceLng with fallback value coercion', async () => {
    fetch.mockResolvedValue(jsonRes({ ok: true }));
    const b = new LexiSyncBackend(
      {},
      { projectId: 'p', apiKey: 'sk', referenceLng: 'nl', apiUrl: 'https://x.example' },
    );
    b.create(undefined, 'common', 'k', undefined);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toContain('/api/translations');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      projectId: 'p',
      namespace: 'common',
      identifier: 'k',
      languageCode: 'nl',
      value: 'k',
    });
    expect(init.headers['x-api-key']).toBe('sk');

    b.create(['de'], undefined, 'k2', 42);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    const body2 = JSON.parse(fetch.mock.calls[1][1].body);
    expect(body2).toMatchObject({
      languageCode: 'de',
      namespace: 'default',
      value: '42',
    });
  });

  it('create logs warn on upsert failure', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ error: 'nope' }, 500));
    const warn = vi.fn();
    const b = new LexiSyncBackend(
      { logger: { warn } },
      { projectId: 'p', apiKey: 'sk', referenceLng: 'en', apiUrl: 'https://x.example' },
    );
    b.create('en', 'common', 'k', 'v');
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(warn.mock.calls[0][0]).toMatch(/saveMissing failed/);
  });

  it('create swallows errors without logger', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ error: 'nope' }, 500));
    const b = new LexiSyncBackend(
      {},
      { projectId: 'p', apiKey: 'sk', apiUrl: 'https://x.example' },
    );
    b.create('en', 'common', 'k', 'v');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    // no throw
  });

  it('create sends release (or saveMissingRelease) independently of version (SR-03)', async () => {
    fetch.mockResolvedValue(jsonRes({ ok: true }));
    const b = new LexiSyncBackend(
      {},
      {
        projectId: 'p',
        apiKey: 'sk',
        referenceLng: 'en',
        apiUrl: 'https://x.example',
        version: 'latest',
        release: '2.15.0',
      },
    );
    b.create('en', 'common', 'k', 'v');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(JSON.parse(fetch.mock.calls[0][1].body).release).toBe('2.15.0');

    const b2 = new LexiSyncBackend(
      {},
      {
        projectId: 'p',
        apiKey: 'sk',
        apiUrl: 'https://x.example',
        version: 'production',
        saveMissingRelease: '2.16.0',
      },
    );
    b2.create('en', 'common', 'k', 'v');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetch.mock.calls[1][1].body).release).toBe('2.16.0');
  });

  it('create omits release when not configured (SR-03)', async () => {
    fetch.mockResolvedValue(jsonRes({ ok: true }));
    const b = new LexiSyncBackend(
      {},
      { projectId: 'p', apiKey: 'sk', apiUrl: 'https://x.example' },
    );
    b.create('en', 'common', 'k', 'v');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty('release');
  });
});

describe('SR-05 preview option', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const read = (backend) =>
    new Promise((resolve, reject) => {
      const b = new LexiSyncBackend({}, backend);
      b.read('en', 'common', (err, data) => (err ? reject(err) : resolve(data)));
    });

  it('preview: true with a named release reads the preview route', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({ projectId: 'p1', apiUrl: 'https://x.example', version: '2.15.0', preview: true });
    expect(String(fetch.mock.calls[0][0])).toBe(
      'https://x.example/cdn/p1/2.15.0/preview/en/common',
    );
  });

  it('preview: true with version "latest" keeps the latest URL', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({ projectId: 'p1', apiUrl: 'https://x.example', version: 'latest', preview: true });
    expect(String(fetch.mock.calls[0][0])).toBe('https://x.example/cdn/p1/latest/en/common');
  });

  it('preview omitted or false keeps the published URL', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({ projectId: 'p1', apiUrl: 'https://x.example', version: '2.15.0' });
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({ projectId: 'p1', apiUrl: 'https://x.example', version: '2.15.0', preview: false });
    for (const call of fetch.mock.calls) {
      expect(String(call[0])).toBe('https://x.example/cdn/p1/2.15.0/en/common');
    }
  });
});

describe('VAR-04 variant options', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const read = (backend) =>
    new Promise((resolve, reject) => {
      const b = new LexiSyncBackend({}, backend);
      b.read('nl', 'app', (err, data) => (err ? reject(err) : resolve(data)));
    });
  const urls = () => fetch.mock.calls.map((c) => String(c[0]));

  it('variant reads the published variant bundle (app host + dedicated CDN host)', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({
      projectId: 'p1',
      apiUrl: 'https://x.example',
      version: '2.15.0',
      variant: 'tickets',
    });
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({
      projectId: 'p1',
      cdnUrl: 'https://cdn.example.com',
      version: '2.15.0',
      variant: 'tickets',
    });
    expect(urls()).toEqual([
      'https://x.example/cdn/p1/2.15.0/variants/tickets/nl/app',
      'https://cdn.example.com/p1/2.15.0/variants/tickets/nl/app.json',
    ]);
  });

  it('variant + preview: true reads the preview variant bundle', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({
      projectId: 'p1',
      apiUrl: 'https://x.example',
      version: '2.15.0',
      variant: 'tickets',
      preview: true,
    });
    expect(urls()).toEqual(['https://x.example/cdn/p1/2.15.0/preview/variants/tickets/nl/app']);
  });

  it('variant 404 falls back to Base by default', async () => {
    fetch.mockResolvedValueOnce(jsonRes({}, 404));
    fetch.mockResolvedValueOnce(jsonRes({ a: 'base' }));
    const data = await read({
      projectId: 'p1',
      apiUrl: 'https://x.example',
      version: '2.15.0',
      variant: 'tickets',
    });
    expect(data).toEqual({ a: 'base' });
    expect(urls()[1]).toBe('https://x.example/cdn/p1/2.15.0/nl/app');
  });

  it('variantFallback: false surfaces the 404', async () => {
    fetch.mockResolvedValueOnce(jsonRes('nf', 404));
    await expect(
      read({
        projectId: 'p1',
        apiUrl: 'https://x.example',
        version: '2.15.0',
        variant: 'tickets',
        variantFallback: false,
      }),
    ).rejects.toThrow(/nf/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('empty variant keeps the Base URL', async () => {
    fetch.mockResolvedValueOnce(jsonRes({ a: '1' }));
    await read({ projectId: 'p1', apiUrl: 'https://x.example', version: '2.15.0', variant: '  ' });
    expect(urls()).toEqual(['https://x.example/cdn/p1/2.15.0/nl/app']);
  });
});
