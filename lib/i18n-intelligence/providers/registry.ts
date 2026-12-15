/**
 * Provider registry (Phase 3).
 *
 * Single point that maps `ProviderId` → `TranslationProvider`. Defaults to
 * the OpenAI-compatible adapter for unknown ids; future MT providers register
 * here without callers caring about the lookup.
 */
import { OpenAiCompatibleProvider, OPENAI_COMPATIBLE_PROVIDER_ID } from './openai-compatible';
import { DeepLProvider, DEEPL_PROVIDER_ID } from './deepl';
import { GoogleProvider, GOOGLE_PROVIDER_ID } from './google';
import type { TranslationProvider } from '../provider';
import type { ProviderId } from '../types';

const REGISTRY: Record<string, TranslationProvider> = {
  [OPENAI_COMPATIBLE_PROVIDER_ID]: OpenAiCompatibleProvider,
  [DEEPL_PROVIDER_ID]: DeepLProvider,
  [GOOGLE_PROVIDER_ID]: GoogleProvider,
};

export function registerProvider(provider: TranslationProvider): void {
  REGISTRY[provider.id] = provider;
}

/**
 * Look up a translation provider by id. Falls back to the OpenAI-compatible
 * adapter when the id is unknown — keeps callers from having to handle
 * null returns on every call site, and is a safe default for the
 * outbox-driven job runner (it logs an error to make misconfiguration
 * visible).
 */
export function getProvider(id: ProviderId | string | null | undefined): TranslationProvider {
  const key = id || OPENAI_COMPATIBLE_PROVIDER_ID;
  const hit = REGISTRY[key];
  if (hit) return hit;
  // eslint-disable-next-line no-console
  console.error(
    `[i18n-intelligence] unknown provider "${key}", falling back to the OpenAI-compatible provider`,
  );
  return OpenAiCompatibleProvider;
}

export { OPENAI_COMPATIBLE_PROVIDER_ID, AI_GATEWAY_PROVIDER_ID } from './openai-compatible';
