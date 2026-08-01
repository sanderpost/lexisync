/**
 * Confidence classification (Phase 3).
 *
 * TM matches → high / medium (exact vs normalized).
 * Provider results → mapped from optional `providerConfidence` (0..1).
 *   >= 0.8 → high
 *   >= 0.5 → medium
 *   < 0.5 → low
 * Missing provider confidence → low (conservative default).
 */
import type { Confidence } from './types';

export type ConfidenceSource = 'tm_exact' | 'tm_normalized' | 'provider';

export type ClassifyInput = {
  source: ConfidenceSource;
  providerConfidence?: number;
};

export function classifyConfidence(input: ClassifyInput): Confidence {
  if (input.source === 'tm_exact') return 'high';
  if (input.source === 'tm_normalized') return 'medium';
  // provider
  const c = input.providerConfidence;
  if (typeof c !== 'number') return 'low';
  if (c >= 0.8) return 'high';
  if (c >= 0.5) return 'medium';
  return 'low';
}
