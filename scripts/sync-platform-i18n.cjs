#!/usr/bin/env node
/**
 * Push platform UI locales to LexiSync and publish "production".
 *
 * Usage:
 *   LEXISYNC_API_KEY=sk_… LEXISYNC_PROJECT_ID=… node scripts/sync-platform-i18n.cjs
 *   # or reads from env / .env.local
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const API = (process.env.LEXISYNC_API_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync-six.vercel.app').replace(
  /\/$/,
  ''
);

function loadEnvLocal() {
  const p = path.join(ROOT, '.env.local');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    if (process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

loadEnvLocal();

const API_KEY = process.env.LEXISYNC_API_KEY || process.env.LEXISYNC_SECRET_KEY;
const PROJECT_ID = process.env.LEXISYNC_PROJECT_ID || process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID;

if (!API_KEY || !PROJECT_ID) {
  console.error('Need LEXISYNC_API_KEY and LEXISYNC_PROJECT_ID (or NEXT_PUBLIC_LEXISYNC_PROJECT_ID)');
  process.exit(1);
}

async function api(method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: {
      'x-api-key': API_KEY,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`${method} ${p} → ${res.status} ${JSON.stringify(data)}`);
  }
  return data;
}

async function main() {
  // Rename project for clarity
  try {
    await api('PATCH', `/api/v1/projects/${PROJECT_ID}`, {
      name: 'LexiSync Platform',
      description: 'Dogfooding: UI strings for lexisync-six.vercel.app',
    });
  } catch (e) {
    console.warn('PATCH project:', e.message);
  }

  // Ensure languages
  for (const [code, name] of [
    ['en', 'English'],
    ['nl', 'Nederlands'],
  ]) {
    try {
      await api('POST', `/api/v1/projects/${PROJECT_ID}/languages`, { code, name });
      console.log('language', code, 'ok');
    } catch (e) {
      if (!String(e.message).includes('409') && !String(e.message).includes('already')) {
        console.warn('lang', code, e.message);
      } else {
        console.log('language', code, 'exists');
      }
    }
  }

  const localesDir = path.join(ROOT, 'locales');
  const languages = fs.readdirSync(localesDir).filter((d) => fs.statSync(path.join(localesDir, d)).isDirectory());

  for (const lng of languages) {
    const dir = path.join(localesDir, lng);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
    const data = {};
    for (const f of files) {
      const ns = f.replace(/\.json$/, '');
      data[ns] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    }
    console.log('sync', lng, Object.keys(data).join(','));
    const result = await api('POST', '/api/sync', {
      projectId: PROJECT_ID,
      languageCode: lng,
      data,
    });
    console.log('  →', result);
  }

  // Publish immutable version for CDN
  const pub = await api('POST', `/api/v1/projects/${PROJECT_ID}/versions`, {
    version: 'production',
  });
  console.log('published', pub);

  console.log('\nCDN example:');
  console.log(
    `${API}/api/cdn/${PROJECT_ID}/production/en/common`
  );
  console.log('\nSet on Vercel:');
  console.log(`NEXT_PUBLIC_LEXISYNC_PROJECT_ID=${PROJECT_ID}`);
  console.log('NEXT_PUBLIC_LEXISYNC_VERSION=production');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
