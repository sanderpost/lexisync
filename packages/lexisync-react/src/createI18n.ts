import i18next, { type i18n as I18nInstance } from 'i18next';
import LexiSyncBackend from 'lexisync';
import type { LexiSyncConfig } from './types';

export function resolveConfig(
  config: LexiSyncConfig,
): Required<
  Pick<
    LexiSyncConfig,
    'projectId' | 'apiUrl' | 'version' | 'lng' | 'defaultNS' | 'saveMissing' | 'ns'
  >
> &
  LexiSyncConfig {
  if (!config.projectId || !String(config.projectId).trim()) {
    throw new Error('LexiSync: projectId is required');
  }
  if (!config.apiUrl || !String(config.apiUrl).trim()) {
    throw new Error(
      'LexiSync: apiUrl is required — the base URL of your self-hosted LexiSync instance',
    );
  }
  const version = config.version || 'latest';
  const ns = config.ns ?? 'common';
  const defaultNS = config.defaultNS || (Array.isArray(ns) ? ns[0] : ns) || 'common';
  return {
    ...config,
    projectId: config.projectId,
    apiUrl: String(config.apiUrl).trim().replace(/\/$/, ''),
    version,
    lng: config.lng || 'en',
    fallbackLng: config.fallbackLng ?? 'en',
    ns,
    defaultNS,
    saveMissing: Boolean(config.saveMissing && config.apiKey),
  };
}

export async function createLexiSyncI18n(config: LexiSyncConfig): Promise<I18nInstance> {
  const cfg = resolveConfig(config);
  const instance = i18next.createInstance();
  const nsList = Array.isArray(cfg.ns) ? cfg.ns : [cfg.ns];

  await instance.use(LexiSyncBackend as never).init({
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
      version: cfg.version,
      ...(cfg.release || cfg.saveMissingRelease
        ? { release: cfg.release || cfg.saveMissingRelease }
        : {}),
      ...(cfg.preview === true ? { preview: true } : {}),
      ...(typeof cfg.variant === 'string' && cfg.variant.trim()
        ? { variant: cfg.variant.trim() }
        : {}),
      ...(typeof cfg.variantFallback === 'boolean' ? { variantFallback: cfg.variantFallback } : {}),
    },
    saveMissing: cfg.saveMissing,
    saveMissingTo: 'current',
    react: {
      useSuspense: false,
    } as never,
  });

  return instance;
}
