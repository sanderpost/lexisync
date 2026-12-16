#!/usr/bin/env node
// Upload body limit check against a running production build (next start, standalone server.js
// or the Docker image). Registers the first admin on an empty database (or logs in), creates a
// project and sends bodies between 10 MB and the documented limits:
//   - file import parse, raw and multipart (20 MB)
//   - import preview (20 MB JSON)
//   - translation memory TMX preview and glossary CSV preview, dashboard and v1 API (20 MB)
//   - backup restore (100 MB), plus HSTS on its https response
// Each upload must be accepted (2xx) and read completely (every generated row counted).
// Usage: BASE_URL=http://127.0.0.1:3000 node scripts/upload-limit-check.mjs
// The database must be empty or hold the account below. Never prints secrets.

import { randomBytes } from 'node:crypto';
import zlib from 'node:zlib';

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const EMAIL = process.env.UPLOAD_CHECK_EMAIL || 'upload-limit-check@example.com';
const PASSWORD = process.env.UPLOAD_CHECK_PASSWORD || randomBytes(18).toString('hex');
const MB = 1024 * 1024;
// Between 10 MB and the 20 MB import limit, and under the 20 000 row/term caps of the imports.
const SIZE = 15 * MB;
const JSON_HEADERS = { 'content-type': 'application/json' };

let cookie = '';
let failures = 0;

function keepCookies(res) {
  const lines = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  if (!lines.length) return;
  const jar = new Map(
    cookie
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]),
  );
  for (const line of lines) {
    const pair = line.split(';')[0];
    jar.set(pair.slice(0, pair.indexOf('=')).trim(), pair.slice(pair.indexOf('=') + 1));
  }
  cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function call(path, init = {}) {
  const headers = { ...(init.headers || {}) };
  if (cookie && !init.noCookie) headers.cookie = cookie;
  const res = await fetch(BASE + path, { ...init, headers, redirect: 'manual' });
  if (!init.noCookie) keepCookies(res);
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { res, status: res.status, body, text };
}

