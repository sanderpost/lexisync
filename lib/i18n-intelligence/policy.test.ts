import { describe, it, expect } from 'vitest';
import {
  DEFAULT_AUTO_TRANSLATE_CONFIG,
  addProvider,
  moveProvider,
  parseAutoTranslateConfig,
  removeProvider,
  resolveProviderOrder,
  shouldEnqueueOnSourceWrite,
  resolveTargetLanguages,
} from './policy';

describe('DEFAULT_AUTO_TRANSLATE_CONFIG', () => {
  it('is opt-in (enabled false) and safe for existing projects', () => {
    expect(DEFAULT_AUTO_TRANSLATE_CONFIG.enabled).toBe(false);
    expect(DEFAULT_AUTO_TRANSLATE_CONFIG.onSourceWrite).toBe('off');
    expect(DEFAULT_AUTO_TRANSLATE_CONFIG.writeMode).toBe('fill');
    expect(DEFAULT_AUTO_TRANSLATE_CONFIG.preferTranslationMemory).toBe(true);
  });
});

describe('parseAutoTranslateConfig', () => {
  it('returns defaults for null / non-object', () => {
    const a = parseAutoTranslateConfig(null);
    const b = parseAutoTranslateConfig('nope');
    expect(a).toEqual(DEFAULT_AUTO_TRANSLATE_CONFIG);
    expect(b).toEqual(DEFAULT_AUTO_TRANSLATE_CONFIG);
  });

  it('merges partial overrides over defaults', () => {
    const c = parseAutoTranslateConfig({
      enabled: true,
      onSourceWrite: 'enqueue',
      targetLanguages: ['nl', 'de'],
      maxKeysPerJob: 10,
    });
    expect(c.enabled).toBe(true);
    expect(c.onSourceWrite).toBe('enqueue');
    expect(c.targetLanguages).toEqual(['nl', 'de']);
    // Falls back to defaults for the rest
    expect(c.writeMode).toBe('fill');
    expect(c.preferTranslationMemory).toBe(true);
    expect(c.maxProviderCallsPerJob).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.maxProviderCallsPerJob);
  });

  it('falls back to defaults when keys are wrong type', () => {
    const c = parseAutoTranslateConfig({
      enabled: true, // valid bool
      targetLanguages: 'nl' as unknown as string[], // bad type → default 'all'
      tm: { exact: 'nope' as unknown as boolean, normalized: true }, // bad → default true
    });
    expect(c.enabled).toBe(true);
    expect(c.targetLanguages).toBe('all');
    expect(c.tm?.exact).toBe(true); // default
    expect(c.tm?.normalized).toBe(true);
  });

  it('falls back to defaults when called with empty object (no overrides)', () => {
    const c = parseAutoTranslateConfig({});
    expect(c).toEqual(DEFAULT_AUTO_TRANSLATE_CONFIG);
  });

  it('falls back to defaults for array inputs (not plain object)', () => {
    const c = parseAutoTranslateConfig([]);
    expect(c).toEqual(DEFAULT_AUTO_TRANSLATE_CONFIG);
  });

  it('drops non-string entries from fallbackProviders and keeps valid ones', () => {
    const c = parseAutoTranslateConfig({
      fallbackProviders: ['good', 42 as unknown as string, null as unknown as string, 'also-good'],
    });
    expect(c.fallbackProviders).toEqual(['good', 'also-good']);
  });

  it('falls back to default fallbackProviders when input is not an array', () => {
    const c = parseAutoTranslateConfig({
      fallbackProviders: 'ai-gateway' as unknown as string[],
    });
    expect(c.fallbackProviders).toEqual(DEFAULT_AUTO_TRANSLATE_CONFIG.fallbackProviders);
  });

  it('falls back to default provider when input is not a string', () => {
    const c = parseAutoTranslateConfig({ provider: 42 as unknown as string });
    expect(c.provider).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.provider);
  });

  it('falls back to default writeMode when input is invalid', () => {
    const c = parseAutoTranslateConfig({
      writeMode: 'invalid' as unknown as 'fill',
    });
    expect(c.writeMode).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.writeMode);
  });

  it('falls back to default review when input is invalid', () => {
    const c = parseAutoTranslateConfig({
      review: 'whatever' as unknown as 'follow_project',
    });
    expect(c.review).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.review);
  });

  it('falls back to default maxKeysPerJob when input is not a positive number', () => {
    const a = parseAutoTranslateConfig({ maxKeysPerJob: 'big' as unknown as number });
    const b = parseAutoTranslateConfig({ maxKeysPerJob: -5 });
    const c = parseAutoTranslateConfig({ maxKeysPerJob: 0 });
    expect(a.maxKeysPerJob).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.maxKeysPerJob);
    expect(b.maxKeysPerJob).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.maxKeysPerJob);
    expect(c.maxKeysPerJob).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.maxKeysPerJob);
  });

  it('falls back to default maxProviderCallsPerJob when input is not a positive number', () => {
    const a = parseAutoTranslateConfig({ maxProviderCallsPerJob: 'big' as unknown as number });
    const b = parseAutoTranslateConfig({ maxProviderCallsPerJob: 0 });
    expect(a.maxProviderCallsPerJob).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.maxProviderCallsPerJob);
    expect(b.maxProviderCallsPerJob).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.maxProviderCallsPerJob);
  });

  it('returns a deep-cloned default (mutation safe)', () => {
    const a = parseAutoTranslateConfig(null);
    a.enabled = true;
    a.modes.fillMissing = false;
    const b = parseAutoTranslateConfig(null);
    expect(b.enabled).toBe(false);
    expect(b.modes.fillMissing).toBe(true);
  });

  it('preserves valid writeMode, review, maxProviderCallsPerJob values', () => {
    const c = parseAutoTranslateConfig({
      writeMode: 'refresh_stale',
      review: 'required',
      maxProviderCallsPerJob: 50,
    });
    expect(c.writeMode).toBe('refresh_stale');
    expect(c.review).toBe('required');
    expect(c.maxProviderCallsPerJob).toBe(50);
  });

  it('honours explicit modes overrides', () => {
    const c = parseAutoTranslateConfig({
      modes: {
        fillMissing: false,
        refreshStale: true,
        suggestOnly: true,
      },
    });
    expect(c.modes.fillMissing).toBe(false);
    expect(c.modes.refreshStale).toBe(true);
    expect(c.modes.suggestOnly).toBe(true);
  });
});

