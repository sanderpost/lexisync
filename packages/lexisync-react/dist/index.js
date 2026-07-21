// src/createI18n.ts
import i18next from "i18next";
import LexiSyncBackend from "lexisync";
var DEFAULT_API_URL = "https://lexisync.app";
function resolveConfig(config) {
  if (!config.projectId || !String(config.projectId).trim()) {
    throw new Error("LexiSync: projectId is required");
  }
  const version = config.version || "latest";
  const ns = config.ns ?? "common";
  const defaultNS = config.defaultNS || (Array.isArray(ns) ? ns[0] : ns) || "common";
  return {
    ...config,
    projectId: config.projectId,
    apiUrl: (config.apiUrl || DEFAULT_API_URL).replace(/\/$/, ""),
    version,
    lng: config.lng || "en",
    fallbackLng: config.fallbackLng ?? "en",
    ns,
    defaultNS,
    saveMissing: Boolean(config.saveMissing && config.apiKey && version === "latest")
  };
}
async function createLexiSyncI18n(config) {
  const cfg = resolveConfig(config);
  const instance = i18next.createInstance();
  const nsList = Array.isArray(cfg.ns) ? cfg.ns : [cfg.ns];
  await instance.use(LexiSyncBackend).init({
    lng: cfg.lng,
    fallbackLng: cfg.fallbackLng,
    ns: nsList,
    defaultNS: cfg.defaultNS,
    interpolation: { escapeValue: false },
    backend: {
      projectId: cfg.projectId,
      apiKey: cfg.apiKey,
      apiUrl: cfg.apiUrl,
      cdnUrl: cfg.cdnUrl,
      version: cfg.version
    },
    saveMissing: cfg.saveMissing,
    saveMissingTo: "current",
    react: {
      useSuspense: false
    }
  });
  return instance;
}

// src/provider.tsx
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState
} from "react";
var LexiSyncContext = createContext(null);
function toError(e) {
  return e instanceof Error ? e : new Error(String(e));
}
var STUB_I18N = null;
function LexiSyncProvider(props) {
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
      rawConfig.saveMissing
    ]
  );
  const [instance, setInstance] = useState(() => externalI18n ?? null);
  const [status, setStatus] = useState(() => externalI18n ? "ready" : "loading");
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);
  const bootstrap = useCallback(async () => {
    if (externalI18n) {
      setInstance(externalI18n);
      setStatus("ready");
      setError(null);
      return;
    }
    setStatus("loading");
    setError(null);
    try {
      const i18n = await createLexiSyncI18n(config);
      setInstance(i18n);
      setStatus("ready");
    } catch (e) {
      setError(toError(e));
      setStatus("error");
    }
  }, [config, externalI18n]);
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);
  const changeLanguage = useCallback(async (lng) => {
    setInstance((current) => {
      if (current) {
        void current.changeLanguage(lng).then(() => setTick((t2) => t2 + 1));
      }
      return current;
    });
  }, []);
  const reload = useCallback(async () => {
    if (externalI18n) {
      await externalI18n.reloadResources();
      setTick((t2) => t2 + 1);
      return;
    }
    await bootstrap();
    setTick((t2) => t2 + 1);
  }, [bootstrap, externalI18n]);
  const t = useCallback(
    (key, options) => {
      void tick;
      return instance ? String(instance.t(key, options)) : key;
    },
    [instance, tick]
  );
  const value = useMemo(
    () => ({
      config,
      status,
      error,
      i18n: instance ?? STUB_I18N,
      t,
      changeLanguage,
      reload
    }),
    [instance, status, error, config, t, changeLanguage, reload]
  );
  if (suspense && !instance && status !== "error") {
    return createElement(
      "div",
      { "data-lexisync-status": status, role: "status" },
      "Loading translations\u2026"
    );
  }
  return createElement(LexiSyncContext.Provider, { value }, children);
}
function useLexiSync() {
  const ctx = useContext(LexiSyncContext);
  if (!ctx) {
    throw new Error("useLexiSync must be used within <LexiSyncProvider>");
  }
  return ctx;
}
function useT() {
  return useLexiSync().t;
}
export {
  LexiSyncContext,
  LexiSyncProvider,
  createLexiSyncI18n,
  resolveConfig,
  useLexiSync,
  useT
};
