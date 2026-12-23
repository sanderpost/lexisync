export type LexiSyncConfig = {
  /** LexiSync project id from the dashboard */
  projectId: string;
  /** Secret key (sk_…) — required for saveMissing / write */
  apiKey?: string;
  /** Base URL of your self-hosted LexiSync instance (required, no default) */
  apiUrl: string;
  /** Optional dedicated CDN origin; default `${apiUrl}/cdn` */
  cdnUrl?: string;
  /**
   * Catalog version (READ path):
   * - `latest` — working copy (dev, saveMissing)
   * - `production` / `1.0.0` / … — published CDN snapshot
   *
   * saveMissing always writes to the working copy regardless of this value.
   */
  version?: string;
  lng?: string;
  fallbackLng?: string | string[];
  ns?: string | string[];
  defaultNS?: string;
  /** Auto-push missing keys to working copy (needs apiKey). */
  saveMissing?: boolean;
  /**
   * SR-03: optional open source release that keys pushed by saveMissing are added to
   * (plus newer open releases). Independent of `version`.
   */
  release?: string;
  /** Alias of `release`. */
  saveMissingRelease?: string;

  /**
   * SR-05: when true and `version` is a named source release (not `latest`), read the
   * working copy scoped to that release's key manifest (CDN preview route).
   * Default false; ignored for `version: 'latest'`.
   */
  preview?: boolean;

  /**
   * VAR-04: optional composable variant slug. Reads the variant bundle
   * (`.../{version}[/preview]/variants/{variant}/{lng}/{ns}`). Ignored when empty or when
   * `version` is `latest`.
   */
  variant?: string;
  /**
   * VAR-04: when the variant bundle returns HTTP 404 (unknown, unpublished or archived
   * variant), fall back once to Base. Default true; set false to surface the 404.
   */
  variantFallback?: boolean;
};
