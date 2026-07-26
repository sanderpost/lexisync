'use strict';

const { getTranslations, resolveApiUrl, upsertTranslation } = require('./client');

/**
 * i18next backend plugin for LexiSync (Locize-compatible workflow).
 *
 * Load modes:
 * - version "latest" (default): working copy — good for development + saveMissing
 * - version "production" | "1.0.0" | …: published CDN catalog (immutable, cacheable)
 *
 * @example
 * import LexiSyncBackend from 'lexisync';
 * i18next.use(LexiSyncBackend).init({
 *   backend: {
 *     projectId: '…',
 *     apiKey: 'sk_…',       // write / saveMissing
 *     version: 'latest',    // or 'production'
 *     apiUrl: 'https://…',
 *   },
 *   saveMissing: true,
 * });
 */
class LexiSyncBackend {
  constructor(services, backendOptions = {}, i18nextOptions = {}) {
    this.services = services;
    this.options = {
      apiUrl: backendOptions.apiUrl,
      cdnUrl: backendOptions.cdnUrl,
      projectId: backendOptions.projectId,
      apiKey: backendOptions.apiKey,
      version: backendOptions.version || 'latest',
      referenceLng: backendOptions.referenceLng || backendOptions.lng,
      ...backendOptions,
    };
    this.i18nextOptions = i18nextOptions;
    this.type = 'backend';
  }

  init(services, backendOptions = {}, i18nextOptions = {}) {
    this.services = services;
    this.options = { ...this.options, ...backendOptions };
    if (!this.options.version) this.options.version = 'latest';
    this.i18nextOptions = i18nextOptions;
  }

  read(language, namespace, callback) {
    const { projectId, apiUrl, cdnUrl, version } = this.options;
    if (!projectId) {
      callback(new Error('LexiSync backend: projectId is required'), null);
      return;
    }

    getTranslations({
      apiUrl,
      cdnUrl,
      projectId,
      namespace,
      language,
      version: version || 'latest',
    })
      .then((data) => callback(null, data))
      .catch((err) => callback(err, null));
  }

  /** i18next saveMissing → register new keys on the working copy (requires apiKey). */
  create(languages, namespace, key, fallbackValue) {
    const { projectId, apiKey, apiUrl, referenceLng } = this.options;
    if (!apiKey || !projectId) return;
    // Always write to the working copy (latest), regardless of which version the
    // READ path is configured for. Production users see the published catalog;
    // new keys go to latest so a translator can pick them up.

    const lng = Array.isArray(languages) ? languages[0] : languages;
    const languageCode = lng || referenceLng || 'en';
    const value = typeof fallbackValue === 'string' ? fallbackValue : String(fallbackValue ?? key);

    upsertTranslation({
      apiUrl: resolveApiUrl(apiUrl),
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
