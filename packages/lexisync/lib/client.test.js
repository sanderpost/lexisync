import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const client = require('./client.js');
const {
  MISSING_API_URL,
  resolveApiUrl,
  resolveCdnBase,
  rowsToResource,
  cdnUrl,
  cdnLanguagesUrl,
  getTranslations,
  getCdnLanguages,
  postSync,
  upsertTranslation,
  publishVersion,
  listVersions,
  discoverApi,
  getMe,
  listLanguages,
  addLanguage,
  downloadCatalog,
  reportMissing,
} = client;

describe('resolveApiUrl / resolveCdnBase', () => {
  const prev = { ...process.env };

  afterEach(() => {
    process.env = { ...prev };
    vi.unstubAllGlobals();
  });

  it('requires an apiUrl (no hosted default) and strips trailing slash', () => {
    delete process.env.LEXISYNC_API_URL;
    expect(() => resolveApiUrl()).toThrow(MISSING_API_URL);
    expect(() => resolveCdnBase()).toThrow(/apiUrl is required/);
    expect(resolveApiUrl('https://x.example/')).toBe('https://x.example');
  });

  it('reads LEXISYNC_API_URL', () => {
    process.env.LEXISYNC_API_URL = 'https://api.custom/';
    expect(resolveApiUrl()).toBe('https://api.custom');
  });

  it('resolveCdnBase prefers explicit cdnUrl, then env, then {apiUrl}/cdn', () => {
    expect(resolveCdnBase(undefined, 'https://cdn.custom/')).toBe('https://cdn.custom');
    process.env.LEXISYNC_CDN_URL = 'https://env-cdn/';
    expect(resolveCdnBase()).toBe('https://env-cdn');
    delete process.env.LEXISYNC_CDN_URL;
    expect(resolveCdnBase('https://lexisync.app')).toBe('https://lexisync.app/cdn');
    expect(resolveCdnBase('https://selfhosted.example')).toBe('https://selfhosted.example/cdn');
  });
});

describe('rowsToResource', () => {
  it('maps nested and flat rows; ignores empty', () => {
    expect(rowsToResource(null)).toEqual({});
    expect(
      rowsToResource([
        { key: { identifier: 'a' }, value: 'A' },
        { identifier: 'b', value: 'B' },
        { value: 'no-id' },
        { identifier: 'c' },
      ]),
    ).toEqual({ a: 'A', b: 'B', c: '' });
  });
});

describe('cdnUrl', () => {
  it('builds .json path on pure CDN host', () => {
    expect(
      cdnUrl({
        cdnUrl: 'https://cdn.example.com',
        projectId: 'p1',
        version: 'production',
        language: 'en',
        namespace: 'common',
      }),
    ).toBe('https://cdn.example.com/p1/production/en/common.json');
  });

  it('builds non-.json path when base ends with /cdn', () => {
    expect(
      cdnUrl({
        apiUrl: 'https://selfhosted.example',
        projectId: 'p1',
        version: 'latest',
        language: 'nl',
        namespace: 'app',
      }),
    ).toBe('https://selfhosted.example/cdn/p1/latest/nl/app');
  });

  it('defaults version/language/namespace', () => {
    const u = cdnUrl({ cdnUrl: 'https://cdn.example.com', projectId: 'p' });
    expect(u).toBe('https://cdn.example.com/p/latest/en/default.json');
  });
});

function mockFetchSequence(responses) {
  const fn = vi.fn();
  for (const r of responses) fn.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', fn);
  return fn;
}

