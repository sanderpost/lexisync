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
  /** Empty: derive the order from `provider` then `fallbackProviders`. */
  providerOrder: [],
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
    providerOrder?: unknown;
  };

  const targetLanguages =
    src.targetLanguages === 'all' || Array.isArray(src.targetLanguages)
      ? (src.targetLanguages as AutoTranslateConfig['targetLanguages'])
      : def.targetLanguages;

  const fallbackProviders = Array.isArray(src.fallbackProviders)
    ? (src.fallbackProviders.filter((v) => typeof v === 'string') as string[])
    : [...def.fallbackProviders];

  const providerOrder = Array.isArray(src.providerOrder)
    ? src.providerOrder
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim())
        .filter((v) => v.length > 0)
    : [...def.providerOrder];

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
    providerOrder,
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
 * - `enqueue`        → every source write (when AI is enabled)
 * - `enqueue_if_pro` → legacy value, treated like `enqueue`
 */
export function shouldEnqueueOnSourceWrite(
  config: AutoTranslateConfig,
  aiEnabled: boolean,
): boolean {
  if (!config.enabled) return false;
  if (!aiEnabled) return false;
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

/** Providers the job runner knows how to call, in a stable id. */
export const DEFAULT_MT_PROVIDER = 'ai-gateway' as const;
export const KNOWN_MT_PROVIDERS = [DEFAULT_MT_PROVIDER, 'deepl', 'google'] as const;
export type KnownMtProvider = (typeof KNOWN_MT_PROVIDERS)[number];

/**
 * Order for one batch: `providerOrder` when it lists anything, otherwise
 * `provider` then `fallbackProviders`. Unknown ids are dropped. An empty
 * result falls back to the OpenAI-compatible provider.
 */
export function resolveProviderOrder(config: AutoTranslateConfig): KnownMtProvider[] {
  const known = new Set<string>(KNOWN_MT_PROVIDERS);
  const source = config.providerOrder.length
    ? config.providerOrder
    : [config.provider, ...config.fallbackProviders];
  const out: KnownMtProvider[] = [];
  for (const id of source) {
    if (!known.has(id) || out.includes(id as KnownMtProvider)) continue;
    out.push(id as KnownMtProvider);
  }
  return out.length ? out : [DEFAULT_MT_PROVIDER];
}

/** Move `id` one step up (-1) or down (1). Unknown ids and the ends are unchanged. */
export function moveProvider(
  order: readonly KnownMtProvider[],
  id: KnownMtProvider,
  direction: -1 | 1,
): KnownMtProvider[] {
  const index = order.indexOf(id);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= order.length) return [...order];
  const next = order.slice();
  const [row] = next.splice(index, 1);
  next.splice(nextIndex, 0, row);
  return next;
}

/** Append a provider that is not already in the order. */
export function addProvider(
  order: readonly KnownMtProvider[],
  id: KnownMtProvider,
): KnownMtProvider[] {
  return order.includes(id) ? [...order] : [...order, id];
}

/** Drop a provider. The last remaining provider stays. */
export function removeProvider(
  order: readonly KnownMtProvider[],
  id: KnownMtProvider,
): KnownMtProvider[] {
  if (order.length <= 1) return [...order];
  const next = order.filter((item) => item !== id);
  return next.length ? next : [...order];
}
