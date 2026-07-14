'use strict';

const DEFAULT_API_URL = 'https://lexisync-six.vercel.app';

function resolveApiUrl(override) {
  const raw =
    override ||
    (typeof process !== 'undefined' && process.env && process.env.LEXISYNC_API_URL) ||
    DEFAULT_API_URL;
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

async function getTranslations({ apiUrl, projectId, namespace, language }) {
  const base = resolveApiUrl(apiUrl);
  const url = new URL(`${base}/api/translations`);
  url.searchParams.set('projectId', projectId);
  url.searchParams.set('language', language);
  if (namespace) url.searchParams.set('namespace', namespace);

  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `GET translations failed (${res.status})`);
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
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Upsert failed (${res.status})`);
  }
  return res.json();
}

module.exports = {
  DEFAULT_API_URL,
  resolveApiUrl,
  rowsToResource,
  getTranslations,
  postSync,
  upsertTranslation,
};