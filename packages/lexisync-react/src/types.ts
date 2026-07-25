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
   * Catalog version:
   * - `latest` — working copy (dev, saveMissing)
   * - `production` / `1.0.0` / … — published CDN snapshot
   */
  version?: string;
  lng?: string;
  fallbackLng?: string | string[];
  ns?: string | string[];
  defaultNS?: string;
  /** Auto-push missing keys to working copy (needs apiKey, version latest) */
  saveMissing?: boolean;
};

export type LexiSyncStatus = 'idle' | 'loading' | 'ready' | 'error';

export type LexiSyncContextValue = {
  config: Required<Pick<LexiSyncConfig, 'projectId' | 'apiUrl' | 'version'>> & LexiSyncConfig;
  status: LexiSyncStatus;
  error: Error | null;
  i18n: import('i18next').i18n;
  t: (key: string, options?: Record<string, unknown>) => string;
  changeLanguage: (lng: string) => Promise<void>;
  reload: () => Promise<void>;
};