describe('shouldEnqueueOnSourceWrite', () => {
  it('never enqueues when disabled', () => {
    const cfg = parseAutoTranslateConfig({ enabled: false, onSourceWrite: 'enqueue' });
    expect(shouldEnqueueOnSourceWrite(cfg, true)).toBe(false);
    expect(shouldEnqueueOnSourceWrite(cfg, false)).toBe(false);
  });

  it('never enqueues when plan AI is off (defense in depth)', () => {
    const cfg = parseAutoTranslateConfig({ enabled: true, onSourceWrite: 'enqueue' });
    expect(shouldEnqueueOnSourceWrite(cfg, false)).toBe(false);
  });

  it('enqueues only on source-write events when onSourceWrite=enqueue', () => {
    const cfg = parseAutoTranslateConfig({ enabled: true, onSourceWrite: 'enqueue' });
    expect(shouldEnqueueOnSourceWrite(cfg, true)).toBe(true);
  });

  it('requires pro plan for enqueue_if_pro', () => {
    const cfg = parseAutoTranslateConfig({ enabled: true, onSourceWrite: 'enqueue_if_pro' });
    expect(shouldEnqueueOnSourceWrite(cfg, false)).toBe(false);
    expect(shouldEnqueueOnSourceWrite(cfg, true)).toBe(true);
  });

  it('returns false for off', () => {
    const cfg = parseAutoTranslateConfig({ enabled: true, onSourceWrite: 'off' });
    expect(shouldEnqueueOnSourceWrite(cfg, true)).toBe(false);
  });
});

describe('resolveTargetLanguages', () => {
  it('returns all project languages when targetLanguages is "all"', () => {
    const cfg = parseAutoTranslateConfig({ targetLanguages: 'all' });
    const out = resolveTargetLanguages(cfg, ['en', 'nl', 'de'], 'en');
    expect(out).toEqual(['nl', 'de']);
  });

  it('returns explicit list (honors requested targets, not only project rows)', () => {
    const cfg = parseAutoTranslateConfig({ targetLanguages: ['nl', 'fr'] });
    const out = resolveTargetLanguages(cfg, ['en', 'nl', 'de'], 'en');
    expect(out.sort()).toEqual(['fr', 'nl']);
  });

  it('returns empty when project languages empty', () => {
    const cfg = parseAutoTranslateConfig({});
    expect(resolveTargetLanguages(cfg, [], 'en')).toEqual([]);
  });

  it('always excludes reference language even when explicitly listed', () => {
    const cfg = parseAutoTranslateConfig({ targetLanguages: ['en', 'nl'] });
    const out = resolveTargetLanguages(cfg, ['en', 'nl', 'de'], 'en');
    expect(out).toEqual(['nl']);
  });

  it('still returns targets when reference is missing from project language rows', () => {
    const cfg = parseAutoTranslateConfig({});
    // Reference is injected; nl/de remain targets.
    const out = resolveTargetLanguages(cfg, ['nl', 'de'], 'en');
    expect(out.sort()).toEqual(['de', 'nl']);
  });
});

