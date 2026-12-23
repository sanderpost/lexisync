# lexisync

Official **CLI**, **i18next backend**, and HTTP client for [LexiSync](https://github.com/sanderpost/lexisync) — open-source, self-hosted, Locize-style translation management.

[Self-hosting](https://github.com/sanderpost/lexisync/blob/main/docker/README.md) · API discovery: `{your-instance}/api/v1` · OpenAPI: `{your-instance}/api/v1/openapi.json`

> **1.0 breaking change:** there is no hosted default any more. Pass `apiUrl` (or set
> `LEXISYNC_API_URL` / `lexisync config api-url`) pointing at your own LexiSync instance.

## Install

```bash
npm install lexisync
# optional peer for the i18next backend
npm install i18next
```

```bash
npx lexisync --help
```

Requires **Node.js ≥ 20**.

## Quick start

1. Run your own instance ([Docker guide](https://github.com/sanderpost/lexisync/blob/main/docker/README.md)) and create a project
2. Copy **project id** and secret API key (`sk_…`)
3. Sync source strings, translate, publish a version, load from CDN

```bash
npx lexisync config api-url https://lexisync.example.com
npx lexisync config api-key sk_your_secret
npx lexisync sync -p YOUR_PROJECT_ID -f ./locales/en.json -l en
npx lexisync publish -p YOUR_PROJECT_ID -v production
npx lexisync pull -p YOUR_PROJECT_ID -n common -l en -v production -o ./locales/en.json
```

Config is stored in `~/.lexisync/config.json`. The server URL comes from `LEXISYNC_API_URL` or `lexisync config api-url` (**required — no default**). The CDN defaults to `{apiUrl}/cdn`; override with `LEXISYNC_CDN_URL` if you serve catalogs from a dedicated host.

## Locize-style workflow

| Step            | What                                                              |
| --------------- | ----------------------------------------------------------------- |
| 1. Keys         | Dashboard → `projectId` + `sk_…` / `pub_…`                        |
| 2. Working copy | `lexisync sync` and/or `saveMissing: true` → version **`latest`** |
| 3. Translate    | Dashboard → project → Translate & publish                         |
| 4. Publish      | `lexisync publish -v production` → PublicationManifest + CDN tag  |
| 5. Ship         | App loads `version: "production"` (live tag) or `latest` (dev)    |
| 6. Rollback     | Dashboard **Releases** → Restore to CDN (working copy untouched)  |

See the docs at [https://lexisync.app](https://lexisync.app).

Several app releases at once (OTAP): see [Source Releases](../../docs/source-releases.md)
(`lexisync release …`, `lexisync sync --release <name>`, backend `release` and `preview` options).

**CDN (no auth):**

```
GET {apiUrl}/cdn/{projectId}/{version}/{lng}/{namespace}
GET {apiUrl}/cdn/{projectId}/{version}/languages
```

With a dedicated CDN host (`cdnUrl`): `{cdnUrl}/{projectId}/{version}/{lng}/{namespace}.json`

## CLI

```text
lexisync init [-n name] [--api-key <key>]
                                     Create org; if it already exists its key
                                     cannot be shown again, so pass --api-key
                                     or create one at <server>/settings/api-keys
lexisync sync -p <id> -f <file> -l <lng> [--format <id>] [--strict-plurals]
lexisync sync -p <id> -f ./locales/{lng}.json [--format json-nested]
lexisync pull -p <id> -n <ns> -l <lng> [-v latest|production] -o <file> [--format <id>] [--strict-plurals]
lexisync pull -p <id> --format po -o ./locales/{lng}.po
lexisync publish -p <id> -v <version>   Snapshot working copy → CDN
lexisync versions -p <id>               List published versions
lexisync release create <name> -p <id>  Register a source release [--from <release>] [--no-freeze-previous]
lexisync release list -p <id>           List source releases
lexisync release freeze <name> -p <id>  Freeze a source release and pin its values
```

Global flags (where supported): `--api-url`, `--api-key` / env `LEXISYNC_API_KEY`.

`sync` and `pull` print the CLDR plural forms missing for that language
(i18next falls back to `_other`). They exit 1 for those gaps only with
`--strict-plurals`.

`--format` uploads or downloads a file format (`json-nested`, `yaml`, `po`,
`xliff-1.2`, `xliff-2.0`, `android-xml`, `arb`, `strings`, `stringsdict`,
`xcstrings`, `csv`, `xlsx`). A path with `{lng}` (`./locales/{lng}.json`)
syncs every matching file and writes every language. Pass `-l` to keep a
single language. `csv`, `xlsx` and `xcstrings` are one file for every
language, so `{lng}` does not apply to those.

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
    apiUrl: 'https://lexisync.example.com', // required — your LexiSync instance
    // cdnUrl: 'https://cdn.lexisync.example.com', // optional — default `${apiUrl}/cdn`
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

### Composable variants

Set `variant` to read a published variant bundle (or its preview on Dev/Test):

```js
backend: {
  projectId: 'YOUR_PROJECT_ID',
  apiUrl: 'https://lexisync.example.com',
  version: '2.15.0', // named version / source release (ignored for "latest")
  variant: 'tickets', // optional variant slug
  // variantFallback: false, // default true: a variant 404 falls back once to Base
  // preview: true,          // Dev/Test: unpublished working copy of that release
}
```

| Mode                     | App host (`{apiUrl}/cdn`)                                              | Dedicated CDN host (`cdnUrl`)                                                |
| ------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Published variant        | `/{projectId}/{version}/variants/{variant}/{lng}/{ns}`                   | `/{projectId}/{version}/variants/{variant}/{lng}/{ns}.json`                   |
| Preview variant          | `/{projectId}/{version}/preview/variants/{variant}/{lng}/{ns}`           | `/{projectId}/{version}/preview/variants/{variant}/{lng}/{ns}.json`           |
| Variant languages        | `/{projectId}/{version}[/preview]/variants/{variant}/languages`          | `/{projectId}/{version}[/preview]/variants/{variant}/languages`               |

The variant slug is trimmed and URL-encoded; an empty value keeps the Base URLs. When the
variant bundle returns HTTP 404 (unknown, unpublished or archived variant), the backend
retries once against the matching Base URL (same preview mode) unless
`variantFallback: false`. Other errors (500, 429, network failures) never fall back.

The HTTP client (`lexisync/client`) accepts `variant` / `variantFallback` on `cdnUrl` and
`getTranslations`, and exports `cdnLanguagesUrl` and `getCdnLanguages` for the languages
listing with the same fallback.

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

const apiUrl = 'https://lexisync.example.com'; // your instance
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
cdnUrl({ apiUrl, projectId: '…', version: 'production', language: 'en', namespace: 'common' });
// → https://lexisync.example.com/cdn/…/production/en/common
```

## License

MIT