function jsonRes(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

describe('getTranslations', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns CDN object on success', async () => {
    mockFetchSequence([jsonRes({ hello: 'world' })]);
    const data = await getTranslations({
      cdnUrl: 'https://cdn.example.com',
      projectId: 'p',
      namespace: 'common',
      language: 'en',
      version: 'production',
    });
    expect(data).toEqual({ hello: 'world' });
  });

  it('falls back to legacy array API for latest', async () => {
    mockFetchSequence([
      jsonRes({ error: 'nope' }, 404),
      jsonRes([{ identifier: 'k', value: 'v' }]),
    ]);
    const data = await getTranslations({
      apiUrl: 'https://lexisync.example.com',
      projectId: 'p',
      namespace: 'common',
      language: 'en',
      version: 'latest',
    });
    expect(data).toEqual({ k: 'v' });
  });

  it('throws on published version miss', async () => {
    mockFetchSequence([jsonRes('missing', 404)]);
    await expect(
      getTranslations({
        cdnUrl: 'https://cdn.example.com',
        projectId: 'p',
        namespace: 'common',
        language: 'en',
        version: 'production',
      }),
    ).rejects.toThrow(/GET catalog failed|missing/);
  });

  it('throws when legacy fallback fails', async () => {
    mockFetchSequence([jsonRes({}, 404), jsonRes('nope', 500)]);
    await expect(
      getTranslations({
        apiUrl: 'https://lexisync.example.com',
        projectId: 'p',
        namespace: 'common',
        language: 'en',
        version: 'latest',
      }),
    ).rejects.toThrow();
  });

  it('defaults version to latest when omitted', async () => {
    mockFetchSequence([jsonRes({ a: 1 })]);
    await getTranslations({
      cdnUrl: 'https://cdn.example.com',
      projectId: 'p',
      namespace: 'common',
      language: 'en',
    });
    expect(String(fetch.mock.calls[0][0])).toContain('/latest/');
  });
});

