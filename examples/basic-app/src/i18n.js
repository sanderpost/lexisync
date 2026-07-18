/**
 * Basic i18next setup using the LexiSync backend (Locize-style).
 * CommonJS entry for `npm start`.
 */
require('dotenv').config();
const i18next = require('i18next');
const LexiSyncBackend = require('lexisync');

async function createI18n() {
  const projectId = process.env.LEXISYNC_PROJECT_ID;
  const apiUrl = process.env.LEXISYNC_API_URL || 'https://lexisync-six.vercel.app';
  const apiKey = process.env.LEXISYNC_API_KEY;
  const lng = process.env.LEXISYNC_LANG || 'en';
  const ns = process.env.LEXISYNC_NS || 'common';
  const version = process.env.LEXISYNC_VERSION || 'latest';

  if (!projectId) {
    throw new Error(
      'Missing LEXISYNC_PROJECT_ID. Copy .env.example → .env and paste your project id from the dashboard.'
    );
  }

  await i18next.use(LexiSyncBackend).init({
    lng,
    fallbackLng: 'en',
    ns: [ns],
    defaultNS: ns,
    interpolation: { escapeValue: false },
    backend: {
      projectId,
      apiKey,
      apiUrl,
      version,
    },
    saveMissing: Boolean(apiKey) && version === 'latest',
    saveMissingTo: 'current',
  });

  return i18next;
}

module.exports = { createI18n };