'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { LexiSyncProvider, useLexiSync } from 'lexisync-react';
import commonEn from '@/locales/en/common.json';
import commonNl from '@/locales/nl/common.json';
import marketingEn from '@/locales/en/marketing.json';
import marketingNl from '@/locales/nl/marketing.json';
import authEn from '@/locales/en/auth.json';
import authNl from '@/locales/nl/auth.json';
import dashboardEn from '@/locales/en/dashboard.json';
import dashboardNl from '@/locales/nl/dashboard.json';

const NS = ['common', 'marketing', 'auth', 'dashboard'] as const;

type Dict = Record<string, string>;
type Bundles = Record<string, Record<string, Dict>>;
type LangOption = { code: string; name: string };

const FALLBACK_RESOURCES: Bundles = {
  en: {
    common: commonEn as Dict,
    marketing: marketingEn as Dict,
    auth: authEn as Dict,
    dashboard: dashboardEn as Dict,
  },
  nl: {
    common: commonNl as Dict,
    marketing: marketingNl as Dict,
    auth: authNl as Dict,
    dashboard: dashboardNl as Dict,
  },
};

const DEFAULT_LANGS: LangOption[] = [
  { code: 'en', name: 'English' },
  { code: 'nl', name: 'Nederlands' },
];

const STORAGE_KEY = 'lexisync.lng';

type TFn = (key: string, options?: Record<string, unknown>) => string;

type AppI18nValue = {
  lng: string;
  setLng: (lng: string) => void;
  t: TFn;
  pricingEnabled: boolean;
  languages: LangOption[];
  /** true once remote CDN catalog is ready (optional polish). Shell never waits on this. */
  remoteReady: boolean;
};

const AppI18nCtx = createContext<AppI18nValue | null>(null);

export function useAppI18n(): AppI18nValue {
  const ctx = useContext(AppI18nCtx);
  if (!ctx) throw new Error('useAppI18n must be used within AppI18nProvider');
  return ctx;
}

export function useAppT(): TFn {
  return useAppI18n().t;
}

export function useLocale() {
  const { lng, setLng, languages } = useAppI18n();
  return { lng, setLng, languages };
}

export function usePricingEnabled() {
  return useAppI18n().pricingEnabled;
}

function detectLng(available: string[]): string {
  if (typeof window === 'undefined') return available[0] || 'en';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && available.includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  const nav = (navigator.language || 'en').toLowerCase();
  const exact = available.find((c) => c.toLowerCase() === nav);
  if (exact) return exact;
  const base = nav.split('-')[0];
  const partial = available.find((c) => c.toLowerCase().startsWith(base));
  return partial || available[0] || 'en';
}

function interpolate(template: string, opts?: Record<string, unknown>) {
  if (!opts) return template;
  let s = template;
  for (const [k, v] of Object.entries(opts)) {
    s = s.replace(new RegExp(`{{${k}}}`, 'g'), String(v));
  }
  return s;
}

function lookupBundled(lng: string, key: string): string | undefined {
  if (key.includes(':')) {
    const [ns, ...rest] = key.split(':');
    const k = rest.join(':');
    return FALLBACK_RESOURCES[lng]?.[ns]?.[k] ?? FALLBACK_RESOURCES.en?.[ns]?.[k];
  }
  for (const ns of NS) {
    const hit = FALLBACK_RESOURCES[lng]?.[ns]?.[key];
    if (hit) return hit;
  }
  for (const ns of NS) {
    const hit = FALLBACK_RESOURCES.en?.[ns]?.[key];
    if (hit) return hit;
  }
  return undefined;
}

function bundleT(lng: string): TFn {
  return (key, opts) => {
    const raw = lookupBundled(lng, key) ?? key;
    return interpolate(raw, opts);
  };
}

function LexiSyncBridge({
  children,
  lng,
  setLng,
  pricingEnabled,
  languages,
}: {
  children: ReactNode;
  lng: string;
  setLng: (l: string) => void;
  pricingEnabled: boolean;
  languages: LangOption[];
}) {
  const { i18n, status, t: lxT, changeLanguage } = useLexiSync();

  // Seed bundled EN/NL so first paint + offline always have full UI copy
  useEffect(() => {
    if (!i18n || typeof i18n.addResourceBundle !== 'function') return;
    for (const [l, nss] of Object.entries(FALLBACK_RESOURCES)) {
      for (const [ns, data] of Object.entries(nss)) {
        i18n.addResourceBundle(l, ns, data, true, false);
      }
    }
  }, [i18n, status]);

  useEffect(() => {
    if (status !== 'ready' || !i18n) return;
    if (i18n.language !== lng) {
      void changeLanguage(lng);
    }
  }, [lng, i18n, status, changeLanguage]);

  const t = useCallback<TFn>(
    (key, options) => {
      // Prefer explicit locale bundle for the selected language first.
      // Remote CDN can return EN via i18n fallback while lng is nl — that
      // used to "stick" English and made the language switcher look broken.
      const exact =
        key.includes(':')
          ? (() => {
              const [ns, ...rest] = key.split(':');
              return FALLBACK_RESOURCES[lng]?.[ns]?.[rest.join(':')];
            })()
          : (() => {
              for (const ns of NS) {
                const hit = FALLBACK_RESOURCES[lng]?.[ns]?.[key];
                if (hit) return hit;
              }
              return undefined;
            })();
      if (exact !== undefined) return interpolate(exact, options);

      if (status === 'ready') {
        if (key.includes(':')) {
          const [ns, ...rest] = key.split(':');
          const k = rest.join(':');
          const v = String(lxT(k, { ...(options || {}), ns }));
          if (v !== k && v !== key) return v;
        } else {
          const v = String(lxT(key, options));
          if (v !== key) return v;
          for (const ns of NS) {
            const cand = String(lxT(key, { ...(options || {}), ns }));
            if (cand !== key) return cand;
          }
        }
      }

      // EN (or other) bundled fallback
      return bundleT(lng)(key, options);
    },
    [lxT, status, lng]
  );

  const value = useMemo(
    () => ({
      lng,
      setLng: (next: string) => {
        setLng(next);
        // Always try to sync i18n instance; no-op until ready
        void changeLanguage(next);
      },
      t,
      pricingEnabled,
      languages,
      remoteReady: status === 'ready',
    }),
    [lng, setLng, t, pricingEnabled, changeLanguage, languages, status]
  );

  return <AppI18nCtx.Provider value={value}>{children}</AppI18nCtx.Provider>;
}

