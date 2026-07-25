'use strict';

/**
 * Minimal demo app using the `lexisync` package as an i18next backend.
 *
 *   cp .env.example .env   # set PROJECT_ID (+ API_KEY optional)
 *   npm start
 */

const { createI18n } = require('./i18n');

async function main() {
  const i18n = await createI18n();
  const t = i18n.t.bind(i18n);
  const ns = process.env.LEXISYNC_NS || 'common';

  console.log('— LexiSync basic example —');
  console.log(`language: ${i18n.language}`);
  console.log(`namespace: ${ns}`);
  console.log('');

  // Keys that exist after sync (see locales/en.json + npm run sync:demo)
  console.log('greeting:', t('greeting'));
  console.log('cta:     ', t('cta'));
  console.log('title:   ', t('title'));

  // Missing key → falls back to key name; with API key + saveMissing it may register remotely
  console.log('missing: ', t('not_yet_in_lexisync'));

  console.log('');
  console.log('Done. Point LEXISYNC_* at your project and run: npm run sync:demo');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
