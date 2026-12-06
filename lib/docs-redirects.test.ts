import { describe, expect, it } from 'vitest';
import {
  DOCS_SITE_ORIGIN,
  DOCS_SITE_PATHS,
  docsSiteRedirects,
  docsSiteUrl,
  mapDocsPathToDocsSite,
} from './docs-redirects';

describe('docsSiteUrl', () => {
  it('returns the docs home with a trailing slash', () => {
    expect(docsSiteUrl()).toBe('https://lexisync.app/');
    expect(docsSiteUrl('/')).toBe('https://lexisync.app/');
    expect(docsSiteUrl('')).toBe('https://lexisync.app/');
  });

  it('normalizes a path to the canonical trailing-slash URL', () => {
    expect(docsSiteUrl('/cdn')).toBe('https://lexisync.app/cdn/');
    expect(docsSiteUrl('cdn')).toBe('https://lexisync.app/cdn/');
    expect(docsSiteUrl('/cdn/')).toBe('https://lexisync.app/cdn/');
    expect(docsSiteUrl('/self-hosting/configuration')).toBe(
      'https://lexisync.app/self-hosting/configuration/',
    );
  });
});

describe('mapDocsPathToDocsSite', () => {
  it('maps /docs and /docs/ to the docs home', () => {
    expect(mapDocsPathToDocsSite('/docs')).toBe('https://lexisync.app/');
    expect(mapDocsPathToDocsSite('/docs/')).toBe('https://lexisync.app/');
  });

  it('maps every live docs-site path under /docs to the matching page', () => {
    for (const path of DOCS_SITE_PATHS) {
      if (path === '/') continue;
      expect(mapDocsPathToDocsSite(`/docs${path}`)).toBe(docsSiteUrl(path));
      expect(mapDocsPathToDocsSite(`/docs${path}/`)).toBe(docsSiteUrl(path));
    }
  });

  it('maps retired and unknown slugs to the docs home', () => {
    expect(mapDocsPathToDocsSite('/docs/plans')).toBe('https://lexisync.app/');
    expect(mapDocsPathToDocsSite('/docs/billing')).toBe('https://lexisync.app/');
    expect(mapDocsPathToDocsSite('/docs/not-a-page')).toBe('https://lexisync.app/');
    expect(mapDocsPathToDocsSite('/docs/self-hosting')).toBe('https://lexisync.app/');
  });

  it('maps non-docs pathnames to the docs home', () => {
    expect(mapDocsPathToDocsSite('')).toBe('https://lexisync.app/');
    expect(mapDocsPathToDocsSite('/')).toBe('https://lexisync.app/');
    expect(mapDocsPathToDocsSite('/projects')).toBe('https://lexisync.app/');
  });
});

describe('docsSiteRedirects', () => {
  const redirects = docsSiteRedirects();

  it('permanently redirects /docs to the docs home', () => {
    expect(redirects[0]).toEqual({
      source: '/docs',
      destination: 'https://lexisync.app/',
      permanent: true,
    });
  });

  it('lists a specific permanent mapping for every docs-site path except home', () => {
    const bySource = new Map(redirects.map((r) => [r.source, r]));
    for (const path of DOCS_SITE_PATHS) {
      if (path === '/') continue;
      const entry = bySource.get(`/docs${path}`);
      expect(entry).toEqual({
        source: `/docs${path}`,
        destination: docsSiteUrl(path),
        permanent: true,
      });
    }
  });

  it('ends with a catch-all to the docs home so unknown slugs 308 there', () => {
    expect(redirects.at(-1)).toEqual({
      source: '/docs/:path*',
      destination: 'https://lexisync.app/',
      permanent: true,
    });
  });

  it('puts the catch-all after specific mappings (first-match order)', () => {
    const catchAllIndex = redirects.findIndex((r) => r.source === '/docs/:path*');
    expect(catchAllIndex).toBe(redirects.length - 1);
    expect(catchAllIndex).toBeGreaterThan(0);
    expect(redirects.slice(0, catchAllIndex).every((r) => r.source !== '/docs/:path*')).toBe(true);
  });

  it('uses only lexisync.app destinations and permanent: true (308)', () => {
    for (const r of redirects) {
      expect(r.permanent).toBe(true);
      expect(r.destination.startsWith(DOCS_SITE_ORIGIN)).toBe(true);
    }
  });
});
