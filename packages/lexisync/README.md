# lexisync

Official CLI and **i18next** backend for [LexiSync](https://lexisync-six.vercel.app) translation management.

## Install

```bash
npm install lexisync
# or run without installing:
npx lexisync --help
```

For runtime loading in your app:

```bash
npm install lexisync i18next
```

## CLI

```bash
# One-off (npx)
npx lexisync init -n "Acme"
npx lexisync sync -p PROJECT_ID -f ./locales/en.json -l en
npx lexisync pull -p PROJECT_ID -n common -l en -o ./locales/en.json

# After npm install -g lexisync
lexisync sync -p PROJECT_ID -f ./locales/nl.json -l nl
```

Set `LEXISYNC_API_URL` to your self-hosted instance (default: production LexiSync).

Config is stored in `~/.lexisync/config.json`.

## i18next backend (like Locize)

Plug LexiSync in as your i18next backend so translations load from the platform without redeploying copy changes.

```javascript
import i18next from 'i18next';
import LexiSyncBackend from 'lexisync';

await i18next
  .use(LexiSyncBackend)
  .init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['common', 'auth'],
    defaultNS: 'common',
    backend: {
      projectId: 'YOUR_PROJECT_ID',
      apiKey: 'sk_your_secret_key', // optional for read; required for saveMissing
      apiUrl: 'https://lexisync-six.vercel.app',
    },
    saveMissing: true,
    saveMissingTo: 'current',
  });
```

### CommonJS

```javascript
const i18next = require('i18next');
const LexiSyncBackend = require('lexisync');

i18next.use(LexiSyncBackend).init({
  backend: { projectId: '...', apiKey: '...' },
});
```

## Publish (maintainers)

From the monorepo root:

```bash
npm run publish:lexisync
```

Requires npm login and the `lexisync` package name on your scope.

## License

MIT