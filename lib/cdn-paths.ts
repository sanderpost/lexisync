/** Pure path helpers — safe for Edge (no Node crypto). */

/**
 * True when a URL path segment taken from a request is safe to splice into an
 * upstream storage URL: non-empty, bounded, and free of anything that could
 * change the path or host (`/`, `\\`, `?`, `#`, `%`, control chars, `.`/`..`).
 */
export function isSafeCdnSegment(value: string): boolean {
  if (!value || value.length > 256) return false;
  if (value === '.' || value === '..') return false;
  // eslint-disable-next-line no-control-regex
  return !/[\/\\?#%\u0000-\u001f\u007f]/.test(value);
}

/**
 * Trusted origin the server uses to call itself (internal API + file driver).
 * Deliberately NOT derived from the incoming request (Host header is attacker-controlled).
 */
export function internalAppOrigin(): string {
  return (
    process.env.INTERNAL_APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'http://127.0.0.1:3000'
  ).replace(/\/$/, '');
}

export function blobTagPath(
  projectId: string,
  version: string,
  lng: string,
  ns: string,
  variantSlug?: string,
) {
  if (variantSlug) {
    return `cdn/${projectId}/${version}/variants/${variantSlug}/${lng}/${ns}.json`;
  }
  return `cdn/${projectId}/${version}/${lng}/${ns}.json`;
}

export function blobHashPath(
  projectId: string,
  _version: string,
  lng: string,
  ns: string,
  hash: string,
  variantSlug?: string,
) {
  if (variantSlug) {
    return `cdn/${projectId}/immutable/${hash}/variants/${variantSlug}/${lng}/${ns}.json`;
  }
  return `cdn/${projectId}/immutable/${hash}/${lng}/${ns}.json`;
}

export function blobLanguagesPath(projectId: string, version: string, variantSlug?: string) {
  if (variantSlug) {
    return `cdn/${projectId}/${version}/variants/${variantSlug}/_languages.json`;
  }
  return `cdn/${projectId}/${version}/_languages.json`;
}

export function publicCdnBase(): string {
  const custom = (process.env.NEXT_PUBLIC_CDN_URL || process.env.CDN_URL || '').replace(/\/$/, '');
  if (custom) return custom;
  // Default: catalogs served by the app itself at /cdn (self-hosted)
  const app = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000')
    .trim()
    .replace(/\/$/, '');
  return `${app}/cdn`;
}

export function appCdnSliceUrl(
  projectId: string,
  version: string,
  lng: string,
  ns: string,
  opts?: { hash?: string; variantSlug?: string },
) {
  const base = publicCdnBase();
  const variant = opts?.variantSlug;
  if (opts?.hash) {
    if (variant) {
      return `${base}/${projectId}/immutable/${opts.hash}/variants/${variant}/${lng}/${ns}.json`;
    }
    return `${base}/${projectId}/immutable/${opts.hash}/${lng}/${ns}.json`;
  }
  if (variant) {
    return `${base}/${projectId}/${version}/variants/${variant}/${lng}/${ns}.json`;
  }
  return `${base}/${projectId}/${version}/${lng}/${ns}.json`;
}

export function appCdnLanguagesUrl(projectId: string, version: string, variantSlug?: string) {
  if (variantSlug) {
    return `${publicCdnBase()}/${projectId}/${version}/variants/${variantSlug}/languages`;
  }
  return `${publicCdnBase()}/${projectId}/${version}/languages`;
}
