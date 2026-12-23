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

### Composable variants

```tsx
<LexiSyncProvider
  projectId="…"
  apiUrl="https://lexisync.example.com"
  version="2.15.0"
  variant="tickets" // optional; loads .../{version}/variants/tickets/{lng}/{ns}
  // variantFallback={false} // default true: variant 404 falls back once to Base
  // preview                 // Dev/Test preview of the release, also with variant
>
  <Copy />
</LexiSyncProvider>
```

`variant` is trimmed; an empty value keeps Base. It is ignored for `version: "latest"`.
By default, an HTTP 404 from the variant bundle (unknown, unpublished or archived variant)
falls back once to Base; set `variantFallback: false` to surface the 404. Other errors do
not fall back.

## Tests

```bash
npm test
# 100% statements / branches / functions / lines on createI18n + provider
```
