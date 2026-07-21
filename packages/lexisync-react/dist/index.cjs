"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  LexiSyncContext: () => LexiSyncContext,
  LexiSyncProvider: () => LexiSyncProvider,
  createLexiSyncI18n: () => createLexiSyncI18n,
  resolveConfig: () => resolveConfig,
  useLexiSync: () => useLexiSync,
  useT: () => useT
});
module.exports = __toCommonJS(index_exports);

// src/createI18n.ts
var import_i18next = __toESM(require("i18next"), 1);
var import_lexisync = __toESM(require("lexisync"), 1);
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
  const instance = import_i18next.default.createInstance();
  const nsList = Array.isArray(cfg.ns) ? cfg.ns : [cfg.ns];
  await instance.use(import_lexisync.default).init({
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
var import_react = require("react");
var LexiSyncContext = (0, import_react.createContext)(null);
function toError(e) {
  return e instanceof Error ? e : new Error(String(e));
}
var STUB_I18N = null;
function LexiSyncProvider(props) {
  const { children, i18n: externalI18n, suspense = false, ...rawConfig } = props;
  const config = (0, import_react.useMemo)(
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
  const [instance, setInstance] = (0, import_react.useState)(() => externalI18n ?? null);
  const [status, setStatus] = (0, import_react.useState)(() => externalI18n ? "ready" : "loading");
  const [error, setError] = (0, import_react.useState)(null);
  const [tick, setTick] = (0, import_react.useState)(0);
  const bootstrap = (0, import_react.useCallback)(async () => {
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
  (0, import_react.useEffect)(() => {
    void bootstrap();
  }, [bootstrap]);
  const changeLanguage = (0, import_react.useCallback)(async (lng) => {
    setInstance((current) => {
      if (current) {
        void current.changeLanguage(lng).then(() => setTick((t2) => t2 + 1));
      }
      return current;
    });
  }, []);
  const reload = (0, import_react.useCallback)(async () => {
    if (externalI18n) {
      await externalI18n.reloadResources();
      setTick((t2) => t2 + 1);
      return;
    }
    await bootstrap();
    setTick((t2) => t2 + 1);
  }, [bootstrap, externalI18n]);
  const t = (0, import_react.useCallback)(
    (key, options) => {
      void tick;
      return instance ? String(instance.t(key, options)) : key;
    },
    [instance, tick]
  );
  const value = (0, import_react.useMemo)(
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
    return (0, import_react.createElement)(
      "div",
      { "data-lexisync-status": status, role: "status" },
      "Loading translations\u2026"
    );
  }
  return (0, import_react.createElement)(LexiSyncContext.Provider, { value }, children);
}
function useLexiSync() {
  const ctx = (0, import_react.useContext)(LexiSyncContext);
  if (!ctx) {
    throw new Error("useLexiSync must be used within <LexiSyncProvider>");
  }
  return ctx;
}
function useT() {
  return useLexiSync().t;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LexiSyncContext,
  LexiSyncProvider,
  createLexiSyncI18n,
  resolveConfig,
  useLexiSync,
  useT
});
