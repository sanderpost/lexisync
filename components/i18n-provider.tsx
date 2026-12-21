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
import i18next, { type i18n as I18n } from 'i18next';
import { I18nextProvider, useTranslation } from 'react-i18next';
import LexiSyncBackend from 'lexisync';
import { EDITOR_NS, editorResources } from '@/lib/editor-v2/i18n';
import { LANG_COOKIE, authResources } from '@/lib/auth-i18n';

/**
 * App i18n — LexiSync dogfoods itself.
 *
 * Pipeline:
 *   1. <I18nInit> mounts. On the client, it builds an i18next instance wired to
 *      the LexiSync backend. The CDN is read from the published version
 *      (default "production") — clients always see a frozen, stable catalog.
 *   2. <I18nextProvider i18n={i18n}> wraps the app.
 *   3. Components use react-i18next's useTranslation() — t('key', { defaultValue: '…' }).
 *      The defaultValue is the source-of-truth EN copy in code; missing keys are
 *      pushed via i18next saveMissing to the working copy (version: 'current').
 *   4. Translation happens in the editor (which reads from "current"). When
 *      you're happy, publish to "production" and the next load of the app
 *      picks up the new strings.
 *
 * No bundled fallback .json files in the repo: source strings live as defaultValue
 * in the components themselves. LexiSync is the canonical store.
 */

const NS = ['common', 'marketing', 'auth', 'dashboard'] as const;

/**
 * Auth copy (sign-in, forgot/reset password) is bundled EN + NL as the `auth`
 * namespace, like the editor copy, so the auth pages follow the user's language
 * without a published catalog. See lib/auth-i18n.
 */

/**
 * ED-28: the Editor v2 UI copy ships with the app (EN + NL, bundled, checked at
 * compile time and by tests) as the i18next namespace `editor`. It is registered
 * as bundled `resources` next to the CDN-backed namespaces, so the editor
 * follows the same language switcher and works offline / on self-hosted
 * instances without a published catalog. `partialBundledLanguages` lets the
 * LexiSync backend keep loading the other namespaces.
 */
const BUNDLED = {
  ns: [...NS, EDITOR_NS],
  resources: {
    en: { ...editorResources.en, ...authResources.en },
    nl: { ...editorResources.nl, ...authResources.nl },
  },
  partialBundledLanguages: true,
};

/** Self-hosted: default to this instance (the app serves catalogs at /cdn). */
function currentOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
}

type LangOption = { code: string; name: string };

const STORAGE_KEY = 'lexisync.lng';

const SUPPORTED_LANGS: LangOption[] = [
  { code: 'en', name: 'English' },
  { code: 'nl', name: 'Nederlands' },
];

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

/**
 * Small context for locale switching UI (current language + the project's
 * published language list). Translation strings themselves come straight from
 * useTranslation() — no custom t() wrapper needed.
 */
type LocaleCtx = {
  lng: string;
  setLng: (lng: string) => void;
  languages: LangOption[];
};

const LocaleContext = createContext<LocaleCtx | null>(null);

export function useLocaleCtx(): LocaleCtx {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocaleCtx must be used within <I18nInit>');
  return ctx;
}

/**
 * Client-only wrapper. Mounts the i18next instance with the LexiSync backend,
 * fetches the published language list from the CDN catalog, and provides the
 * locale context for the LanguageSwitcher + lang state.
 *
 * SSR: render a minimal stub so first paint always has the shell. The real
 * i18n instance is created on mount and replaces the stub once ready.
 */
