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

  useEffect(() => {
    if (!i18n || status !== 'ready') return;
    for (const [l, nss] of Object.entries(FALLBACK_RESOURCES)) {
      for (const [ns, data] of Object.entries(nss)) {
        i18n.addResourceBundle(l, ns, data, true, true);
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
      if (status !== 'ready') {
        return bundleT(lng)(key, options);
      }
      if (key.includes(':')) {
        const [ns, ...rest] = key.split(':');
        return String(lxT(rest.join(':'), { ...(options || {}), ns }));
      }
      const v = String(lxT(key, options));
      if (v !== key) return v;
      for (const ns of NS) {
        const cand = String(lxT(key, { ...(options || {}), ns }));
        if (cand !== key) return cand;
      }
      return bundleT(lng)(key, options);
    },
    [lxT, status, lng]
  );

  const value = useMemo(
    () => ({
      lng,
      setLng: (next: string) => {
        setLng(next);
        void changeLanguage(next);
      },
      t,
      pricingEnabled,
      languages,
    }),
    [lng, setLng, t, pricingEnabled, changeLanguage, languages]
  );

  return <AppI18nCtx.Provider value={value}>{children}</AppI18nCtx.Provider>;
}

export function AppI18nProvider({
  children,
  pricingEnabled = false,
}: {
  children: ReactNode;
  pricingEnabled?: boolean;
}) {
  const [lng, setLngState] = useState('en');
  const [hydrated, setHydrated] = useState(false);
  const [languages, setLanguages] = useState<LangOption[]>(DEFAULT_LANGS);
  const projectId = process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID || '';
  const version = process.env.NEXT_PUBLIC_LEXISYNC_VERSION || 'production';
  const apiUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync.app').replace(
    /\/$/,
    ''
  );
  const cdnBase = (process.env.NEXT_PUBLIC_CDN_URL || 'https://cdn.lexisync.app').replace(
    /\/$/,
    ''
  );

  // Fetch available languages from LexiSync CDN meta (published catalog)
  useEffect(() => {
    if (!projectId) {
      setLanguages(DEFAULT_LANGS);
      const d = detectLng(DEFAULT_LANGS.map((l) => l.code));
      setLngState(d);
      document.documentElement.lang = d;
      setHydrated(true);
      return;
    }

    let cancelled = false;
    (async () => {
      let langs = DEFAULT_LANGS;
      try {
        const res = await fetch(
          `${cdnBase}/${projectId}/${version}/languages`,
          { cache: 'no-store' }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            languages?: { code: string; name?: string }[];
          };
          if (data.languages?.length) {
            langs = data.languages.map((l) => ({
              code: l.code,
              name: l.name || l.code,
            }));
          }
        }
      } catch {
        /* keep defaults */
      }
      if (cancelled) return;
      setLanguages(langs);
      const d = detectLng(langs.map((l) => l.code));
      setLngState(d);
      document.documentElement.lang = d;
      setHydrated(true);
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
    }),
    [lng, setLng, pricingEnabled, languages]
  );

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-400 text-sm" role="status">
        …
      </div>
    );
  }

  if (!projectId) {
    return <AppI18nCtx.Provider value={offlineValue}>{children}</AppI18nCtx.Provider>;
  }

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
        : // auto: readable on dark nav + light surfaces via color-scheme + dual tokens
          'bg-white/10 dark:bg-slate-900/70 text-current border-current/25 hover:border-current/50 backdrop-blur-sm focus:ring-sky-500/30';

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
