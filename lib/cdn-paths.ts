/** Pure path helpers — safe for Edge (no Node crypto). */

export function blobTagPath(projectId: string, version: string, lng: string, ns: string) {
  return `cdn/${projectId}/${version}/${lng}/${ns}.json`;
}

export function blobHashPath(
  projectId: string,
  _version: string,
  lng: string,
  ns: string,
  hash: string
) {
  return `cdn/${projectId}/immutable/${hash}/${lng}/${ns}.json`;
}

export function blobLanguagesPath(projectId: string, version: string) {
  return `cdn/${projectId}/${version}/_languages.json`;
}

export function publicCdnBase(): string {
  const custom = (process.env.NEXT_PUBLIC_CDN_URL || process.env.CDN_URL || '').replace(/\/$/, '');
  if (custom) return custom;
  const app = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync-six.vercel.app').replace(
    /\/$/,
    ''
  );
  return `${app}/cdn`;
}

export function appCdnSliceUrl(
  projectId: string,
  version: string,
  lng: string,
  ns: string,
  opts?: { hash?: string }
) {
  const base = publicCdnBase();
  if (opts?.hash) {
    return `${base}/${projectId}/immutable/${opts.hash}/${lng}/${ns}.json`;
  }
  return `${base}/${projectId}/${version}/${lng}/${ns}.json`;
}

export function appCdnLanguagesUrl(projectId: string, version: string) {
  return `${publicCdnBase()}/${projectId}/${version}/languages`;
}
