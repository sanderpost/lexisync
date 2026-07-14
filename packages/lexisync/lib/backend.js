'use strict';

const { getTranslations, rowsToResource, resolveApiUrl, upsertTranslation } = require('./client');

/**
 * i18next backend plugin for LexiSync (same role as i18next-locize-backend for Locize).
 *
 * @example
 * import i18next from 'i18next';
 * import LexiSyncBackend from 'lexisync';
 *
 * i18next
 *   .use(LexiSyncBackend)
 *   .init({
 *     lng: 'en',
 *     fallbackLng: 'en',
 *     ns: ['common'],
 *     defaultNS: 'common',
 *     backend: {
 *       projectId: 'YOUR_PROJECT_ID',
 *       apiKey: 'sk_...', // required for saveMissing
 *       apiUrl: 'https://lexisync-six.vercel.app',
 *       saveMissing: true,
 *     },
 *   });
 */
class LexiSyncBackend {
  constructor(services, backendOptions = {}, i18nextOptions = {}) {
    this.services = services;
    this.options = {
      apiUrl: backendOptions.apiUrl,
      projectId: backendOptions.projectId,
      apiKey: backendOptions.apiKey,
      referenceLng: backendOptions.referenceLng || backendOptions.lng,
      ...backendOptions,
    };
    this.i18nextOptions = i18nextOptions;
    this.type = 'backend';
  }

  init(services, backendOptions = {}, i18nextOptions = {}) {
    this.services = services;
    this.options = { ...this.options, ...backendOptions };
    this.i18nextOptions = i18nextOptions;
  }

  read(language, namespace, callback) {
    const { projectId, apiUrl } = this.options;
    if (!projectId) {
      callback(new Error('LexiSync backend: projectId is required'), null);
      return;
    }

    getTranslations({ apiUrl, projectId, namespace, language })
      .then((rows) => callback(null, rowsToResource(rows)))
      .catch((err) => callback(err, null));
  }

  /** i18next saveMissing → register new keys in LexiSync */
  create(languages, namespace, key, fallbackValue) {
    const { projectId, apiKey, apiUrl, referenceLng } = this.options;
    if (!apiKey || !projectId) return;

    const lng = Array.isArray(languages) ? languages[0] : languages;
    const languageCode = lng || referenceLng || 'en';
    const value = typeof fallbackValue === 'string' ? fallbackValue : String(fallbackValue ?? key);

    upsertTranslation({
      apiUrl,
      apiKey,
      projectId,
      namespace: namespace || 'default',
      identifier: key,
      languageCode,
      value,
    }).catch((err) => {
      if (this.services?.logger?.warn) {
        this.services.logger.warn('LexiSync saveMissing failed', err);
      }
    });
  }
}

LexiSyncBackend.type = 'backend';

module.exports = LexiSyncBackend;
module.exports.default = LexiSyncBackend;