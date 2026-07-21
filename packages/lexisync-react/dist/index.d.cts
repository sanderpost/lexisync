import * as i18next from 'i18next';
import { i18n } from 'i18next';
import * as react from 'react';
import { ReactNode } from 'react';

type LexiSyncConfig = {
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
type LexiSyncStatus = 'idle' | 'loading' | 'ready' | 'error';
type LexiSyncContextValue = {
    config: Required<Pick<LexiSyncConfig, 'projectId' | 'apiUrl' | 'version'>> & LexiSyncConfig;
    status: LexiSyncStatus;
    error: Error | null;
    i18n: i18next.i18n;
    t: (key: string, options?: Record<string, unknown>) => string;
    changeLanguage: (lng: string) => Promise<void>;
    reload: () => Promise<void>;
};

declare function resolveConfig(config: LexiSyncConfig): Required<Pick<LexiSyncConfig, 'projectId' | 'apiUrl' | 'version' | 'lng' | 'defaultNS' | 'saveMissing' | 'ns'>> & LexiSyncConfig;
declare function createLexiSyncI18n(config: LexiSyncConfig): Promise<i18n>;

declare const LexiSyncContext: react.Context<LexiSyncContextValue | null>;
type LexiSyncProviderProps = LexiSyncConfig & {
    children: ReactNode;
    /** Optional pre-built i18n instance (tests / advanced). */
    i18n?: i18n;
    /**
     * When true (default), children render immediately while CDN/bootstrap loads.
     * `t()` returns the key until ready — pair with local fallbacks for zero flash.
     * Set false only if you want a hard loading gate.
     */
    suspense?: boolean;
};
declare function LexiSyncProvider(props: LexiSyncProviderProps): react.DetailedReactHTMLElement<{
    'data-lexisync-status': "idle" | "loading" | "ready";
    role: "status";
}, HTMLElement> | react.FunctionComponentElement<react.ProviderProps<LexiSyncContextValue | null>>;
declare function useLexiSync(): LexiSyncContextValue;
/** Shortcut: translation function bound to the provider instance. */
declare function useT(): (key: string, options?: Record<string, unknown>) => string;

export { type LexiSyncConfig, LexiSyncContext, type LexiSyncContextValue, LexiSyncProvider, type LexiSyncProviderProps, type LexiSyncStatus, createLexiSyncI18n, resolveConfig, useLexiSync, useT };
