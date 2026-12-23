import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  blobTagPath,
  blobHashPath,
  blobLanguagesPath,
  publicCdnBase,
  appCdnSliceUrl,
  appCdnLanguagesUrl,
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
