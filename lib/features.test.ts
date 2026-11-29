import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isPricingEnabled, isPricingEnabledPublic, usePricingEnabled } from './features';

describe('feature flags', () => {
  const prev = { ...process.env };

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_FEATURE_PRICING;
    delete process.env.FEATURE_PRICING;
  });

  afterEach(() => {
    process.env = { ...prev };
  });

  it('defaults to false', () => {
    expect(isPricingEnabled()).toBe(false);
    expect(isPricingEnabledPublic()).toBe(false);
    expect(usePricingEnabled()).toBe(false);
  });

  it('stays disabled even when env requests pricing', () => {
    process.env.FEATURE_PRICING = 'true';
    expect(isPricingEnabled()).toBe(false);

    process.env.FEATURE_PRICING = '1';
    expect(isPricingEnabled()).toBe(false);

    process.env.FEATURE_PRICING = 'ON';
    expect(isPricingEnabled()).toBe(false);

    process.env.FEATURE_PRICING = 'false';
    expect(isPricingEnabled()).toBe(false);
  });

  it('public flag only reads NEXT_PUBLIC_', () => {
    process.env.FEATURE_PRICING = 'true';
    process.env.NEXT_PUBLIC_FEATURE_PRICING = 'false';
    // isPricingEnabled prefers NEXT_PUBLIC first
    expect(isPricingEnabled()).toBe(false);
    expect(isPricingEnabledPublic()).toBe(false);

    process.env.NEXT_PUBLIC_FEATURE_PRICING = 'true';
    expect(isPricingEnabledPublic()).toBe(false);
    expect(usePricingEnabled()).toBe(false);
  });
});
