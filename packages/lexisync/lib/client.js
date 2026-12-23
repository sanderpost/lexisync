'use strict';

/**
 * LexiSync is self-hosted: there is no default server. Pass `apiUrl` (the base URL of
 * your instance, e.g. https://lexisync.example.com) or set LEXISYNC_API_URL.
 */
const MISSING_API_URL =
  'LexiSync: apiUrl is required. Pass the base URL of your self-hosted instance ' +
  '(e.g. apiUrl: "https://lexisync.example.com") or set LEXISYNC_API_URL.';

function resolveApiUrl(override) {
  const raw =
    override || (typeof process !== 'undefined' && process.env && process.env.LEXISYNC_API_URL);
  if (!raw) throw new Error(MISSING_API_URL);
  return String(raw).replace(/\/$/, '');
}

/**
 * Turn LexiSync translation rows into a flat key → string map for one namespace.
 */
function rowsToResource(rows) {
  const out = {};
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const id = row.key?.identifier ?? row.identifier;
    if (id) out[id] = row.value ?? '';
  }
  return out;
}

/**
 * CDN URLs:
 *   {cdnUrl}/{projectId}/{version}/{lng}/{ns}.json       (dedicated CDN host, cdnUrl set)
 *   {apiUrl}/cdn/{projectId}/{version}/{lng}/{ns}        (default: served by the app)
 * version "latest" = working copy; other versions = published catalogs (immediate after publish).
 */
function resolveCdnBase(apiUrl, cdnUrl) {
  if (cdnUrl) return String(cdnUrl).replace(/\/$/, '');
  if (typeof process !== 'undefined' && process.env && process.env.LEXISYNC_CDN_URL) {
    return String(process.env.LEXISYNC_CDN_URL).replace(/\/$/, '');
  }
  return `${resolveApiUrl(apiUrl)}/cdn`;
}

/**
 * SR-05: preview mode reads the working copy scoped to a named source release:
 *   {base}/{projectId}/{version}/preview/{lng}/{ns}[.json]
 * Only when preview is true and version is a named release (not "latest").
 */
function usePreview(preview, version) {
  return preview === true && (version || 'latest') !== 'latest';
}

/**
 * VAR-04: composable variants. A variant slug is trimmed; empty/whitespace-only is ignored.
 * Like preview, a variant only applies to named versions (ignored for version "latest").
 *   {base}/{projectId}/{version}[/preview]/variants/{variant}/{lng}/{ns}[.json]
 *   {base}/{projectId}/{version}[/preview]/variants/{variant}/languages
 */
function normalizeVariant(variant) {
  return typeof variant === 'string' ? variant.trim() : '';
}

function useVariant(variant, version) {
  return normalizeVariant(variant) !== '' && (version || 'latest') !== 'latest';
}

function cdnPrefix(apiUrl, cdnBase, projectId, version, preview, variant) {
  const root = resolveCdnBase(apiUrl, cdnBase);
  const v = encodeURIComponent(version || 'latest');
  const previewSeg = usePreview(preview, version) ? '/preview' : '';
  const variantSeg = useVariant(variant, version)
    ? `/variants/${encodeURIComponent(normalizeVariant(variant))}`
    : '';
  return {
    root,
    prefix: `${root}/${encodeURIComponent(projectId)}/${v}${previewSeg}${variantSeg}`,
  };
}

function cdnUrl({
  apiUrl,
  cdnUrl: cdnBase,
  projectId,
  version,
  language,
  namespace,
  preview,
  variant,
}) {
  const { root, prefix } = cdnPrefix(apiUrl, cdnBase, projectId, version, preview, variant);
  const lng = encodeURIComponent(language || 'en');
  const ns = encodeURIComponent(namespace || 'default');
  if (root.endsWith('/cdn')) {
    return `${prefix}/${lng}/${ns}`;
  }
  // Dedicated CDN host (cdnUrl / LEXISYNC_CDN_URL)
  return `${prefix}/${lng}/${ns}.json`;
}

/**
 * Languages listing URL. Both the app host and the dedicated CDN host serve
 * `.../languages` (the CDN host is rewritten by proxy.ts to the app route, which reads the
 * stored `_languages.json`); `/_languages.json` is not a public route.
 */
function cdnLanguagesUrl({ apiUrl, cdnUrl: cdnBase, projectId, version, preview, variant }) {
  const { prefix } = cdnPrefix(apiUrl, cdnBase, projectId, version, preview, variant);
  return `${prefix}/languages`;
}

