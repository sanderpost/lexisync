/**
 * Maps the retired in-app /docs routes onto https://lexisync.app (Starlight).
 * Used by next.config.ts redirects (permanent: true → 308) and unit tests.
 */

export const DOCS_SITE_ORIGIN = 'https://lexisync.app';

/**
 * Paths that exist on the live docs site (from the sitemap / site content),
 * without a trailing slash. `/` is the docs home.
 */
export const DOCS_SITE_PATHS = [
  '/',
  '/ai',
  '/api',
  '/auto-translate',
  '/cdn',
  '/changelog',
  '/cli',
  '/concepts',
  '/contributing',
  '/dashboard',
  '/errors',
  '/get-started',
  '/i18next',
  '/keys',
  '/mcp',
  '/npm',
  '/react',
  '/revisions',
  '/security',
  '/self-hosting/configuration',
  '/self-hosting/reverse-proxy',
  '/self-hosting/upgrade',
  '/translation-flow',
  '/workflow',
] as const;

const DOCS_SITE_PATH_SET = new Set<string>(DOCS_SITE_PATHS);

export type DocsRedirect = {
  source: string;
  destination: string;
  permanent: true;
};

/** Absolute URL on lexisync.app, always with a trailing slash (canonical). */
export function docsSiteUrl(path: string = '/'): string {
  if (!path || path === '/') return `${DOCS_SITE_ORIGIN}/`;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const noTrail = normalized.replace(/\/+$/, '');
  return `${DOCS_SITE_ORIGIN}${noTrail}/`;
}

/**
 * Map an in-app `/docs` pathname to a lexisync.app URL.
 * Known slugs (and nested paths like `/docs/self-hosting/configuration`) go to
 * the matching docs-site page; `/docs`, retired slugs (`plans`, `billing`), and
 * anything else go to the docs home.
 */
export function mapDocsPathToDocsSite(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '');
  if (clean.startsWith('/docs/')) {
    const rest = clean.slice('/docs'.length); // e.g. /get-started
    if (DOCS_SITE_PATH_SET.has(rest)) {
      return docsSiteUrl(rest);
    }
  }
  return docsSiteUrl('/');
}

/**
 * Next.js `redirects()` entries. Specific mappings first, then a catch-all
 * so unknown `/docs/*` paths 308 to the docs home.
 */
export function docsSiteRedirects(): DocsRedirect[] {
  const specific: DocsRedirect[] = DOCS_SITE_PATHS.filter((p) => p !== '/').map((p) => ({
    source: `/docs${p}`,
    destination: docsSiteUrl(p),
    permanent: true,
  }));
  return [
    { source: '/docs', destination: docsSiteUrl('/'), permanent: true },
    ...specific,
    { source: '/docs/:path*', destination: docsSiteUrl('/'), permanent: true },
  ];
}
