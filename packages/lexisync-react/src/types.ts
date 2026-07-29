export type LexiSyncConfig = {
  /** LexiSync project id from the dashboard */
  projectId: string;
  /** Secret key (sk_…) — required for saveMissing / write */
  apiKey?: string;
  /** Platform origin, default https://lexisync.app */
  apiUrl?: string;
  /** CDN origin, default https://cdn.lexisync.app when apiUrl is lexisync.app */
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
};
