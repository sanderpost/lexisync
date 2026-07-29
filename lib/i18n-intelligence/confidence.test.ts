import { describe, it, expect } from 'vitest';
import { classifyConfidence } from './confidence';

describe('classifyConfidence', () => {
  it('exact TM match is high', () => {
    expect(classifyConfidence({ source: 'tm_exact' })).toBe('high');
  });

  it('normalized TM match is medium by default', () => {
    expect(classifyConfidence({ source: 'tm_normalized' })).toBe('medium');
  });

  it('provider with no confidence defaults to low', () => {
    expect(classifyConfidence({ source: 'provider' })).toBe('low');
  });

  it('provider with high confidence is high', () => {
    expect(classifyConfidence({ source: 'provider', providerConfidence: 0.95 })).toBe('high');
  });

  it('provider with medium confidence is medium', () => {
    expect(classifyConfidence({ source: 'provider', providerConfidence: 0.7 })).toBe('medium');
  });

  it('provider with low confidence is low', () => {
    expect(classifyConfidence({ source: 'provider', providerConfidence: 0.4 })).toBe('low');
  });

  it('provider confidence threshold defaults at 0.8 / 0.5', () => {
    expect(classifyConfidence({ source: 'provider', providerConfidence: 0.8 })).toBe('high');
    expect(classifyConfidence({ source: 'provider', providerConfidence: 0.5 })).toBe('medium');
    expect(classifyConfidence({ source: 'provider', providerConfidence: 0.499 })).toBe('low');
  });
});
