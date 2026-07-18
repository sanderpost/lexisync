# lexisync

Official CLI and **i18next** backend for [LexiSync](https://lexisync-six.vercel.app) — Locize-style translation management.

## Install

```bash
npm install lexisync
npx lexisync --help
```

## Locize-style workflow

1. **Keys** — create org in dashboard → copy `projectId` + secret `apiKey` (`sk_…`)
2. **Working copy (`latest`)** — `lexisync sync` and/or `saveMissing: true` builds the catalog
3. **Translate** — dashboard → project → **Translate & publish**
4. **Publish** — freeze a version for CDN:
   ```bash
   npx lexisync publish -p PROJECT_ID -v production
   ```
5. **Consume** — load `version: "production"` (immutable CDN) or `latest` (dev)

CDN URL:

```
GET {apiUrl}/api/cdn/{projectId}/{version}/{lng}/{namespace}
```

## CLI

```bash
npx lexisync init -n "Acme"
npx lexisync sync -p PROJECT_ID -f ./locales/en.json -l en
npx lexisync pull -p PROJECT_ID -n common -l en -v latest -o ./locales/en.json
npx lexisync pull -p PROJECT_ID -n common -l en -v production -o ./locales/en.prod.json
npx lexisync publish -p PROJECT_ID -v production
npx lexisync versions -p PROJECT_ID
```

Config: `~/.lexisync/config.json`. Override host with `LEXISYNC_API_URL`.

## i18next backend

```javascript
import i18next from 'i18next';
import LexiSyncBackend from 'lexisync';

await i18next.use(LexiSyncBackend).init({
  lng: 'en',
  ns: ['common'],
  defaultNS: 'common',
  backend: {
    projectId: 'YOUR_PROJECT_ID',
    apiKey: 'sk_…',           // required for saveMissing
    apiUrl: 'https://lexisync-six.vercel.app',
    version: 'latest',        // or 'production' after publish
  },
  saveMissing: true,          // only writes when version === 'latest'
  saveMissingTo: 'current',
});
```

## React

```bash
npm install lexisync-react
```

See `packages/lexisync-react` and `examples/basic-app`.

## License

MIT
