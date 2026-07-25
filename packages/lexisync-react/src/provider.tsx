import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { i18n as I18nInstance } from 'i18next';
import { createLexiSyncI18n, resolveConfig } from './createI18n';
import type { LexiSyncConfig, LexiSyncContextValue, LexiSyncStatus } from './types';

const LexiSyncContext = createContext<LexiSyncContextValue | null>(null);

export type LexiSyncProviderProps = LexiSyncConfig & {
  children: ReactNode;
  /** Optional pre-built i18n instance (tests / advanced). */
  i18n?: I18nInstance;
  /**
   * When true (default), children render immediately while CDN/bootstrap loads.
   * `t()` returns the key until ready — pair with local fallbacks for zero flash.
   * Set false only if you want a hard loading gate.
   */
  suspense?: boolean;
};

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

/** Minimal stand-in so consumers never crash before i18n boots. */
const STUB_I18N = null as unknown as I18nInstance;

export function LexiSyncProvider(props: LexiSyncProviderProps) {
  const { children, i18n: externalI18n, suspense = false, ...rawConfig } = props;
  const config = useMemo(
    () => resolveConfig(rawConfig),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stable by field
    [
      rawConfig.projectId,
      rawConfig.apiKey,
      rawConfig.apiUrl,
      rawConfig.cdnUrl,
      rawConfig.version,
      rawConfig.lng,
      rawConfig.fallbackLng,
      rawConfig.ns,
      rawConfig.defaultNS,
      rawConfig.saveMissing,
    ],
  );

  const [instance, setInstance] = useState<I18nInstance | null>(() => externalI18n ?? null);
  const [status, setStatus] = useState<LexiSyncStatus>(() => (externalI18n ? 'ready' : 'loading'));
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);

  const bootstrap = useCallback(async () => {
    if (externalI18n) {
      setInstance(externalI18n);
      setStatus('ready');
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const i18n = await createLexiSyncI18n(config);
      setInstance(i18n);
      setStatus('ready');
    } catch (e) {
      setError(toError(e));
      setStatus('error');
    }
  }, [config, externalI18n]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const changeLanguage = useCallback(async (lng: string) => {
    setInstance((current) => {
      if (current) {
        void current.changeLanguage(lng).then(() => setTick((t) => t + 1));
      }
      return current;
    });
  }, []);

  const reload = useCallback(async () => {
    if (externalI18n) {
      await externalI18n.reloadResources();
      setTick((t) => t + 1);
      return;
    }
    await bootstrap();
    setTick((t) => t + 1);
  }, [bootstrap, externalI18n]);

  const t = useCallback(
    (key: string, options?: Record<string, unknown>) => {
      void tick;
      return instance ? String(instance.t(key, options)) : key;
    },
    [instance, tick],
  );

  const value = useMemo<LexiSyncContextValue>(
    () => ({
      config,
      status,
      error,
      i18n: instance ?? STUB_I18N,
      t,
      changeLanguage,
      reload,
    }),
    [instance, status, error, config, t, changeLanguage, reload],
  );

  // Optional hard gate (legacy). Default: always paint children.
  if (suspense && !instance && status !== 'error') {
    return createElement(
      'div',
      { 'data-lexisync-status': status, role: 'status' },
      'Loading translations…',
    );
  }

  return createElement(LexiSyncContext.Provider, { value }, children);
}

export function useLexiSync(): LexiSyncContextValue {
  const ctx = useContext(LexiSyncContext);
  if (!ctx) {
    throw new Error('useLexiSync must be used within <LexiSyncProvider>');
  }
  return ctx;
}

/** Shortcut: translation function bound to the provider instance. */
export function useT() {
  return useLexiSync().t;
}

export { LexiSyncContext };
