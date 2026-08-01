import { describe, it, expect } from 'vitest';
import {
  parseAiPricing,
  DEFAULT_AI_PRICING,
  estimateCostCentsWithPricing,
  estimateBatchCostCentsWithPricing,
} from './ai-pricing';

describe('parseAiPricing', () => {
  it('returns defaults for null', () => {
    const p = parseAiPricing(null);
    expect(p.model).toBe(DEFAULT_AI_PRICING.model);
    expect(p.baseUrl).toContain('http');
    expect(p.enabled).toBe(true);
  });

  it('merges partial overrides', () => {
    const p = parseAiPricing({ inputUsdPerMTok: 0.05, model: 'openai/gpt-5-nano' });
    expect(p.inputUsdPerMTok).toBe(0.05);
    expect(p.model).toBe('openai/gpt-5-nano');
    expect(p.outputUsdPerMTok).toBe(DEFAULT_AI_PRICING.outputUsdPerMTok);
  });

  it('rejects negative numbers', () => {
    const p = parseAiPricing({ inputUsdPerMTok: -1, maxKeysPerRequest: 0 });
    expect(p.inputUsdPerMTok).toBe(DEFAULT_AI_PRICING.inputUsdPerMTok);
    expect(p.maxKeysPerRequest).toBeGreaterThanOrEqual(1);
  });
});

describe('estimateCostCentsWithPricing', () => {
  const rates = { inputUsdPerMTok: 0.1, outputUsdPerMTok: 0.4 };

  it('zero tokens → 0', () => {
    expect(estimateCostCentsWithPricing(0, 0, rates)).toBe(0);
  });

  it('tiny usage rounds up to at least 1¢', () => {
    expect(estimateCostCentsWithPricing(1000, 1000, rates)).toBeGreaterThanOrEqual(1);
  });

  it('scales with rates', () => {
    const cheap = estimateCostCentsWithPricing(1_000_000, 0, {
      inputUsdPerMTok: 0.1,
      outputUsdPerMTok: 0,
    });
    const dear = estimateCostCentsWithPricing(1_000_000, 0, {
      inputUsdPerMTok: 1.0,
      outputUsdPerMTok: 0,
    });
    expect(dear).toBeGreaterThan(cheap);
  });
});

describe('estimateBatchCostCentsWithPricing', () => {
  it('grows with item count', () => {
    const rates = { inputUsdPerMTok: 1, outputUsdPerMTok: 4 };
    expect(estimateBatchCostCentsWithPricing(0, rates)).toBe(0);
    expect(estimateBatchCostCentsWithPricing(1000, rates)).toBeGreaterThan(
      estimateBatchCostCentsWithPricing(10, rates),
    );
  });
});
