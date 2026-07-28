import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  PLANS,
  isUnlimited,
  withinCap,
  getStripePriceId,
  planFromPriceId,
  normalizePlanId,
  utf8Bytes,
  countWords,
} from './plans';

describe('PLANS', () => {
  it('defines free and pro', () => {
    expect(PLANS.free.id).toBe('free');
    expect(PLANS.pro.id).toBe('pro');
    expect(PLANS.free.aiTranslate).toBe(false);
    expect(PLANS.pro.aiTranslate).toBe(true);
  });
});

describe('isUnlimited / withinCap', () => {
  it('treats negative as unlimited', () => {
    expect(isUnlimited(-1)).toBe(true);
    expect(isUnlimited(0)).toBe(false);
    expect(isUnlimited(5)).toBe(false);
  });

  it('withinCap respects unlimited and strict less-than', () => {
    expect(withinCap(999, -1)).toBe(true);
    expect(withinCap(4, 5)).toBe(true);
    expect(withinCap(5, 5)).toBe(false);
  });
});

describe('getStripePriceId / planFromPriceId', () => {
  const prev = { ...process.env };

  beforeEach(() => {
    process.env.STRIPE_PRICE_PRO = 'price_pro_test';
    process.env.STRIPE_PRICE_ENTERPRISE = 'price_ent_test';
  });

  afterEach(() => {
    process.env = { ...prev };
  });

  it('returns env price for pro and null for free', () => {
    expect(getStripePriceId('pro')).toBe('price_pro_test');
    expect(getStripePriceId('free')).toBeNull();
  });

  it('returns null when env var missing for pro price', () => {
    delete process.env.STRIPE_PRICE_PRO;
    expect(getStripePriceId('pro')).toBeNull();
  });

  it('maps price ids back to plans', () => {
    expect(planFromPriceId(null)).toBe('free');
    expect(planFromPriceId(undefined)).toBe('free');
    expect(planFromPriceId('price_pro_test')).toBe('pro');
    expect(planFromPriceId('price_ent_test')).toBe('pro');
    expect(planFromPriceId('price_other')).toBe('free');
  });
});

describe('normalizePlanId', () => {
  it('normalizes legacy enterprise and unknown', () => {
    expect(normalizePlanId('pro')).toBe('pro');
    expect(normalizePlanId('enterprise')).toBe('pro');
    expect(normalizePlanId('free')).toBe('free');
    expect(normalizePlanId(null)).toBe('free');
    expect(normalizePlanId(undefined)).toBe('free');
    expect(normalizePlanId('weird')).toBe('free');
  });
});

describe('utf8Bytes / countWords', () => {
  it('counts utf8 bytes', () => {
    expect(utf8Bytes('abc')).toBe(3);
    expect(utf8Bytes('é')).toBe(2); // two-byte char
    expect(utf8Bytes('')).toBe(0);
  });

  it('counts whitespace-separated words', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   ')).toBe(0);
    expect(countWords('hello')).toBe(1);
    expect(countWords('hello world')).toBe(2);
    expect(countWords('  a   b  c  ')).toBe(3);
  });
});