export function I18nInit({
  children,
  projectId,
  version,
  apiUrl,
  cdnUrl,
  apiKey,
  /**
   * Locize-style reference language — where saveMissing lands.
   * Must match Project.referenceLng or /api/translations returns 422.
   */
  referenceLng,
  /** @deprecated use referenceLng */
  sourceLanguage,
  saveMissing,
}: {
  children: ReactNode;
  projectId?: string;
  version?: string;
  apiUrl?: string;
  cdnUrl?: string;
  /** Server-side only — passed in by the server component, never inlined. */
  apiKey?: string;
  /** Locize-style reference language (saveMissing target). */
  referenceLng?: string;
  /** @deprecated alias of referenceLng */
  sourceLanguage?: string;
  /** Auto-push missing keys (only effective with apiKey). */
  saveMissing?: boolean;
}) {
  const resolvedApiUrl = (apiUrl || currentOrigin()).replace(/\/$/, '');
  const resolvedCdnUrl = (cdnUrl || `${resolvedApiUrl}/cdn`).replace(/\/$/, '');
  const resolvedVersion = version || 'production';
  const resolvedReferenceLng = (referenceLng || sourceLanguage || 'en').toLowerCase();
  const [lng, setLngState] = useState<string>(
    // BUG-01: start from the server-rendered default so the first client render
    // matches SSR (React #418); the mount effect below applies the saved/browser language.
    () => SUPPORTED_LANGS[0]?.code || 'en',
  );
  const [languages, setLanguages] = useState<LangOption[]>(SUPPORTED_LANGS);
  // Build a synchronous stub i18next instance so useTranslation() consumers
  // always find an I18nextProvider in the tree — even during SSR/SSG before
  // the LexiSync backend has been wired up. Without this, react-i18next
  // throws "NO_I18NEXT_INSTANCE" warnings and consumers fall back to key-only
  // output, never updating when the real instance arrives.
  const [i18nInstance, setI18nInstance] = useState<I18n>(() => {
    const stub = i18next.createInstance();
    void stub.init({
      lng: SUPPORTED_LANGS[0]?.code || 'en',
      fallbackLng: 'en',
      ...BUNDLED,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
      // No backend — stub t() returns defaultValue or the key.
      react: { useSuspense: false } as never,
    });
    return stub;
  });

  // Wire up the real LexiSync-backed instance on mount. Replace the stub so
  // t() calls start resolving against the CDN catalog.
  useEffect(() => {
    if (!projectId) {
      setI18nInstance((prev) => {
        if (prev.options.backend) return prev;
        // No project — keep the stub but make sure it has no backend reference.
        return prev;
      });
      return;
    }
    // READ version is the configured `version` (typically "production").
    // saveMissing ALWAYS writes to the working copy ("current") regardless
    // of what we read from — that is the Locize convention. The catalog
    // editor reads from "current" (its own data API); the app reads from
    // "production" (the CDN). saveMissing is gated on the env flag plus
    // a writable API key — no version check needed because i18next's
    // saveMissingTo is a write-side-only parameter.
    const wantSaveMissing = Boolean(saveMissing && apiKey);
    const instance = i18next.createInstance();
    void instance
      .use(LexiSyncBackend as never)
      .init({
        lng,
        fallbackLng: 'en',
        ...BUNDLED,
        defaultNS: 'common',
        interpolation: { escapeValue: false },
        backend: {
          projectId,
          apiKey,
          apiUrl: resolvedApiUrl,
          cdnUrl: resolvedCdnUrl,
          version: resolvedVersion, // read path
          referenceLng: resolvedReferenceLng, // saveMissing write target (Locize-style)
        },
        saveMissing: wantSaveMissing,
        saveMissingTo: 'current', // write path into the working copy; never publishes to CDN
        react: { useSuspense: false } as never,
      })
      .then(() => setI18nInstance(instance))
      .catch((err) => {
        // Surface init failures so silent empty UIs don't look like a "switch doesn't work" bug.
        console.error('LexiSync i18n init failed', err);
        // Keep the stub — at least the UI keeps working with defaultValues.
      });
    return () => {
      // Don't tear down on every prop change — the instance is stable.
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional mount-once
  }, []);

  // Detect preferred language once on mount.
  useEffect(() => {
    const d = detectLng(languages.map((l) => l.code));
    setLngState(d);
    if (typeof document !== 'undefined') document.documentElement.lang = d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Enrich language list from the published CDN catalog.
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      try {
        // The CDN only ever serves published versions. The "current" version
        // is an internal working copy used by the editor and saveMissing;
        // it does not exist on the CDN. Always fetch the language list from
        // the published catalog (`production`) regardless of what the
        // configured version is.
        const res = await fetch(`${resolvedCdnUrl}/${projectId}/production/languages`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { languages?: { code: string; name?: string }[] };
        if (cancelled || !data.languages?.length) return;
        const langs = data.languages.map((l) => ({ code: l.code, name: l.name || l.code }));
        setLanguages(langs);
        try {
          if (!localStorage.getItem(STORAGE_KEY)) {
            const d = detectLng(langs.map((l) => l.code));
            setLngState(d);
            if (typeof document !== 'undefined') document.documentElement.lang = d;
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
  }, [projectId, resolvedVersion, resolvedCdnUrl]);

  // Keep the language cookie in sync with the detected/saved language, so the
  // server (reset emails, auth responses) sees the same choice.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.cookie = `${LANG_COOKIE}=${encodeURIComponent(lng)}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }, [lng]);

  // Sync lng → i18next instance once it's ready.
  useEffect(() => {
    if (!i18nInstance) return;
    if (i18nInstance.language !== lng) {
      i18nInstance
        .changeLanguage(lng)
        .catch((err) => console.error('LexiSync changeLanguage failed', err));
    }
  }, [lng, i18nInstance]);

  const setLng = useCallback((next: string) => {
    setLngState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
    // Signed-in users: remember the choice on the account (User.locale). Anonymous
    // visitors get 401, which is ignored.
    void fetch('/api/account/locale', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ locale: next }),
    }).catch(() => undefined);
    // Mirror the choice in a cookie so server responses and emails can follow it.
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
      document.cookie = `${LANG_COOKIE}=${encodeURIComponent(next)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }
  }, []);

  const localeValue = useMemo<LocaleCtx>(
    () => ({ lng, setLng, languages }),
    [lng, setLng, languages],
  );

  const tree = <LocaleContext.Provider value={localeValue}>{children}</LocaleContext.Provider>;
  // key={i18nInstance.language} forces React to remount the subtree whenever the
  // active i18next language changes. This guarantees that every useTranslation()
  // consumer re-renders against the freshly loaded bundle, even if the changeLanguage
  // event is missed or the CDN load is slow.
  return (
    <I18nextProvider key={i18nInstance.language} i18n={i18nInstance}>
      {tree}
    </I18nextProvider>
  );
}

export function LanguageSwitcher({
  className = '',
  variant = 'auto',
}: {
  className?: string;
  variant?: 'dark' | 'light' | 'auto';
}) {
  const { lng, setLng, languages } = useLocaleCtx();
  const { t } = useTranslation();

  const styles =
    variant === 'dark'
      ? 'bg-slate-900/80 text-slate-100 border-slate-600 hover:border-slate-400 focus:ring-sky-500/40'
      : variant === 'light'
        ? 'bg-white text-slate-800 border-slate-300 hover:border-sky-300 focus:ring-sky-500/30 dark:bg-lx-surface-subtle dark:text-slate-100 dark:border-lx-line-strong dark:hover:border-sky-500'
        : 'bg-white/10 dark:bg-slate-900/70 text-current border-current/25 hover:border-current/50 backdrop-blur-sm focus:ring-sky-500/30';

  return (
    <label className={`inline-flex items-center gap-2 text-sm ${className}`}>
      <span className="sr-only">{t('common:lang.switch')}</span>
      <select
        value={languages.some((l) => l.code === lng) ? lng : languages[0]?.code || lng}
        onChange={(e) => setLng(e.target.value)}
        className={`border rounded-md px-2.5 py-1.5 text-sm cursor-pointer outline-none focus:ring-2 transition-colors ${styles}`}
        aria-label={t('common:lang.switch')}
      >
        {languages.map((l) => (
          <option
            key={l.code}
            value={l.code}
            className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
          >
            {l.name || l.code}
          </option>
        ))}
      </select>
    </label>
  );
}