async function getTranslations({
  apiUrl,
  cdnUrl: cdnBase,
  projectId,
  namespace,
  language,
  version,
  preview,
  variant,
  variantFallback,
}) {
  const ver = version || 'latest';
  const opts = {
    apiUrl,
    cdnUrl: cdnBase,
    projectId,
    version: ver,
    language,
    namespace,
    preview,
  };
  const withVariant = useVariant(variant, ver);
  const url = cdnUrl({ ...opts, variant });
  const res = await fetch(url);

  // VAR-04: unknown / unpublished / archived variant → 404 → retry once against Base
  // (same preview mode). Only on HTTP 404, and only when variantFallback !== false.
  if (withVariant && res.status === 404 && variantFallback !== false) {
    return getTranslations({ ...opts, variant: undefined, variantFallback });
  }

  if (res.ok) {
    const data = await res.json();
    if (data && typeof data === 'object' && !Array.isArray(data) && !data.error) {
      return data;
    }
  }

  // Fallback: legacy array API (working copy only)
  if (ver === 'latest') {
    const base = resolveApiUrl(apiUrl);
    const legacy = new URL(`${base}/api/translations`);
    legacy.searchParams.set('projectId', projectId);
    legacy.searchParams.set('language', language);
    if (namespace) legacy.searchParams.set('namespace', namespace);
    const r2 = await fetch(legacy);
    if (!r2.ok) {
      const text = await r2.text();
      throw new Error(text || `GET translations failed (${r2.status})`);
    }
    const rows = await r2.json();
    return rowsToResource(rows);
  }

  const text = await res.text();
  throw new Error(text || `GET catalog failed (${res.status})`);
}

/**
 * VAR-04: fetch the CDN languages listing for a version (optionally preview / variant),
 * with the same one-time 404 → Base fallback as getTranslations.
 */
async function getCdnLanguages({
  apiUrl,
  cdnUrl: cdnBase,
  projectId,
  version,
  preview,
  variant,
  variantFallback,
}) {
  const ver = version || 'latest';
  const opts = { apiUrl, cdnUrl: cdnBase, projectId, version: ver, preview };
  const res = await fetch(cdnLanguagesUrl({ ...opts, variant }));
  if (useVariant(variant, ver) && res.status === 404 && variantFallback !== false) {
    return getCdnLanguages({ ...opts, variantFallback });
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `GET languages failed (${res.status})`);
  }
  return res.json();
}

async function postSync({ apiUrl, apiKey, projectId, languageCode, data }) {
  const base = resolveApiUrl(apiUrl);
  const res = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ projectId, languageCode, data }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Sync failed (${res.status})`);
  }
  return res.json();
}

async function upsertTranslation({
  apiUrl,
  apiKey,
  projectId,
  namespace,
  identifier,
  languageCode,
  value,
  release,
}) {
  const base = resolveApiUrl(apiUrl);
  const res = await fetch(`${base}/api/translations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({
      projectId,
      namespace,
      identifier,
      languageCode,
      value,
      ...(release ? { release } : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Upsert failed (${res.status})`);
  }
  return res.json();
}

async function publishVersion({ apiUrl, apiKey, projectId, version, languages }) {
  const base = resolveApiUrl(apiUrl);
  const res = await fetch(`${base}/api/publish`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ projectId, version, languages }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Publish failed (${res.status})`);
  }
  return res.json();
}

async function listVersions({ apiUrl, projectId }) {
  const base = resolveApiUrl(apiUrl);
  const url = new URL(`${base}/api/publish`);
  url.searchParams.set('projectId', projectId);
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `List versions failed (${res.status})`);
  }
  return res.json();
}

function authHeaders(apiKey) {
  return apiKey ? { 'x-api-key': apiKey } : {};
}

async function v1Fetch(apiUrl, path, { apiKey, method = 'GET', body } = {}) {
  const base = resolveApiUrl(apiUrl);
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...authHeaders(apiKey),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || data?.error || `Request failed (${res.status})`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return data;
}

/** GET /api/v1 — discovery map for agents */
async function discoverApi({ apiUrl } = {}) {
  return v1Fetch(apiUrl, '/api/v1');
}

async function getMe({ apiUrl, apiKey }) {
  return v1Fetch(apiUrl, '/api/v1/me', { apiKey });
}

async function listLanguages({ apiUrl, apiKey, projectId }) {
  return v1Fetch(apiUrl, `/api/v1/projects/${encodeURIComponent(projectId)}/languages`, { apiKey });
}

async function addLanguage({ apiUrl, apiKey, projectId, code, name }) {
  return v1Fetch(apiUrl, `/api/v1/projects/${encodeURIComponent(projectId)}/languages`, {
    apiKey,
    method: 'POST',
    body: { code, name },
  });
}

async function downloadCatalog({
  apiUrl,
  apiKey,
  projectId,
  version = 'latest',
  format = 'nested',
  language,
  namespace,
}) {
  const q = new URLSearchParams({ version, format });
  if (language) q.set('language', language);
  if (namespace) q.set('namespace', namespace);
  return v1Fetch(apiUrl, `/api/v1/projects/${encodeURIComponent(projectId)}/download?${q}`, {
    apiKey,
  });
}

async function reportMissing({
  apiUrl,
  apiKey,
  projectId,
  namespace = 'common',
  languageCode = 'en',
  keys,
}) {
  return v1Fetch(apiUrl, `/api/v1/projects/${encodeURIComponent(projectId)}/missing`, {
    apiKey,
    method: 'POST',
    body: { namespace, languageCode, keys },
  });
}

module.exports = {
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
};