/**
 * App shell always paints immediately with bundled EN (default) copy.
 * Browser language / localStorage is applied after mount (no blank gate).
 * CDN/remote strings hydrate in the background when projectId is set.
 */
export function AppI18nProvider({
  children,
  pricingEnabled = false,
}: {
  children: ReactNode;
  pricingEnabled?: boolean;
}) {
  // SSR + first client paint: always English bundled defaults (stable shell)
  const [lng, setLngState] = useState('en');
  const [languages, setLanguages] = useState<LangOption[]>(DEFAULT_LANGS);
  const projectId = process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID || '';
  const version = process.env.NEXT_PUBLIC_LEXISYNC_VERSION || 'production';
  const apiUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync.app').replace(/\/$/, '');
  const cdnBase = (process.env.NEXT_PUBLIC_CDN_URL || 'https://cdn.lexisync.app').replace(/\/$/, '');

  // Detect preferred language after mount — never block first paint
  useEffect(() => {
    const d = detectLng(DEFAULT_LANGS.map((l) => l.code));
    setLngState(d);
    document.documentElement.lang = d;
  }, []);

  // Optional: enrich language list from published CDN catalog
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${cdnBase}/${projectId}/${version}/languages`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          languages?: { code: string; name?: string }[];
        };
        if (cancelled || !data.languages?.length) return;
        const langs = data.languages.map((l) => ({
          code: l.code,
          name: l.name || l.code,
        }));
        setLanguages(langs);
        // If user has no saved preference yet, re-detect against fuller list
        try {
          if (!localStorage.getItem(STORAGE_KEY)) {
            const d = detectLng(langs.map((l) => l.code));
            setLngState(d);
            document.documentElement.lang = d;
          }
        } catch {
          /* ignore */
        }
      } catch {
        /* keep defaults */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, version, cdnBase]);

  const setLng = useCallback((next: string) => {
    setLngState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
    if (typeof document !== 'undefined') document.documentElement.lang = next;
  }, []);

  const offlineValue = useMemo(
    () => ({
      lng,
      setLng,
      t: bundleT(lng),
      pricingEnabled,
      languages,
      remoteReady: false,
    }),
    [lng, setLng, pricingEnabled, languages]
  );

  // No project → pure bundled offline UI (instant)
  if (!projectId) {
    return <AppI18nCtx.Provider value={offlineValue}>{children}</AppI18nCtx.Provider>;
  }

  // With project: shell still instant via bridge bundled t until CDN ready
  return (
    <LexiSyncProvider
      projectId={projectId}
      apiUrl={apiUrl}
      cdnUrl={cdnBase}
      version={version}
      lng={lng}
      fallbackLng="en"
      ns={[...NS]}
      defaultNS="common"
      saveMissing={false}
      suspense={false}
    >
      <LexiSyncBridge
        lng={lng}
        setLng={setLng}
        pricingEnabled={pricingEnabled}
        languages={languages}
      >
        {children}
      </LexiSyncBridge>
    </LexiSyncProvider>
  );
}

export function LanguageSwitcher({
  className = '',
  variant = 'auto',
}: {
  className?: string;
  /** dark = slate UI on dark bg; light = on white; auto = CSS that works on both */
  variant?: 'dark' | 'light' | 'auto';
}) {
  const { lng, setLng, t, languages } = useAppI18n();

  const styles =
    variant === 'dark'
      ? 'bg-slate-900/80 text-slate-100 border-slate-600 hover:border-slate-400 focus:ring-sky-500/40'
      : variant === 'light'
        ? 'bg-white text-slate-800 border-slate-300 hover:border-slate-400 focus:ring-sky-500/30'
        : 'bg-white/10 dark:bg-slate-900/70 text-current border-current/25 hover:border-current/50 backdrop-blur-sm focus:ring-sky-500/30';

  return (
    <label className={`inline-flex items-center gap-2 text-sm ${className}`}>
      <span className="sr-only">{t('lang.switch')}</span>
      <select
        value={languages.some((l) => l.code === lng) ? lng : languages[0]?.code || lng}
        onChange={(e) => setLng(e.target.value)}
        className={`border rounded-md px-2.5 py-1.5 text-sm cursor-pointer outline-none focus:ring-2 transition-colors ${styles}`}
        aria-label={t('lang.switch')}
      >
        {languages.map((l) => (
          <option key={l.code} value={l.code} className="text-slate-900 bg-white">
            {l.name || l.code}
          </option>
        ))}
      </select>
    </label>
  );
}
