import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  blobTagPath,
  blobHashPath,
  blobLanguagesPath,
  publicCdnBase,
  appCdnSliceUrl,
  appCdnLanguagesUrl,
  publicCdnBaseForRequest,
  publicCdnSliceUrl,
  isSafeCdnSegment,
  internalAppOrigin,
} from './cdn-paths';

describe('blob paths', () => {
  it('builds tag / hash / languages paths', () => {
    expect(blobTagPath('p1', 'production', 'en', 'common')).toBe(
      'cdn/p1/production/en/common.json',
    );
    expect(blobHashPath('p1', 'production', 'en', 'common', 'abc123')).toBe(
      'cdn/p1/immutable/abc123/en/common.json',
    );
    expect(blobLanguagesPath('p1', 'production')).toBe('cdn/p1/production/_languages.json');
  });

  it('builds variant tag / hash / languages paths while keeping Base unchanged', () => {
    expect(blobTagPath('p1', 'production', 'en', 'common', '')).toBe(
      'cdn/p1/production/en/common.json',
    );
    expect(blobTagPath('p1', 'production', 'en', 'common', 'tickets')).toBe(
      'cdn/p1/production/variants/tickets/en/common.json',
    );
    expect(blobHashPath('p1', 'production', 'en', 'common', 'abc123', 'tickets')).toBe(
      'cdn/p1/immutable/abc123/variants/tickets/en/common.json',
    );
    expect(blobLanguagesPath('p1', 'production', 'tickets')).toBe(
      'cdn/p1/production/variants/tickets/_languages.json',
    );
  });
});

describe('public URLs', () => {
  const prev = { ...process.env };

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_CDN_URL;
    delete process.env.CDN_URL;
  });

  afterEach(() => {
    process.env = { ...prev };
  });

  it('defaults to {app}/cdn (no hosted default)', () => {
    expect(publicCdnBase()).toBe('http://localhost:3000/cdn');
    process.env.APP_URL = 'https://i18n.example.com/';
    expect(publicCdnBase()).toBe('https://i18n.example.com/cdn');
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
    expect(publicCdnBase()).toBe('https://app.example.com/cdn');
  });

  it('honours NEXT_PUBLIC_CDN_URL and strips trailing slash', () => {
    process.env.NEXT_PUBLIC_CDN_URL = 'https://cdn.example.com/';
    expect(publicCdnBase()).toBe('https://cdn.example.com');
  });

  it('falls back to CDN_URL', () => {
    process.env.CDN_URL = 'https://edge.example.com';
    expect(publicCdnBase()).toBe('https://edge.example.com');
  });

  it('builds slice + languages URLs', () => {
    process.env.NEXT_PUBLIC_CDN_URL = 'https://cdn.example.com';
    expect(appCdnSliceUrl('p1', 'production', 'nl', 'common')).toBe(
      'https://cdn.example.com/p1/production/nl/common.json',
    );
    expect(appCdnSliceUrl('p1', 'production', 'nl', 'common', { hash: 'deadbeef' })).toBe(
      'https://cdn.example.com/p1/immutable/deadbeef/nl/common.json',
    );
    expect(appCdnLanguagesUrl('p1', 'production')).toBe(
      'https://cdn.example.com/p1/production/languages',
    );
    expect(appCdnSliceUrl('p1', 'production', 'nl', 'common', { variantSlug: 'acme' })).toBe(
      'https://cdn.example.com/p1/production/variants/acme/nl/common.json',
    );
    expect(
      appCdnSliceUrl('p1', 'production', 'nl', 'common', { hash: 'deadbeef', variantSlug: 'acme' }),
    ).toBe('https://cdn.example.com/p1/immutable/deadbeef/variants/acme/nl/common.json');
    expect(appCdnLanguagesUrl('p1', 'production', 'acme')).toBe(
      'https://cdn.example.com/p1/production/variants/acme/languages',
    );
  });
});

describe('isSafeCdnSegment', () => {
  it('accepts normal ids, tags, locales and namespaces', () => {
    for (const v of [
      'clx123abc',
      'production',
      '1.0.0',
      'v2-rc.1',
      'en',
      'zh-Hans',
      'pt_BR',
      'common',
      'my ns',
    ]) {
      expect(isSafeCdnSegment(v)).toBe(true);
    }
  });

  it('rejects traversal and URL-structure characters', () => {
    for (const v of [
      '',
      '.',
      '..',
      'a/b',
      '..\\x',
      'a?b',
      'a#b',
      'a%2Fb',
      'a\nb',
      'a\u0000b',
      'x'.repeat(257),
    ]) {
      expect(isSafeCdnSegment(v)).toBe(false);
    }
  });
});

