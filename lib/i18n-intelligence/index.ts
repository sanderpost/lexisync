/**
 * Phase 3 — i18n intelligence barrel exports.
 *
 * Pure surface only. Side-effecty helpers (provider adapter calling the AI
 * Gateway) live in `./providers/ai-gateway`.
 */
export * from './types';
export * from './policy';
export * from './style';
export * from './glossary';
export * from './tm';
export * from './confidence';
export * from './budget';
export * from './context';
export * from './provider';

export { AiGatewayProvider, AI_GATEWAY_PROVIDER_ID } from './providers/ai-gateway';