describe('parseAutoTranslateConfig provider type guard', () => {
  it('falls back to default provider when provider is non-string', () => {
    const c = parseAutoTranslateConfig({ provider: 123 as unknown as string });
    expect(c.provider).toBe(DEFAULT_AUTO_TRANSLATE_CONFIG.provider);
  });

  it('accepts custom string provider', () => {
    const c = parseAutoTranslateConfig({ provider: 'deepl' });
    expect(c.provider).toBe('deepl');
  });
});

describe('resolveTargetLanguages — AI single-language request', () => {
  it('resolves nl when policy lists nl and project languages include en+nl', () => {
    const cfg = parseAutoTranslateConfig({ targetLanguages: ['nl'] });
    // This is the createTranslateJob path after the fix: full project list + requested on policy.
    expect(resolveTargetLanguages(cfg, ['en', 'nl', 'de'], 'en')).toEqual(['nl']);
  });

  it('with only [nl] project rows + all targets, returns nl (ref injected)', () => {
    const cfg = parseAutoTranslateConfig({ targetLanguages: 'all' });
    expect(resolveTargetLanguages(cfg, ['nl'], 'en')).toEqual(['nl']);
  });

  it('explicit nl works even when project language list is empty', () => {
    const cfg = parseAutoTranslateConfig({ targetLanguages: ['nl'] });
    expect(resolveTargetLanguages(cfg, [], 'en')).toEqual(['nl']);
  });
});

describe('provider order', () => {
  it('keeps string entries and drops blanks and non-strings', () => {
    const c = parseAutoTranslateConfig({
      providerOrder: [' deepl ', '', '  ', 3 as unknown as string, 'google'],
    });
    expect(c.providerOrder).toEqual(['deepl', 'google']);
  });

  it('falls back when providerOrder is not an array', () => {
    expect(parseAutoTranslateConfig({ providerOrder: 'deepl' }).providerOrder).toEqual([]);
  });

  it('uses providerOrder, dropping unknown ids and duplicates', () => {
    const c = parseAutoTranslateConfig({
      providerOrder: ['deepl', 'nope', 'deepl', 'google', 'ai-gateway'],
    });
    expect(resolveProviderOrder(c)).toEqual(['deepl', 'google', 'ai-gateway']);
  });

  it('derives the order from provider and fallbacks when providerOrder is empty', () => {
    const c = parseAutoTranslateConfig({
      provider: 'google',
      fallbackProviders: ['deepl', 'google', 'custom'],
    });
    expect(resolveProviderOrder(c)).toEqual(['google', 'deepl']);
  });

  it('falls back to the OpenAI-compatible provider when nothing known remains', () => {
    expect(resolveProviderOrder(parseAutoTranslateConfig({ providerOrder: ['nope'] }))).toEqual([
      'ai-gateway',
    ]);
    expect(
      resolveProviderOrder(
        parseAutoTranslateConfig({ provider: 'custom', fallbackProviders: ['also-custom'] }),
      ),
    ).toEqual(['ai-gateway']);
  });

  it('defaults to the OpenAI-compatible provider alone', () => {
    expect(resolveProviderOrder(parseAutoTranslateConfig({}))).toEqual(['ai-gateway']);
  });

  it('moves, adds and removes providers without emptying the list', () => {
    const order = ['ai-gateway', 'deepl', 'google'] as const;
    expect(moveProvider(order, 'deepl', -1)).toEqual(['deepl', 'ai-gateway', 'google']);
    expect(moveProvider(order, 'deepl', 1)).toEqual(['ai-gateway', 'google', 'deepl']);
    expect(moveProvider(order, 'ai-gateway', -1)).toEqual([...order]);
    expect(moveProvider(order, 'google', 1)).toEqual([...order]);
    expect(moveProvider(['ai-gateway'], 'deepl', 1)).toEqual(['ai-gateway']);
    expect(moveProvider(order, 'deepl', -1)).not.toBe(order);
    expect(addProvider(['ai-gateway'], 'deepl')).toEqual(['ai-gateway', 'deepl']);
    expect(addProvider(['deepl'], 'deepl')).toEqual(['deepl']);
    expect(removeProvider(['deepl', 'google'], 'deepl')).toEqual(['google']);
    expect(removeProvider(['deepl'], 'deepl')).toEqual(['deepl']);
    expect(removeProvider(['deepl', 'deepl'], 'deepl')).toEqual(['deepl', 'deepl']);
  });
});
