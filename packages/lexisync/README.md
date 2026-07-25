# lexisync

Official **CLI**, **i18next backend**, and HTTP client for [LexiSync](https://lexisync.app) — API-first, Locize-style translation management.

[Docs](https://lexisync.app/docs) · [API discovery](https://lexisync.app/api/v1) · [OpenAPI](https://lexisync.app/api/v1/openapi.json)

## Install

```bash
npm install lexisync
# optional peer for the i18next backend
npm install i18next
```

```bash
npx lexisync --help
```

Requires **Node.js ≥ 18**.

## Quick start

1. Create an org + project at [lexisync.app](https://lexisync.app/onboarding/1)
2. Copy **project id** and secret API key (`sk_…`)
3. Sync source strings, translate, publish a version, load from CDN

```bash
export LEXISYNC_API_KEY=sk_your_secret
npx lexisync sync -p YOUR_PROJECT_ID -f ./locales/en.json -l en
npx lexisync publish -p YOUR_PROJECT_ID -v production
npx lexisync pull -p YOUR_PROJECT_ID -n common -l en -v production -o ./locales/en.json
```

Config is stored in `~/.lexisync/config.json`. Override API host with `LEXISYNC_API_URL` (default: `https://lexisync.app`). Override CDN with `LEXISYNC_CDN_URL` (default: `https://cdn.lexisync.app`).

## Locize-style workflow

| Step            | What                                                              |
| --------------- | ----------------------------------------------------------------- |
| 1. Keys         | Dashboard → `projectId` + `sk_…` / `pub_…`                        |
| 2. Working copy | `lexisync sync` and/or `saveMissing: true` → version **`latest`** |
| 3. Translate    | Dashboard → project → Translate & publish                         |
| 4. Publish      | `lexisync publish -v production` → PublicationManifest + CDN tag  |
| 5. Ship         | App loads `version: "production"` (live tag) or `latest` (dev)    |
| 6. Rollback     | Dashboard **Releases** → Restore to CDN (working copy untouched)  |

See full docs: https://lexisync.app/docs#revisions

**CDN (no auth):**

```
GET https://cdn.lexisync.app/{projectId}/{version}/{lng}/{namespace}.json
GET https://cdn.lexisync.app/{projectId}/{version}/languages
```

Also: `https://lexisync.app/cdn/{projectId}/{version}/{lng}/{namespace}`

## CLI

```text
lexisync init [-n name]              Create org (or print setup hints)
lexisync sync -p <id> -f <file> -l <lng> [-n namespace]
lexisync pull -p <id> -n <ns> -l <lng> [-v latest|production] -o <file>
lexisync publish -p <id> -v <version>   Snapshot working copy → CDN
lexisync versions -p <id>               List published versions
```

Global flags (where supported): `--api-url`, `--api-key` / env `LEXISYNC_API_KEY`.

## i18next backend

```js
import i18next from 'i18next';
import LexiSyncBackend from 'lexisync';

await i18next.use(LexiSyncBackend).init({
  lng: 'en',
  ns: ['common'],
  defaultNS: 'common',
  backend: {
    projectId: 'YOUR_PROJECT_ID',
    apiKey: process.env.LEXISYNC_API_KEY, // needed for saveMissing
    apiUrl: 'https://lexisync.app', // optional — this is the default
    // cdnUrl: 'https://cdn.lexisync.app', // optional — auto when apiUrl is lexisync.app
    version: 'latest', // use "production" after publish
  },
  saveMissing: true, // only writes when version === "latest"
  saveMissingTo: 'current',
});

i18next.t('hello'); // loads from CDN / working copy
```

CommonJS:

```js
const LexiSyncBackend = require('lexisync');
```

Also: `require('lexisync/backend')`, `require('lexisync/client')`.

## HTTP client (AI / automation)

```js
const {
  discoverApi,
  getMe,
  listLanguages,
  downloadCatalog,
  reportMissing,
  publishVersion,
  cdnUrl,
} = require('lexisync/client');

const apiUrl = 'https://lexisync.app';
const apiKey = process.env.LEXISYNC_API_KEY;

await discoverApi({ apiUrl });
await getMe({ apiUrl, apiKey });
await listLanguages({ apiUrl, apiKey, projectId: '…' });
await downloadCatalog({
  apiUrl,
  apiKey,
  projectId: '…',
  version: 'latest',
  format: 'nested', // or "flat"
});

// Build a public CDN URL
cdnUrl({ projectId: '…', version: 'production', language: 'en', namespace: 'common' });
// → https://cdn.lexisync.app/…/production/en/common.json
```

## License

MIT