describe('internalAppOrigin', () => {
  const prev = { ...process.env };
  afterEach(() => {
    process.env = { ...prev };
  });

  it('prefers INTERNAL_APP_URL, then NEXT_PUBLIC_APP_URL, then loopback', () => {
    process.env.INTERNAL_APP_URL = 'http://internal:3000/';
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
    expect(internalAppOrigin()).toBe('http://internal:3000');
    delete process.env.INTERNAL_APP_URL;
    expect(internalAppOrigin()).toBe('https://app.example.com');
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(internalAppOrigin()).toBe('http://127.0.0.1:3000');
  });
});

describe('publicCdnBaseForRequest (BUG-06)', () => {
  const prev = { ...process.env };
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_CDN_URL;
    delete process.env.CDN_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.APP_URL;
  });
  afterEach(() => {
    process.env = { ...prev };
  });
  const req = (url: string, headers: Record<string, string> = {}) => ({
    url,
    headers: new Headers(headers),
  });

  it('uses the dedicated CDN host first', () => {
    process.env.NEXT_PUBLIC_CDN_URL = 'https://cdn.example.com/';
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
    expect(publicCdnBaseForRequest(req('http://127.0.0.1:3000/api/publish'))).toBe(
      'https://cdn.example.com',
    );
  });

  it('uses the configured app URL before proxy headers', () => {
    process.env.APP_URL = 'https://app.example.com/';
    expect(
      publicCdnBaseForRequest(req('http://127.0.0.1:3000/x', { 'x-forwarded-host': 'p.example' })),
    ).toBe('https://app.example.com/cdn');
    process.env.NEXT_PUBLIC_APP_URL = 'https://public.example.com';
    expect(publicCdnBaseForRequest(null)).toBe('https://public.example.com/cdn');
  });

  it('uses x-forwarded-host + x-forwarded-proto (first value of a list)', () => {
    expect(
      publicCdnBaseForRequest(
        req('http://127.0.0.1:3000/api/publish', {
          'x-forwarded-host': 'lexisync.example.com, internal',
          'x-forwarded-proto': 'https, http',
        }),
      ),
    ).toBe('https://lexisync.example.com/cdn');
    expect(
      publicCdnBaseForRequest(
        req('http://127.0.0.1:3000/api/publish', { 'x-forwarded-host': 'lx.local' }),
      ),
    ).toBe('https://lx.local/cdn');
  });

  it('falls back to Origin, then the request URL origin, then the default', () => {
    expect(
      publicCdnBaseForRequest(
        req('http://127.0.0.1:3000/api/publish', { origin: 'https://ui.example.com' }),
      ),
    ).toBe('https://ui.example.com/cdn');
    expect(publicCdnBaseForRequest(req('http://localhost:3000/api/publish'))).toBe(
      'http://localhost:3000/cdn',
    );
    expect(publicCdnBaseForRequest(req('not a url'))).toBe('http://localhost:3000/cdn');
    expect(publicCdnBaseForRequest()).toBe('http://localhost:3000/cdn');
  });

  it('builds slice URLs on an explicit base', () => {
    const base = 'https://x.example/cdn';
    expect(publicCdnSliceUrl(base, 'p1', 'production', 'en', 'common')).toBe(
      'https://x.example/cdn/p1/production/en/common.json',
    );
    expect(publicCdnSliceUrl(base, 'p1', 'production', 'en', 'common', { hash: 'h1' })).toBe(
      'https://x.example/cdn/p1/immutable/h1/en/common.json',
    );
    expect(
      publicCdnSliceUrl(base, 'p1', 'production', 'en', 'common', { variantSlug: 'acme' }),
    ).toBe('https://x.example/cdn/p1/production/variants/acme/en/common.json');
    expect(
      publicCdnSliceUrl(base, 'p1', 'production', 'en', 'common', {
        hash: 'h1',
        variantSlug: 'acme',
      }),
    ).toBe('https://x.example/cdn/p1/immutable/h1/variants/acme/en/common.json');
  });
});
