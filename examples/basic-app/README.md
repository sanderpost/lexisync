# LexiSync example (monorepo)

Demonstrates the **Locize-style** workflow end-to-end:

1. **API keys** — org secret key (`sk_…`) + project id from dashboard / onboarding
2. **Working copy (`latest`)** — `lexisync sync` + optional `saveMissing` builds the catalog
3. **Translate** — dashboard **Translate & publish** UI (`/dashboard/projects/:id`)
4. **Publish version** — `lexisync publish -v production` freezes CDN snapshots
5. **Consume** — React via `lexisync-react` (realtime CDN) or `lexisync pull -v production`

## Setup

```bash
# monorepo root
npm install

cd examples/basic-app
cp .env.example .env
# LEXISYNC_PROJECT_ID + LEXISYNC_API_KEY
# For Vite UI also set VITE_LEXISYNC_PROJECT_ID (+ VITE_LEXISYNC_API_KEY)
```

## CLI flow

```bash
npm run sync:demo      # push locales/en.json → latest
npm start              # Node: i18next + lexisync backend
npm run publish:demo   # freeze → production (or LEXISYNC_PUBLISH_VERSION)
```

## React UI

```bash
npm run dev:web
# http://localhost:5173
```

Pin a published catalog:

```bash
VITE_LEXISYNC_VERSION=production npm run dev:web
```

CDN shape (after publish):

```
{API}/api/cdn/{projectId}/{version}/{lng}/{namespace}
```

## Packages used

| Package          | Role                                          |
| ---------------- | --------------------------------------------- |
| `lexisync`       | CLI + i18next backend + CDN client            |
| `lexisync-react` | `createLexiSyncI18n()` + `react-i18next` `<I18nextProvider>` |
