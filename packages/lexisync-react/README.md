# lexisync-react

React bindings for [LexiSync](https://github.com/sanderpost/lexisync) — open-source, self-hosted translation management.

> **1.0:** `apiUrl` is required — the URL of your own LexiSync instance. There is no hosted default.

Locize-style workflow:

1. Run LexiSync ([Docker guide](https://github.com/sanderpost/lexisync/blob/main/docker/README.md)); create a project + API keys
2. Load **working copy** (`version: "latest"`) with optional `saveMissing`
3. Translate in the dashboard
4. **Publish** a version (`production`, `1.0.0`, …)
5. Pin the app to that version (CDN) or keep `latest` in dev

## Install

```bash
npm install lexisync-react lexisync i18next react-i18next
```

## Usage

```tsx
import { LexiSyncProvider, useLexiSync, useT } from 'lexisync-react';

function Copy() {
  const t = useT();
  const { changeLanguage, status } = useLexiSync();
  return (
    <>
      <h1>{t('title')}</h1>
      <button type="button" onClick={() => void changeLanguage('nl')}>
        NL
      </button>
      <p>{status}</p>
    </>
  );
}

export function App() {
  return (
    <LexiSyncProvider
      projectId={import.meta.env.VITE_LEXISYNC_PROJECT_ID}
      apiKey={import.meta.env.VITE_LEXISYNC_API_KEY}
      apiUrl="https://lexisync.example.com" // required — your LexiSync instance
      // cdnUrl="https://cdn.lexisync.example.com" // optional — default `${apiUrl}/cdn`
      version="latest" // or "production" after publish
      lng="en"
      ns="common"
      saveMissing
    >
      <Copy />
    </LexiSyncProvider>
  );
}
```

CDN URL shape after publish:

```
{apiUrl}/cdn/{projectId}/{version}/{lng}/{namespace}
# or, with a dedicated CDN host: {cdnUrl}/{projectId}/{version}/{lng}/{namespace}.json
```

## Tests

```bash
npm test
# 100% statements / branches / functions / lines on createI18n + provider
```
