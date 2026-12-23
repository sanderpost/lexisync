'use strict';

const { getTranslations, resolveApiUrl, upsertTranslation } = require('./client');

/**
 * i18next backend plugin for LexiSync (Locize-compatible workflow).
 *
 * Load modes:
 * - version "latest" (default): working copy — good for development + saveMissing
 * - version "production" | "1.0.0" | …: published CDN catalog (immutable, cacheable)
 *
 * Reference language (Locize term):
 *   backend.referenceLng  — where saveMissing pushes defaultValues.
 *   Must match Project.referenceLng on the platform.
 *   Deprecated alias: backend.sourceLng (same meaning).
 *
 * Source release targeting (SR-03):
 *   backend.release (alias: backend.saveMissingRelease) — optional open source release that
 *   keys pushed by saveMissing are added to (plus newer open releases). Independent of
 *   `version`, so a dev app can read `latest` and still target e.g. release "2.15.0".
 *
 * Source release preview (SR-05):
 *   backend.preview — when true and version is a named release (not "latest"), read the
 *   working copy scoped to that release's key manifest via
 *   /cdn/{projectId}/{version}/preview/{lng}/{ns}. Ignored for version "latest".
 *
 * Composable variants (VAR-04):
 *   backend.variant — optional variant slug; reads
 *   /cdn/{projectId}/{version}[/preview]/variants/{variant}/{lng}/{ns}. Ignored for
 *   version "latest" (the working copy has no published variant bundles).
 *   backend.variantFallback — when the variant bundle returns HTTP 404 (unknown,
 *   unpublished or archived variant), retry once against Base (default true). Set false
 *   to surface the 404. Other errors (500, 429, network) never fall back.
 *
 * @example
 * import LexiSyncBackend from 'lexisync';
 * i18next.use(LexiSyncBackend).init({
 *   backend: {
 *     projectId: '…',
 *     apiKey: 'sk_…',
 *     version: 'production',
 *     referenceLng: 'nl',
 *   },
 *   saveMissing: true,
 * });
 */
class LexiSyncBackend {
  constructor(services, backendOptions = {}, i18nextOptions = {}) {
    this.services = services;
    this.options = this.#normalizeOptions(backendOptions);
    this.i18nextOptions = i18nextOptions;
    this.type = 'backend';
  }

  #normalizeOptions(backendOptions = {}) {
    const referenceLng =
      backendOptions.referenceLng ||
      backendOptions.sourceLng || // deprecated alias
      backendOptions.lng ||
      'en';
    return {
      apiUrl: backendOptions.apiUrl,
      cdnUrl: backendOptions.cdnUrl,
      projectId: backendOptions.projectId,
      apiKey: backendOptions.apiKey,
      version: backendOptions.version || 'latest',
      referenceLng,
      // Keep sourceLng as a mirrored deprecated property for older call sites.
      sourceLng: referenceLng,
      ...backendOptions,
      // Re-assert after spread so aliases cannot drift.
      referenceLng,
      sourceLng: referenceLng,
    };
  }

  init(services, backendOptions = {}, i18nextOptions = {}) {
    this.services = services;
    this.options = this.#normalizeOptions({ ...this.options, ...backendOptions });
    if (!this.options.version) this.options.version = 'latest';
    this.i18nextOptions = i18nextOptions;
  }

  read(language, namespace, callback) {
    const { projectId, apiUrl, cdnUrl, version, preview, variant, variantFallback } = this.options;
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
      preview: preview === true,
      variant,
      variantFallback,
    })
      .then((data) => callback(null, data))
      .catch((err) => callback(err, null));
  }

  /** i18next saveMissing → working copy in the project reference language. */
  create(languages, namespace, key, fallbackValue) {
    const { projectId, apiKey, apiUrl, referenceLng } = this.options;
    const release = this.options.release || this.options.saveMissingRelease || undefined;
    if (!apiKey || !projectId) return;

    const lng = Array.isArray(languages) ? languages[0] : languages;
    // Prefer explicit language from i18next when provided; otherwise referenceLng.
    const languageCode = lng || referenceLng;
    const value = typeof fallbackValue === 'string' ? fallbackValue : String(fallbackValue ?? key);

    upsertTranslation({
      apiUrl: resolveApiUrl(apiUrl),
      apiKey,
      projectId,
      namespace: namespace || 'default',
      identifier: key,
      languageCode,
      value,
      release: typeof release === 'string' ? release : undefined,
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
