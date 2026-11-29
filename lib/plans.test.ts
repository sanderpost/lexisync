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
  it('defines pro only', () => {
    expect(PLANS.pro.id).toBe('pro');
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


describe('normalizePlanId', () => {
  it('normalizes legacy enterprise and unknown', () => {
    expect(normalizePlanId('pro')).toBe('pro');
    expect(normalizePlanId('enterprise')).toBe('pro');
    expect(normalizePlanId('pro')).toBe('pro');
    expect(normalizePlanId(null)).toBe('pro');
    expect(normalizePlanId(undefined)).toBe('pro');
    expect(normalizePlanId('weird')).toBe('pro');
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
