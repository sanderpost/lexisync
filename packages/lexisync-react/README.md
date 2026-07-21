# lexisync-react

React bindings for [LexiSync](https://lexisync.app) — Locize-style workflow:

1. Create org + API keys in the dashboard  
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
      <button type="button" onClick={() => void changeLanguage('nl')}>NL</button>
      <p>{status}</p>
    </>
  );
}

export function App() {
  return (
    <LexiSyncProvider
      projectId={import.meta.env.VITE_LEXISYNC_PROJECT_ID}
      apiKey={import.meta.env.VITE_LEXISYNC_API_KEY}
      apiUrl="https://lexisync.app"       // optional default
      // cdnUrl="https://cdn.lexisync.app" // optional — auto for lexisync.app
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
https://cdn.lexisync.app/{projectId}/{version}/{lng}/{namespace}.json
```

## Tests

```bash
npm test
# 100% statements / branches / functions / lines on createI18n + provider
```
