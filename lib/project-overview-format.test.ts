import { describe, expect, it } from 'vitest';
import {
  buildCliSnippet,
  buildI18nextSnippet,
  buildReactSnippet,
  resolvePublicAppOrigin,
  resolvePublicCdnBase,
} from './project-overview-format';

describe('UX-05 connect snippets', () => {
  const opts = {
    projectId: 'proj_123',
    appOrigin: 'https://app.example.com/',
    cdnBase: 'https://cdn.example.com/',
    referenceLng: 'nl',
    firstNamespace: 'app',
  };

  it('builds CLI auth + sync commands with the real project id and public URL', () => {
    expect(buildCliSnippet(opts)).toBe(
      'npx lexisync auth https://app.example.com\nnpx lexisync sync -p proj_123 -f "./locales/{lng}.json"',
    );
  });

  it('builds a React snippet with required apiUrl and defaults to production', () => {
    const s = buildReactSnippet(opts);
    expect(s).toContain("import { createLexiSyncI18n } from 'lexisync-react';");
    expect(s).toContain("projectId: 'proj_123'");
    expect(s).toContain("apiUrl: 'https://app.example.com'");
    expect(s).toContain("cdnUrl: 'https://cdn.example.com'");
    expect(s).toContain("version: 'production'");
    expect(s).toContain("fallbackLng: 'nl'");
    expect(s).toContain("ns: ['app']");
    expect(buildReactSnippet({ ...opts, version: 'staging' })).toContain("version: 'staging'");
  });

  it('builds an i18next-http-backend snippet with the public CDN loadPath', () => {
    const s = buildI18nextSnippet({ ...opts, version: 'production' });
    expect(s).toContain("import HttpBackend from 'i18next-http-backend';");
    expect(s).toContain(
      "loadPath: 'https://cdn.example.com/proj_123/production/{{lng}}/{{ns}}.json'",
    );
    expect(s).toContain("lng: 'nl'");
    const d = buildI18nextSnippet({
      projectId: 'p',
      appOrigin: 'https://a',
      cdnBase: 'https://a/cdn',
    });
    expect(d).toContain("loadPath: 'https://a/cdn/p/production/{{lng}}/{{ns}}.json'");
    expect(d).toContain("defaultNS: 'common'");
  });

  it('resolves loopback server CDN bases against a public browser origin only', () => {
    expect(resolvePublicCdnBase('http://127.0.0.1:3000/cdn', 'https://lexisync.example.org')).toBe(
      'https://lexisync.example.org/cdn',
    );
    expect(resolvePublicCdnBase('http://localhost:3000/cdn/', 'https://lexisync.example.org')).toBe(
      'https://lexisync.example.org/cdn',
    );
    expect(resolvePublicCdnBase('http://[::1]:3000/cdn', 'https://lexisync.example.org')).toBe(
      'https://lexisync.example.org/cdn',
    );
    // Actually opened on localhost: keep the loopback URL.
    expect(resolvePublicCdnBase('http://localhost:3000/cdn', 'http://localhost:3000')).toBe(
      'http://localhost:3000/cdn',
    );
    // Configured public URL or dedicated CDN host wins.
    expect(resolvePublicCdnBase('https://cdn.example.com', 'https://lexisync.example.org')).toBe(
      'https://cdn.example.com',
    );
    // Server render (no browser origin yet) and unparsable values.
    expect(resolvePublicCdnBase('http://localhost:3000/cdn', null)).toBe(
      'http://localhost:3000/cdn',
    );
    expect(resolvePublicCdnBase('not a url', 'https://lexisync.example.org')).toBe('not a url');
  });

  it('resolves the public app origin from the browser, else from the CDN base', () => {
    expect(resolvePublicAppOrigin('https://cdn.example.com', 'https://app.example.com/')).toBe(
      'https://app.example.com',
    );
    expect(resolvePublicAppOrigin('https://app.example.com/cdn/', null)).toBe(
      'https://app.example.com',
    );
    expect(resolvePublicAppOrigin('https://cdn.example.com/', null)).toBe(
      'https://cdn.example.com',
    );
  });
});
