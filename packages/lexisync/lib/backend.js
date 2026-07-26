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
      /**
       * Source language — where saveMissing pushes defaultValues.
       * Must match `Project.sourceLanguage` on the platform or /api/translations
       * will reject the write (422) with a hint to align config.
       */
      sourceLng: backendOptions.sourceLng || backendOptions.referenceLng || backendOptions.lng || 'en',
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
    const { projectId, apiKey, apiUrl, sourceLng } = this.options;
    if (!apiKey || !projectId) return;
    // saveMissing always lands in the source language of the project. If the
    // call site passes an explicit language (rare; i18next usually doesn't),
    // we still respect it — but the typical case (no language passed) now
    // writes to project.sourceLanguage, which is what saveMissing keys
    // should be in by convention.

    const lng = Array.isArray(languages) ? languages[0] : languages;
    const languageCode = lng || sourceLng;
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
