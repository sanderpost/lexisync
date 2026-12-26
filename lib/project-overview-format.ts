/** Pure CDN & SDK formatting helpers safe for client components (no Prisma import). */

export function buildCdnSliceTemplate(
  cdnBase: string,
  projectId: string,
  version: string,
  lng: string,
  ns: string,
): string {
  return `${cdnBase.replace(/\/$/, '')}/${projectId}/${version}/${lng}/${ns}.json`;
}

export function buildSdkSnippet(opts: {
  projectId: string;
  cdnBase: string;
  version?: string;
  referenceLng?: string;
  firstNamespace?: string;
}): string {
  const version = opts.version || 'production';
  const fallbackLng = opts.referenceLng || 'en';
  const ns = opts.firstNamespace || 'common';
  return [
    `import { createLexiSyncI18n } from 'lexisync-react';`,
    '',
    `export const i18n = createLexiSyncI18n({`,
    `  projectId: '${opts.projectId}',`,
    `  cdnUrl: '${opts.cdnBase.replace(/\/$/, '')}',`,
    `  version: '${version}',`,
    `  fallbackLng: '${fallbackLng}',`,
    `  ns: ['${ns}'],`,
    `});`,
  ].join('\n');
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '');
}

function isLoopback(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/**
 * UX-05: user-facing CDN base. When the server fell back to a loopback default
 * (no NEXT_PUBLIC_APP_URL / CDN URL configured) but the dashboard is opened on a
 * public host, use the browser origin instead so snippets never leak 127.0.0.1.
 * A configured public app URL or dedicated CDN host is kept as-is.
 */
export function resolvePublicCdnBase(serverCdnBase: string, browserOrigin: string | null): string {
  const base = trimSlash(serverCdnBase);
  if (!browserOrigin) return base;
  const origin = trimSlash(browserOrigin);
  if (isLoopback(base) && !isLoopback(origin)) return `${origin}/cdn`;
  return base;
}

/** UX-05: public base URL of the LexiSync app (for CLI auth and SDK apiUrl). */
export function resolvePublicAppOrigin(cdnBase: string, browserOrigin: string | null): string {
  const base = trimSlash(cdnBase);
  if (browserOrigin) return trimSlash(browserOrigin);
  return base.endsWith('/cdn') ? base.slice(0, -4) : base;
}

export type ConnectSnippetOptions = {
  projectId: string;
  /** Public app base URL, e.g. https://lexisync.example.com */
  appOrigin: string;
  /** Public CDN base, e.g. https://lexisync.example.com/cdn */
  cdnBase: string;
  version?: string;
  referenceLng?: string;
  firstNamespace?: string;
};

/** UX-05: CLI connect + upload of existing locale files (real `lexisync` CLI commands). */
export function buildCliSnippet(opts: ConnectSnippetOptions): string {
  return [
    `npx lexisync auth ${trimSlash(opts.appOrigin)}`,
    `npx lexisync sync -p ${opts.projectId} -f "./locales/{lng}.json"`,
  ].join('\n');
}

/** UX-05: React snippet using lexisync-react (apiUrl is required by createLexiSyncI18n). */
export function buildReactSnippet(opts: ConnectSnippetOptions): string {
  const version = opts.version || 'production';
  const fallbackLng = opts.referenceLng || 'en';
  const ns = opts.firstNamespace || 'common';
  return [
    `import { createLexiSyncI18n } from 'lexisync-react';`,
    '',
    `export const i18n = await createLexiSyncI18n({`,
    `  projectId: '${opts.projectId}',`,
    `  apiUrl: '${trimSlash(opts.appOrigin)}',`,
    `  cdnUrl: '${trimSlash(opts.cdnBase)}',`,
    `  version: '${version}',`,
    `  fallbackLng: '${fallbackLng}',`,
    `  ns: ['${ns}'],`,
    `});`,
  ].join('\n');
}

/** UX-05: plain i18next + i18next-http-backend loading the public CDN JSON. */
export function buildI18nextSnippet(opts: ConnectSnippetOptions): string {
  const version = opts.version || 'production';
  const lng = opts.referenceLng || 'en';
  const ns = opts.firstNamespace || 'common';
  const loadPath = `${trimSlash(opts.cdnBase)}/${opts.projectId}/${version}/{{lng}}/{{ns}}.json`;
  return [
    `import i18next from 'i18next';`,
    `import HttpBackend from 'i18next-http-backend';`,
    '',
    `await i18next.use(HttpBackend).init({`,
    `  lng: '${lng}',`,
    `  fallbackLng: '${lng}',`,
    `  ns: ['${ns}'],`,
    `  defaultNS: '${ns}',`,
    `  backend: {`,
    `    loadPath: '${loadPath}',`,
    `  },`,
    `});`,
  ].join('\n');
}
