# lexisync

Official **CLI**, **i18next backend**, and HTTP client for [LexiSync](https://lexisync-six.vercel.app) — API-first, Locize-style translation management.

[Docs](https://lexisync-six.vercel.app/docs) · [API discovery](https://lexisync-six.vercel.app/api/v1) · [OpenAPI](https://lexisync-six.vercel.app/api/v1/openapi.json)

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

1. Create an org + project at [lexisync-six.vercel.app](https://lexisync-six.vercel.app/onboarding/1)
2. Copy **project id** and secret API key (`sk_…`)
3. Sync source strings, translate, publish a version, load from CDN

```bash
export LEXISYNC_API_KEY=sk_your_secret
npx lexisync sync -p YOUR_PROJECT_ID -f ./locales/en.json -l en
npx lexisync publish -p YOUR_PROJECT_ID -v production
npx lexisync pull -p YOUR_PROJECT_ID -n common -l en -v production -o ./locales/en.json
```

Config is stored in `~/.lexisync/config.json`. Override API host with `LEXISYNC_API_URL` (default: `https://lexisync-six.vercel.app`).

## Locize-style workflow

| Step | What |
|------|------|
| 1. Keys | Dashboard → `projectId` + `sk_…` / `pub_…` |
| 2. Working copy | `lexisync sync` and/or `saveMissing: true` → version **`latest`** |
| 3. Translate | Dashboard → project → Translate & publish |
| 4. Publish | `lexisync publish -v production` freezes CDN catalogs |
| 5. Ship | App loads `version: "production"` (immutable) or `latest` (dev) |

**CDN (no auth):**

```
GET {apiUrl}/api/cdn/{projectId}/{version}/{lng}/{namespace}
```

Example: `https://lexisync-six.vercel.app/api/cdn/<id>/production/en/common`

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
    apiUrl: 'https://lexisync-six.vercel.app',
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
} = require('lexisync/client');

const apiUrl = 'https://lexisync-six.vercel.app';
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
await reportMissing({
  apiUrl,
  apiKey,
  projectId: '…',
  namespace: 'common',
  languageCode: 'en',
  keys: { new_cta: 'Try now' },
});
await publishVersion({ apiUrl, apiKey, projectId: '…', version: 'production' });
```

Full machine-readable map: `GET /api/v1` · OpenAPI: `GET /api/v1/openapi.json`.

## React

```bash
npm install lexisync-react i18next react-i18next
```

```tsx
import { LexiSyncProvider, useT } from 'lexisync-react';

function App() {
  return (
    <LexiSyncProvider
      projectId="…"
      apiKey={import.meta.env.VITE_LEXISYNC_API_KEY}
      version="latest"
      saveMissing
    >
      <Page />
    </LexiSyncProvider>
  );
}

function Page() {
  const t = useT();
  return <h1>{t('hello')}</h1>;
}
```

`lexisync-react` is a separate package on npm when published.

## Environment

| Variable | Description |
|----------|-------------|
| `LEXISYNC_API_URL` | API host (default production URL) |
| `LEXISYNC_API_KEY` | Secret key for CLI write ops |

## Security

- Use **secret** keys (`sk_…`) only server-side or in trusted CLI environments.
- Use **public** keys (`pub_…`) for read-only clients when possible.
- Never commit API keys. Prefer env vars or `~/.lexisync/config.json` (local).

## Links

- Product: https://lexisync-six.vercel.app  
- Documentation: https://lexisync-six.vercel.app/docs  
- API v1: https://lexisync-six.vercel.app/api/v1  
- Source: https://github.com/sanderpost/lexisync (package under `packages/lexisync`)

## License

MIT