describe('write helpers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('postSync success + error (incl. empty error body)', async () => {
    mockFetchSequence([
      jsonRes({ ok: true }),
      jsonRes({}, 400), // no error field → status message
      {
        ok: false,
        status: 500,
        json: async () => {
          throw new Error('bad json');
        },
        text: async () => '',
      },
    ]);
    await expect(
      postSync({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', languageCode: 'en', data: {} }),
    ).resolves.toEqual({ ok: true });
    await expect(
      postSync({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', languageCode: 'en', data: {} }),
    ).rejects.toThrow(/Sync failed \(400\)/);
    await expect(
      postSync({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', languageCode: 'en', data: {} }),
    ).rejects.toThrow(/Sync failed \(500\)/);
  });

  it('upsertTranslation success + error', async () => {
    mockFetchSequence([jsonRes({ id: 1 }), jsonRes({ error: 'bad' }, 400)]);
    await expect(
      upsertTranslation({
        apiUrl: 'https://x',
        apiKey: 'k',
        projectId: 'p',
        namespace: 'c',
        identifier: 'i',
        languageCode: 'en',
        value: 'v',
      }),
    ).resolves.toEqual({ id: 1 });
    await expect(
      upsertTranslation({
        apiUrl: 'https://x',
        apiKey: 'k',
        projectId: 'p',
        namespace: 'c',
        identifier: 'i',
        languageCode: 'en',
        value: 'v',
      }),
    ).rejects.toThrow(/bad|Upsert failed/);
  });

  it('publishVersion success + error', async () => {
    mockFetchSequence([jsonRes({ version: 'production' }), jsonRes({ error: 'pub' }, 400)]);
    await expect(
      publishVersion({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', version: 'production' }),
    ).resolves.toEqual({ version: 'production' });
    await expect(
      publishVersion({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', version: 'production' }),
    ).rejects.toThrow(/pub|Publish failed/);
  });

  it('listVersions success + error', async () => {
    mockFetchSequence([jsonRes({ versions: ['production'] }), jsonRes({ error: 'x' }, 500)]);
    await expect(listVersions({ apiUrl: 'https://x', projectId: 'p' })).resolves.toEqual({
      versions: ['production'],
    });
    await expect(listVersions({ apiUrl: 'https://x', projectId: 'p' })).rejects.toThrow();
  });
});

describe('v1 helpers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('discover/getMe/listLanguages/addLanguage/download/reportMissing', async () => {
    mockFetchSequence([
      jsonRes({ ok: true }),
      jsonRes({ me: 1 }),
      jsonRes({ languages: ['en'] }),
      jsonRes({ code: 'nl' }),
      jsonRes({ catalog: {} }),
      jsonRes({ catalog: {} }), // download without language/namespace
      jsonRes({ created: 1 }),
      jsonRes({ created: 2 }), // reportMissing defaults
      jsonRes({ error: { message: 'denied' } }, 403),
      jsonRes({ error: 'plain' }, 400),
      jsonRes({}, 418), // no error field
    ]);

    await expect(discoverApi({ apiUrl: 'https://x' })).resolves.toEqual({ ok: true });
    await expect(getMe({ apiUrl: 'https://x', apiKey: 'k' })).resolves.toEqual({ me: 1 });
    await expect(
      listLanguages({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p' }),
    ).resolves.toEqual({
      languages: ['en'],
    });
    await expect(
      addLanguage({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', code: 'nl', name: 'NL' }),
    ).resolves.toEqual({ code: 'nl' });
    await expect(
      downloadCatalog({
        apiUrl: 'https://x',
        apiKey: 'k',
        projectId: 'p',
        language: 'en',
        namespace: 'c',
      }),
    ).resolves.toEqual({ catalog: {} });
    await expect(
      downloadCatalog({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p' }),
    ).resolves.toEqual({ catalog: {} });
    await expect(
      reportMissing({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', keys: ['a'] }),
    ).resolves.toEqual({ created: 1 });
    await expect(
      reportMissing({
        apiUrl: 'https://x',
        apiKey: 'k',
        projectId: 'p',
        namespace: 'app',
        languageCode: 'nl',
        keys: ['b'],
      }),
    ).resolves.toEqual({ created: 2 });

    await expect(getMe({ apiUrl: 'https://x', apiKey: 'k' })).rejects.toThrow(/denied/);
    await expect(getMe({ apiUrl: 'https://x', apiKey: 'k' })).rejects.toThrow(/plain/);
    await expect(getMe({ apiUrl: 'https://x', apiKey: 'k' })).rejects.toThrow(
      /Request failed \(418\)/,
    );
  });

  it('discoverApi without args uses LEXISYNC_API_URL, else throws', async () => {
    const prevUrl = process.env.LEXISYNC_API_URL;
    process.env.LEXISYNC_API_URL = 'https://lexisync.example.com';
    mockFetchSequence([jsonRes({ routes: [] })]);
    await expect(discoverApi()).resolves.toEqual({ routes: [] });
    delete process.env.LEXISYNC_API_URL;
    await expect(discoverApi()).rejects.toThrow(/apiUrl is required/);
    if (prevUrl !== undefined) process.env.LEXISYNC_API_URL = prevUrl;
  });
});

describe('branch coverage extras', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    // restore env
  });

  it('publishVersion/listVersions use status text when error body empty', async () => {
    mockFetchSequence([
      {
        ok: false,
        status: 502,
        json: async () => {
          throw new Error('x');
        },
        text: async () => '',
      },
      { ok: false, status: 503, json: async () => ({}), text: async () => '' },
    ]);
    await expect(
      publishVersion({ apiUrl: 'https://x', apiKey: 'k', projectId: 'p', version: 'production' }),
    ).rejects.toThrow(/Publish failed \(502\)/);
    await expect(listVersions({ apiUrl: 'https://x', projectId: 'p' })).rejects.toThrow(
      /List versions failed \(503\)/,
    );
  });

  it('listVersions tolerates a non-JSON error body', async () => {
    mockFetchSequence([
      {
        ok: false,
        status: 504,
        json: async () => {
          throw new Error('not json');
        },
      },
    ]);
    await expect(listVersions({ apiUrl: 'https://x', projectId: 'p' })).rejects.toThrow(
      /List versions failed \(504\)/,
    );
  });

  it('v1Fetch stringifies non-string error objects', async () => {
    mockFetchSequence([jsonRes({ error: { code: 1, nested: true } }, 400)]);
    await expect(getMe({ apiUrl: 'https://x', apiKey: 'k' })).rejects.toThrow(/nested/);
  });

  it('getTranslations ignores CDN payload that is an array or has error', async () => {
    // array payload → not plain object map → fallback for latest
    mockFetchSequence([
      jsonRes([{ identifier: 'x', value: '1' }]),
      jsonRes([{ identifier: 'x', value: '1' }]),
    ]);
    const data = await getTranslations({
      apiUrl: 'https://lexisync.example.com',
      projectId: 'p',
      namespace: 'common',
      language: 'en',
      version: 'latest',
    });
    expect(data).toEqual({ x: '1' });

    // object with error field on production → throw
    mockFetchSequence([jsonRes({ error: 'nope' }, 200)]);
    await expect(
      getTranslations({
        cdnUrl: 'https://cdn.example.com',
        projectId: 'p',
        namespace: 'common',
        language: 'en',
        version: 'production',
      }),
    ).rejects.toThrow();
  });

  it('upsertTranslation empty error body uses status', async () => {
    mockFetchSequence([{ ok: false, status: 409, json: async () => ({}), text: async () => '' }]);
    await expect(
      upsertTranslation({
        apiUrl: 'https://x',
        apiKey: 'k',
        projectId: 'p',
        namespace: 'c',
        identifier: 'i',
        languageCode: 'en',
        value: 'v',
      }),
    ).rejects.toThrow(/Upsert failed \(409\)/);
  });

  it('upsertTranslation non-JSON error body still reports the status', async () => {
    // A gateway/proxy 502 or an HTML error page makes res.json() reject, so
    // the `.catch(() => ({}))` guard fires and we must still surface the
    // status rather than an opaque "Unexpected token < in JSON" TypeError.
    mockFetchSequence([
      {
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON at position 0');
        },
        text: async () => '<html>Bad Gateway</html>',
      },
    ]);
    await expect(
      upsertTranslation({
        apiUrl: 'https://x',
        apiKey: 'k',
        projectId: 'p',
        namespace: 'c',
        identifier: 'i',
        languageCode: 'en',
        value: 'v',
      }),
    ).rejects.toThrow(/Upsert failed \(502\)/);
  });

  it('resolveCdnBase without process.env.LEXISYNC_CDN_URL uses api host rules', () => {
    const prev = process.env.LEXISYNC_CDN_URL;
    delete process.env.LEXISYNC_CDN_URL;
    expect(resolveCdnBase('https://other.example.com')).toBe('https://other.example.com/cdn');
    if (prev !== undefined) process.env.LEXISYNC_CDN_URL = prev;
  });

  it('getTranslations empty error bodies use status fallbacks', async () => {
    mockFetchSequence([
      jsonRes({}, 404),
      { ok: false, status: 500, json: async () => ({}), text: async () => '' },
    ]);
    await expect(
      getTranslations({
        apiUrl: 'https://lexisync.example.com',
        projectId: 'p',
        namespace: 'common',
        language: 'en',
        version: 'latest',
      }),
    ).rejects.toThrow(/GET translations failed \(500\)/);

    mockFetchSequence([{ ok: false, status: 404, json: async () => ({}), text: async () => '' }]);
    await expect(
      getTranslations({
        cdnUrl: 'https://cdn.example.com',
        projectId: 'p',
        namespace: 'common',
        language: 'en',
        version: 'production',
      }),
    ).rejects.toThrow(/GET catalog failed \(404\)/);
  });

  it('getTranslations without namespace omits query param on legacy', async () => {
    mockFetchSequence([jsonRes({}, 404), jsonRes([{ identifier: 'a', value: '1' }])]);
    const data = await getTranslations({
      apiUrl: 'https://lexisync.example.com',
      projectId: 'p',
      language: 'en',
      version: 'latest',
    });
    expect(data).toEqual({ a: '1' });
    const legacyUrl = String(fetch.mock.calls[1][0]);
    expect(legacyUrl).not.toContain('namespace=');
  });
});

describe('SR-05 preview URL generation', () => {
  it('preview + named release inserts /preview after the version (app /cdn base)', () => {
    expect(
      cdnUrl({
        apiUrl: 'https://selfhosted.example',
        projectId: 'p1',
        version: '2.15.0',
        language: 'nl',
        namespace: 'app',
        preview: true,
      }),
    ).toBe('https://selfhosted.example/cdn/p1/2.15.0/preview/nl/app');
  });

  it('preview + named release inserts /preview on a dedicated CDN host (.json)', () => {
    expect(
      cdnUrl({
        cdnUrl: 'https://cdn.example.com',
        projectId: 'p1',
        version: '2.15.0',
        language: 'en',
        namespace: 'common',
        preview: true,
      }),
    ).toBe('https://cdn.example.com/p1/2.15.0/preview/en/common.json');
  });

  it('preview is ignored for version "latest" (and when version is omitted)', () => {
    expect(
      cdnUrl({ apiUrl: 'https://x.example', projectId: 'p1', version: 'latest', preview: true }),
    ).toBe('https://x.example/cdn/p1/latest/en/default');
    expect(cdnUrl({ apiUrl: 'https://x.example', projectId: 'p1', preview: true })).toBe(
      'https://x.example/cdn/p1/latest/en/default',
    );
  });

  it('preview false or omitted keeps existing URLs', () => {
    const base = { apiUrl: 'https://x.example', projectId: 'p1', version: '2.15.0' };
    expect(cdnUrl(base)).toBe('https://x.example/cdn/p1/2.15.0/en/default');
    expect(cdnUrl({ ...base, preview: false })).toBe('https://x.example/cdn/p1/2.15.0/en/default');
    expect(cdnUrl({ ...base, preview: 'true' })).toBe('https://x.example/cdn/p1/2.15.0/en/default');
  });

  it('getTranslations requests the preview URL when preview is true', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ a: '1' }),
      text: async () => '',
    }));
    vi.stubGlobal('fetch', fetchMock);
    await getTranslations({
      apiUrl: 'https://x.example',
      projectId: 'p1',
      namespace: 'common',
      language: 'en',
      version: '2.15.0',
      preview: true,
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://x.example/cdn/p1/2.15.0/preview/en/common',
    );
    vi.unstubAllGlobals();
  });
});

describe('VAR-04 variant URL generation', () => {
  const app = { apiUrl: 'https://selfhosted.example', projectId: 'p1', version: '2.15.0' };
  const cdn = { cdnUrl: 'https://cdn.example.com', projectId: 'p1', version: '2.15.0' };
  const slice = { language: 'nl', namespace: 'app' };

  it('omitted, empty or whitespace-only variant keeps Base URLs unchanged', () => {
    for (const variant of [undefined, '', '   ']) {
      expect(cdnUrl({ ...app, ...slice, variant })).toBe(
        'https://selfhosted.example/cdn/p1/2.15.0/nl/app',
      );
      expect(cdnUrl({ ...cdn, ...slice, variant })).toBe(
        'https://cdn.example.com/p1/2.15.0/nl/app.json',
      );
      expect(cdnUrl({ ...app, ...slice, variant, preview: true })).toBe(
        'https://selfhosted.example/cdn/p1/2.15.0/preview/nl/app',
      );
      expect(cdnLanguagesUrl({ ...app, variant })).toBe(
        'https://selfhosted.example/cdn/p1/2.15.0/languages',
      );
    }
  });

  it('published variant URLs on the app host and dedicated CDN host (bundle + languages)', () => {
    expect(cdnUrl({ ...app, ...slice, variant: 'tickets' })).toBe(
      'https://selfhosted.example/cdn/p1/2.15.0/variants/tickets/nl/app',
    );
    expect(cdnUrl({ ...cdn, ...slice, variant: 'tickets' })).toBe(
      'https://cdn.example.com/p1/2.15.0/variants/tickets/nl/app.json',
    );
    expect(cdnLanguagesUrl({ ...app, variant: 'tickets' })).toBe(
      'https://selfhosted.example/cdn/p1/2.15.0/variants/tickets/languages',
    );
    expect(cdnLanguagesUrl({ ...cdn, variant: 'tickets' })).toBe(
      'https://cdn.example.com/p1/2.15.0/variants/tickets/languages',
    );
  });

  it('preview + variant URLs keep the preview segment before /variants', () => {
    expect(cdnUrl({ ...app, ...slice, variant: 'tickets', preview: true })).toBe(
      'https://selfhosted.example/cdn/p1/2.15.0/preview/variants/tickets/nl/app',
    );
    expect(cdnUrl({ ...cdn, ...slice, variant: 'tickets', preview: true })).toBe(
      'https://cdn.example.com/p1/2.15.0/preview/variants/tickets/nl/app.json',
    );
    expect(cdnLanguagesUrl({ ...app, variant: 'tickets', preview: true })).toBe(
      'https://selfhosted.example/cdn/p1/2.15.0/preview/variants/tickets/languages',
    );
    expect(cdnLanguagesUrl({ ...cdn, variant: 'tickets', preview: true })).toBe(
      'https://cdn.example.com/p1/2.15.0/preview/variants/tickets/languages',
    );
  });

  it('trims and URL-encodes the variant segment', () => {
    expect(cdnUrl({ ...app, ...slice, variant: '  ac me/x  ' })).toBe(
      'https://selfhosted.example/cdn/p1/2.15.0/variants/ac%20me%2Fx/nl/app',
    );
    expect(cdnLanguagesUrl({ ...cdn, variant: 'a b' })).toBe(
      'https://cdn.example.com/p1/2.15.0/variants/a%20b/languages',
    );
  });

  it('variant is ignored for version "latest" (same convention as preview)', () => {
    expect(cdnUrl({ ...app, ...slice, version: 'latest', variant: 'tickets' })).toBe(
      'https://selfhosted.example/cdn/p1/latest/nl/app',
    );
    expect(cdnUrl({ ...app, ...slice, version: undefined, variant: 'tickets' })).toBe(
      'https://selfhosted.example/cdn/p1/latest/nl/app',
    );
  });

  it('Base languages URLs are unchanged without a variant (incl. preview)', () => {
    expect(cdnLanguagesUrl(cdn)).toBe('https://cdn.example.com/p1/2.15.0/languages');
    expect(cdnLanguagesUrl({ ...app, preview: true })).toBe(
      'https://selfhosted.example/cdn/p1/2.15.0/preview/languages',
    );
  });
});

describe('VAR-04 variant 404 fallback to Base', () => {
  afterEach(() => vi.unstubAllGlobals());
  const base = {
    apiUrl: 'https://selfhosted.example',
    projectId: 'p1',
    namespace: 'app',
    language: 'nl',
    version: '2.15.0',
    variant: 'tickets',
  };
  const urls = (fn) => fn.mock.calls.map((c) => String(c[0]));

  it('bundle: 404 on the variant falls back once to Base (fallback omitted = default true)', async () => {
    const f = mockFetchSequence([jsonRes({ error: 'nf' }, 404), jsonRes({ a: 'base' })]);
    expect(await getTranslations(base)).toEqual({ a: 'base' });
    expect(urls(f)).toEqual([
      'https://selfhosted.example/cdn/p1/2.15.0/variants/tickets/nl/app',
      'https://selfhosted.example/cdn/p1/2.15.0/nl/app',
    ]);
  });

  it('bundle: variantFallback: true falls back, keeping preview mode', async () => {
    const f = mockFetchSequence([jsonRes({}, 404), jsonRes({ a: 'preview-base' })]);
    expect(await getTranslations({ ...base, preview: true, variantFallback: true })).toEqual({
      a: 'preview-base',
    });
    expect(urls(f)).toEqual([
      'https://selfhosted.example/cdn/p1/2.15.0/preview/variants/tickets/nl/app',
      'https://selfhosted.example/cdn/p1/2.15.0/preview/nl/app',
    ]);
  });

  it('bundle: returns the variant bundle when it exists (no Base request)', async () => {
    const f = mockFetchSequence([jsonRes({ a: 'variant' })]);
    expect(await getTranslations(base)).toEqual({ a: 'variant' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('bundle: variantFallback: false surfaces the 404 without falling back', async () => {
    const f = mockFetchSequence([jsonRes('missing', 404)]);
    await expect(getTranslations({ ...base, variantFallback: false })).rejects.toThrow(/missing/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('bundle: non-404 errors (500) do not fall back', async () => {
    const f = mockFetchSequence([jsonRes('boom', 500)]);
    await expect(getTranslations(base)).rejects.toThrow(/boom/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('bundle: network failures do not fall back', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', f);
    await expect(getTranslations(base)).rejects.toThrow(/fetch failed/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('bundle: Base 404 after fallback surfaces the Base error (no loop)', async () => {
    const f = mockFetchSequence([jsonRes('nf', 404), jsonRes('base missing', 404)]);
    await expect(getTranslations(base)).rejects.toThrow(/base missing/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('languages: 404 on the variant falls back once to Base languages', async () => {
    const f = mockFetchSequence([jsonRes({}, 404), jsonRes({ languages: ['en', 'nl'] })]);
    expect(
      await getCdnLanguages({
        cdnUrl: 'https://cdn.example.com',
        projectId: 'p1',
        version: '2.15.0',
        variant: 'tickets',
      }),
    ).toEqual({ languages: ['en', 'nl'] });
    expect(urls(f)).toEqual([
      'https://cdn.example.com/p1/2.15.0/variants/tickets/languages',
      'https://cdn.example.com/p1/2.15.0/languages',
    ]);
  });

  it('languages: preview variant 404 falls back to preview Base languages', async () => {
    const f = mockFetchSequence([jsonRes({}, 404), jsonRes({ languages: ['en'] })]);
    await getCdnLanguages({ ...base, preview: true });
    expect(urls(f)).toEqual([
      'https://selfhosted.example/cdn/p1/2.15.0/preview/variants/tickets/languages',
      'https://selfhosted.example/cdn/p1/2.15.0/preview/languages',
    ]);
  });

  it('languages: variantFallback: false surfaces the 404', async () => {
    const f = mockFetchSequence([jsonRes('nf', 404)]);
    await expect(getCdnLanguages({ ...base, variantFallback: false })).rejects.toThrow(/nf/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('languages: non-404 errors do not fall back; success returns the variant listing', async () => {
    const f = mockFetchSequence([jsonRes('boom', 500)]);
    await expect(getCdnLanguages(base)).rejects.toThrow(/boom/);
    expect(f).toHaveBeenCalledTimes(1);

    const f2 = mockFetchSequence([jsonRes({ languages: ['de'] })]);
    expect(await getCdnLanguages(base)).toEqual({ languages: ['de'] });
    expect(f2).toHaveBeenCalledTimes(1);
  });

  it('languages: empty error body uses the status in the message', async () => {
    mockFetchSequence([{ ok: false, status: 503, json: async () => ({}), text: async () => '' }]);
    await expect(getCdnLanguages({ ...base, variant: undefined })).rejects.toThrow(
      /GET languages failed \(503\)/,
    );
  });
});
