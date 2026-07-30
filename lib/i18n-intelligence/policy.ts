/**
 * Auto-translate policy (Phase 3).
 *
 * Default `enabled: false` so existing projects behave identically — same
 * rollout discipline as Phase 2's `review.mode=off`.
 */
import type { AutoTranslateConfig } from './types';

export const DEFAULT_AUTO_TRANSLATE_CONFIG: AutoTranslateConfig = {
  enabled: false,
  onSourceWrite: 'off',
  modes: {
    fillMissing: true,
    refreshStale: false,
    suggestOnly: false,
  },
  targetLanguages: 'all',
  provider: 'ai-gateway',
  fallbackProviders: [],
  preferTranslationMemory: true,
  tm: {
    exact: true,
    normalized: true,
  },
  writeMode: 'fill',
  review: 'follow_project',
  maxKeysPerJob: 5000,
  maxProviderCallsPerJob: 500,
};

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * Parse a raw JSON value into a normalized AutoTranslateConfig.
 * - Non-object inputs collapse to DEFAULT_AUTO_TRANSLATE_CONFIG (deep-cloned).
 * - Missing fields fall back to defaults; wrong-typed fields fall back to defaults
 *   for that field only.
 */
export function parseAutoTranslateConfig(raw: unknown): AutoTranslateConfig {
  if (!isPlainObject(raw)) {
    return cloneDefault();
  }

  const def = DEFAULT_AUTO_TRANSLATE_CONFIG;
  const src = raw as Partial<AutoTranslateConfig> & {
    modes?: Partial<AutoTranslateConfig['modes']>;
    tm?: Partial<AutoTranslateConfig['tm']>;
    targetLanguages?: unknown;
    fallbackProviders?: unknown;
  };

  const targetLanguages =
    src.targetLanguages === 'all' || Array.isArray(src.targetLanguages)
      ? (src.targetLanguages as AutoTranslateConfig['targetLanguages'])
      : def.targetLanguages;

  const fallbackProviders = Array.isArray(src.fallbackProviders)
    ? (src.fallbackProviders.filter((v) => typeof v === 'string') as string[])
    : [...def.fallbackProviders];

  return {
    enabled: bool(src.enabled, def.enabled),
    onSourceWrite:
      src.onSourceWrite === 'enqueue' ||
      src.onSourceWrite === 'enqueue_if_pro' ||
      src.onSourceWrite === 'off'
        ? src.onSourceWrite
        : def.onSourceWrite,
    modes: {
      fillMissing: bool(src.modes?.fillMissing, def.modes.fillMissing),
      refreshStale: bool(src.modes?.refreshStale, def.modes.refreshStale),
      suggestOnly: bool(src.modes?.suggestOnly, def.modes.suggestOnly),
    },
    targetLanguages,
    provider: typeof src.provider === 'string' ? src.provider : def.provider,
    fallbackProviders,
    preferTranslationMemory: bool(src.preferTranslationMemory, def.preferTranslationMemory),
    tm: {
      exact: bool(src.tm?.exact, def.tm.exact),
      normalized: bool(src.tm?.normalized, def.tm.normalized),
    },
    writeMode:
      src.writeMode === 'fill' || src.writeMode === 'refresh_stale' || src.writeMode === 'suggest'
        ? src.writeMode
        : def.writeMode,
    review:
      src.review === 'follow_project' || src.review === 'required' || src.review === 'optional'
        ? src.review
        : def.review,
    maxKeysPerJob:
      typeof src.maxKeysPerJob === 'number' && src.maxKeysPerJob > 0
        ? src.maxKeysPerJob
        : def.maxKeysPerJob,
    maxProviderCallsPerJob:
      typeof src.maxProviderCallsPerJob === 'number' && src.maxProviderCallsPerJob > 0
        ? src.maxProviderCallsPerJob
        : def.maxProviderCallsPerJob,
  };
}

function cloneDefault(): AutoTranslateConfig {
  return JSON.parse(JSON.stringify(DEFAULT_AUTO_TRANSLATE_CONFIG)) as AutoTranslateConfig;
}

/**
 * Should a source-write event enqueue an auto-translate job?
 *
 * Honors `onSourceWrite`:
 * - `off`            → never
 * - `enqueue`        → every source write (when planAiEnabled)
 * - `enqueue_if_pro` → only when planAiEnabled (defense in depth)
 */
export function shouldEnqueueOnSourceWrite(
  config: AutoTranslateConfig,
  planAiEnabled: boolean,
): boolean {
  if (!config.enabled) return false;
  if (!planAiEnabled) return false;
  if (config.onSourceWrite === 'off') return false;
  return true;
}

/**
 * Resolve the target languages a job should translate into.
 * Always excludes the reference language even when explicitly listed.
 * Returns [] when project languages are empty / no non-reference languages.
 */
export function resolveTargetLanguages(
  config: AutoTranslateConfig,
  projectLanguageCodes: string[],
  referenceLng: string,
): string[] {
  const ref = referenceLng.toLowerCase();
  // Always include reference in the known set (ProjectLanguage rows sometimes
  // only list targets like "nl", which previously made this return []).
  const all = new Set([...projectLanguageCodes, referenceLng].map((c) => String(c).toLowerCase()));

  if (config.targetLanguages === 'all') {
    return [...all].filter((code) => code !== ref);
  }

  // Explicit request (e.g. AI translate → ['nl']): honor it even when the
  // code is not yet a ProjectLanguage row. Caller upserts the language.
  return config.targetLanguages
    .map((code) => String(code).toLowerCase())
    .filter((code) => code !== ref && code.length > 0);
}
