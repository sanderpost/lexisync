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

const STORAGE_KEY = 'lexisync.lng';

type TFn = (key: string, options?: Record<string, unknown>) => string;

type AppI18nValue = {
  lng: string;
  setLng: (lng: string) => void;
  t: TFn;
  pricingEnabled: boolean;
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
  const { lng, setLng } = useAppI18n();
  return { lng, setLng };
}

export function usePricingEnabled() {
  return useAppI18n().pricingEnabled;
}

function detectLng(): string {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'nl') return saved;
  } catch {
    /* ignore */
  }
  const nav = (navigator.language || 'en').toLowerCase();
  return nav.startsWith('nl') ? 'nl' : 'en';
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

/** After LexiSync loads, merge bundled fallbacks and bridge language. */
function LexiSyncBridge({
  children,
  lng,
  setLng,
  pricingEnabled,
}: {
  children: ReactNode;
  lng: string;
  setLng: (l: string) => void;
  pricingEnabled: boolean;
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
      // Prefer namespaced keys: "marketing:headline" or defaultNS common
      if (key.includes(':')) {
        const [ns, ...rest] = key.split(':');
        return String(lxT(rest.join(':'), { ...(options || {}), ns }));
      }
      // Try common first via defaultNS
      const v = String(lxT(key, options));
      if (v !== key) return v;
      // Search other namespaces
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
    }),
    [lng, setLng, t, pricingEnabled, changeLanguage]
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
  const projectId = process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID || '';
  const version = process.env.NEXT_PUBLIC_LEXISYNC_VERSION || 'production';
  const apiUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync-six.vercel.app').replace(
    /\/$/,
    ''
  );

  useEffect(() => {
    const d = detectLng();
    setLngState(d);
    document.documentElement.lang = d;
    setHydrated(true);
  }, []);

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
    }),
    [lng, setLng, pricingEnabled]
  );

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-400 text-sm" role="status">
        …
      </div>
    );
  }

  // No project configured → pure bundled offline mode
  if (!projectId) {
    return <AppI18nCtx.Provider value={offlineValue}>{children}</AppI18nCtx.Provider>;
  }

  return (
    <LexiSyncProvider
      projectId={projectId}
      apiUrl={apiUrl}
      version={version}
      lng={lng}
      fallbackLng="en"
      ns={[...NS]}
      defaultNS="common"
      saveMissing={false}
    >
      <LexiSyncBridge lng={lng} setLng={setLng} pricingEnabled={pricingEnabled}>
        {children}
      </LexiSyncBridge>
    </LexiSyncProvider>
  );
}

export function LanguageSwitcher({
  className = '',
  variant = 'dark',
}: {
  className?: string;
  variant?: 'dark' | 'light';
}) {
  const { lng, setLng, t } = useAppI18n();
  const border =
    variant === 'dark' ? 'border-slate-600 text-slate-200' : 'border-slate-300 text-slate-700';
  return (
    <label className={`inline-flex items-center gap-2 text-sm ${className}`}>
      <span className="sr-only">{t('lang.switch')}</span>
      <select
        value={lng}
        onChange={(e) => setLng(e.target.value)}
        className={`bg-transparent border rounded-md px-2 py-1 text-sm cursor-pointer ${border}`}
        aria-label={t('lang.switch')}
      >
        <option value="en">{t('lang.en')}</option>
        <option value="nl">{t('lang.nl')}</option>
      </select>
    </label>
  );
}