function report(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

function short(body, text) {
  const err = body?.error;
  const msg = typeof err === 'string' ? err : err?.message || text;
  return String(msg).slice(0, 140);
}

// Generators return the body and the number of rows it holds.
function localeJson(target) {
  const parts = {};
  let size = 2;
  for (let i = 0; size < target - 200; i++) {
    parts[`key${i}`] = 'x'.repeat(1000);
    size += `key${i}`.length + 1000 + 6;
  }
  const count = Object.keys(parts).length;
  let s = JSON.stringify(parts);
  s = `${s.slice(0, -1)},"pad":"${'y'.repeat(Math.max(0, target - s.length - 9))}"}`;
  return { body: s, rows: count + 1 };
}

function previewJson(target) {
  const entries = [];
  let size = 40;
  for (let i = 0; size < target - 700; i++) {
    const e = { key: `k${i}`, language: 'nl', value: 'v'.repeat(3000) };
    entries.push(e);
    size += JSON.stringify(e).length + 1;
  }
  let s = JSON.stringify({ language: 'nl', entries });
  entries.push({
    key: 'pad',
    language: 'nl',
    value: 'z'.repeat(Math.max(1, target - s.length - 60)),
  });
  s = JSON.stringify({ language: 'nl', entries });
  return { body: s, rows: entries.length };
}

function tmx(target) {
  const head =
    '<?xml version="1.0" encoding="UTF-8"?>\n<tmx version="1.4"><header srclang="en" segtype="sentence" o-tmf="x" adminlang="en" datatype="plaintext"/><body>';
  const tail = '</body></tmx>';
  const units = [];
  let size = head.length + tail.length;
  for (let i = 0; size < target - 3000; i++) {
    const u = `<tu><tuv xml:lang="en"><seg>source ${i} ${'a'.repeat(900)}</seg></tuv><tuv xml:lang="nl"><seg>doel ${i}</seg></tuv></tu>`;
    units.push(u);
    size += u.length;
  }
  const pad = `<tu><tuv xml:lang="en"><seg>${'p'.repeat(Math.max(1, target - size - 80))}</seg></tuv><tuv xml:lang="nl"><seg>pad</seg></tuv></tu>`;
  return { body: head + units.join('') + pad + tail, rows: units.length + 1 };
}

function glossaryCsv(target) {
  const lines = ['sourceTerm,languageCode,targetTerm'];
  let size = lines[0].length + 1;
  for (let i = 0; size < target - 2000; i++) {
    const l = `term${i},nl,${'b'.repeat(900)}`;
    lines.push(l);
    size += l.length + 1;
  }
  lines.push(`padterm,nl,${'q'.repeat(Math.max(1, target - size - 12))}`);
  return { body: `${lines.join('\n')}\n`, rows: lines.length - 1 };
}

async function main() {
  const creds = JSON.stringify({ email: EMAIL, password: PASSWORD, name: 'Upload check' });
  let auth = await call('/api/auth/local/register', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: creds,
  });
  if (auth.status !== 200) {
    auth = await call('/api/auth/local/login', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
  }
  if (auth.status !== 200 || !cookie) throw new Error(`sign-in failed (${auth.status})`);

  const project = await call('/api/org', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      name: `Upload limit ${Date.now()}`,
      baseLanguage: 'en',
      languages: [{ code: 'en' }, { code: 'nl' }],
    }),
  });
  const pid = project.body?.id;
  if (!pid) throw new Error(`create project failed (${project.status})`);

  const mb = (n) => `${(n / MB).toFixed(1)} MB`;

  // File import parse, raw body.
  {
    const f = localeJson(SIZE);
    const r = await call(`/api/projects/${pid}/import/parse?filename=en.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: f.body,
    });
    const counted = r.body?.files?.[0]?.entries?.length;
    const ok = r.status === 200 && counted === f.rows;
    report(
      'import/parse raw',
      ok,
      `${r.status}, ${mb(f.body.length)}, entries ${counted ?? '-'} of ${f.rows}${ok ? '' : `, ${short(r.body, r.text)}`}`,
    );
  }

  // File import parse, multipart.
  {
    const f = localeJson(SIZE);
    const form = new FormData();
    form.set('file', new Blob([f.body], { type: 'application/json' }), 'en.json');
    const r = await call(`/api/projects/${pid}/import/parse`, { method: 'POST', body: form });
    const counted = r.body?.files?.[0]?.entries?.length;
    const ok = r.status === 200 && counted === f.rows;
    report(
      'import/parse multipart',
      ok,
      `${r.status}, ${mb(f.body.length)}, entries ${counted ?? '-'} of ${f.rows}${ok ? '' : `, ${short(r.body, r.text)}`}`,
    );
  }

  // Import preview (parsed entries as JSON).
  {
    const f = previewJson(SIZE);
    const r = await call(`/api/projects/${pid}/import/preview`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: f.body,
    });
    const c = r.body?.counts || {};
    const counted =
      r.status === 200
        ? (c.new || 0) + (c.changed || 0) + (c.equal || 0) + (c.conflict || 0)
        : undefined;
    const ok = r.status === 200 && counted === f.rows;
    report(
      'import/preview',
      ok,
      `${r.status}, ${mb(f.body.length)}, rows ${counted ?? '-'} of ${f.rows}${ok ? '' : `, ${short(r.body, r.text)}`}`,
    );
  }

  // API key for the v1 routes.
  const cred = await call('/api/org/keys', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      name: 'upload-limit-check',
      scopes: ['read', 'source:write', 'translation:write'],
    }),
  });
  const apiKey = cred.body?.key || '';

  const tm = tmx(SIZE);
  const gl = glossaryCsv(SIZE);
  const cases = [
    ['tmx dashboard', `/api/projects/${pid}/tmx?mode=preview`, 'application/xml', tm, {}],
    ['glossary dashboard', `/api/projects/${pid}/glossary-file?mode=preview`, 'text/csv', gl, {}],
    [
      'tmx v1',
      `/api/v1/projects/${pid}/tmx?mode=preview`,
      'application/xml',
      tm,
      { authorization: `Bearer ${apiKey}` },
    ],
    [
      'glossary v1',
      `/api/v1/projects/${pid}/glossary-file?mode=preview`,
      'text/csv',
      gl,
      { authorization: `Bearer ${apiKey}` },
    ],
  ];
  for (const [name, path, type, f, extra] of cases) {
    const r = await call(path, {
      method: 'POST',
      headers: { 'content-type': type, ...extra },
      body: f.body,
      noCookie: 'authorization' in extra,
    });
    const c = r.body?.counts || {};
    const counted =
      r.status === 200
        ? (c.new || 0) + (c.changed || 0) + (c.equal || 0) + (c.conflict || 0)
        : undefined;
    const ok = r.status === 200 && counted === f.rows;
    report(
      name,
      ok,
      `${r.status}, ${mb(f.body.length)}, rows ${counted ?? '-'} of ${f.rows}${ok ? '' : `, ${short(r.body, r.text)}`}`,
    );
  }

  await restoreCheck(pid);

  if (failures) {
    console.error(`${failures} upload check(s) failed`);
    process.exit(1);
  }
  console.log('upload body limit check: ok');
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
/** A valid PNG of incompressible random pixels, about `bytes` large. */
function noisePng(bytes) {
  const width = 1024;
  const rows = Math.ceil(bytes / (width * 3 + 1));
  const raw = Buffer.alloc(rows * (width * 3 + 1));
  for (let y = 0; y < rows; y++) randomBytes(width * 3).copy(raw, y * (width * 3 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(rows, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function restoreCheck(pid) {
  const mb = (n) => `${(n / MB).toFixed(1)} MB`;
  // A key to attach screenshots to; written with an API key that has source:write.
  const cred = await call('/api/org/keys', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ name: 'upload-limit-check-src', scopes: ['read', 'source:write'] }),
  });
  const saved = await call('/api/translations', {
    method: 'POST',
    headers: { ...JSON_HEADERS, 'x-api-key': cred.body?.key || '' },
    noCookie: true,
    body: JSON.stringify({
      projectId: pid,
      namespace: 'common',
      identifier: 'shot',
      languageCode: 'en',
      value: 'Shot',
    }),
  });
  const keyId = saved.body?.keyId;
  if (!keyId) {
    report('restore setup', false, `could not create a key (${saved.status})`);
    return;
  }
  const png = noisePng(4 * MB);
  let uploaded = 0;
  for (let i = 0; i < 4; i++) {
    const form = new FormData();
    form.set('file', new Blob([png], { type: 'image/png' }), `shot${i}.png`);
    form.set('keyId', keyId);
    const r = await call(`/api/projects/${pid}/screenshots`, { method: 'POST', body: form });
    if (r.status === 201) uploaded++;
  }
  const headers = { cookie };
  const backup = await fetch(`${BASE}/api/projects/${pid}/backup`, { headers });
  const zip = Buffer.from(await backup.arrayBuffer());
  if (backup.status !== 200 || zip.length <= 10 * MB || zip.length > 100 * MB) {
    report(
      'restore setup',
      false,
      `backup ${backup.status}, ${mb(zip.length)}, screenshots ${uploaded}`,
    );
    return;
  }
  const r = await call('/api/projects/restore?name=UploadLimitRestored', {
    method: 'POST',
    headers: { 'content-type': 'application/zip', 'x-forwarded-proto': 'https' },
    body: zip,
  });
  const shots = r.body?.counts?.screenshots;
  const ok = r.status === 201 && shots === uploaded;
  report(
    'restore',
    ok,
    `${r.status}, ${mb(zip.length)}, screenshots ${shots ?? '-'} of ${uploaded}${ok ? '' : `, ${short(r.body, r.text)}`}`,
  );
  const hsts = r.res.headers.get('strict-transport-security');
  report('restore HSTS on https', Boolean(hsts), hsts || 'missing');
}

main().catch((err) => {
  console.error(`upload body limit check error: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
