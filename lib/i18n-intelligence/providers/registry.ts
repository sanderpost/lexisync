/**
 * Provider registry (Phase 3).
 *
 * Single point that maps `ProviderId` → `TranslationProvider`. Defaults to
 * the AI Gateway adapter for unknown ids; future MT providers register
 * here without callers caring about the lookup.
 */
import { AiGatewayProvider, AI_GATEWAY_PROVIDER_ID } from './ai-gateway';
import type { TranslationProvider } from '../provider';
import type { ProviderId } from '../types';

const REGISTRY: Record<string, TranslationProvider> = {
  [AI_GATEWAY_PROVIDER_ID]: AiGatewayProvider,
};

export function registerProvider(provider: TranslationProvider): void {
  REGISTRY[provider.id] = provider;
}

/**
 * Look up a translation provider by id. Falls back to the AI Gateway
 * adapter when the id is unknown — keeps callers from having to handle
 * null returns on every call site, and is a safe default for the
 * outbox-driven job runner (it logs an error to make misconfiguration
 * visible).
 */
export function getProvider(id: ProviderId | string | null | undefined): TranslationProvider {
  const key = id || AI_GATEWAY_PROVIDER_ID;
  const hit = REGISTRY[key];
  if (hit) return hit;
  // eslint-disable-next-line no-console
  console.error(`[i18n-intelligence] unknown provider "${key}", falling back to ai-gateway`);
  return AiGatewayProvider;
}

export { AI_GATEWAY_PROVIDER_ID } from './ai-gateway';
