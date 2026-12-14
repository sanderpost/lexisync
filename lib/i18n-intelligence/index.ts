/**
 * Phase 3 — i18n intelligence barrel exports.
 *
 * Pure surface only. Side-effecty helpers (the OpenAI-compatible provider
 * adapter) live in `./providers/openai-compatible`.
 */
export * from './types';
export * from './policy';
export * from './style';
export * from './glossary';
export * from './tm';
export * from './confidence';
export * from './context';
export * from './provider';

export {
  OpenAiCompatibleProvider,
  OPENAI_COMPATIBLE_PROVIDER_ID,
  AiGatewayProvider,
  AI_GATEWAY_PROVIDER_ID,
} from './providers/openai-compatible';
