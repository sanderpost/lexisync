import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  blobTagPath,
  blobHashPath,
  blobLanguagesPath,
  publicCdnBase,
  appCdnSliceUrl,
  appCdnLanguagesUrl,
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
  });
});
