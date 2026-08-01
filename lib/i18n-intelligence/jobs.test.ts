import { describe, it, expect } from 'vitest';
import { selectJobCandidates } from './jobs';

/**
 * selectJobCandidates is the pure half of the job engine. It's the
 * one piece in jobs.ts that doesn't need Prisma, so we cover it here
 * without standing up a DB.
 *
 * jobs.ts itself is DB-bound and stays out of vitest coverage.
 */
describe('selectJobCandidates', () => {
  const baseKeys = [
    { keyId: 'k1', identifier: 'greeting', sourceValue: 'Hello', sourceRevisionId: 'rev-1' },
    { keyId: 'k2', identifier: 'farewell', sourceValue: 'Bye', sourceRevisionId: 'rev-2' },
    { keyId: 'k3', identifier: 'empty', sourceValue: null, sourceRevisionId: null },
  ];

  it('fillMissing picks empty targets (no translation row, or value null)', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl', 'de'],
      keys: baseKeys,
      translations: [
        // k1 has an existing nl value → not empty → skipped in fillMissing.
        { keyId: 'k1', languageCode: 'nl', value: 'Hallo', stale: false },
        // k1 de is missing → fill_missing.
        // k2 nl is missing → fill_missing.
        // k2 de is empty string → still fill_missing (hasValue false).
        { keyId: 'k2', languageCode: 'de', value: '', stale: false },
      ],
      modes: { fillMissing: true, refreshStale: false, suggestOnly: false },
      maxKeysPerJob: 500,
    });

    const pair = (o: { keyId: string; languageCode: string }) => `${o.keyId}/${o.languageCode}`;
    expect(out.map(pair).sort()).toEqual(['k1/de', 'k2/de', 'k2/nl']);
    expect(out.every((c) => c.reason === 'fill_missing')).toBe(true);
    expect(out.find((c) => c.keyId === 'k1' && c.languageCode === 'de')?.sourceText).toBe('Hello');
  });

  it('refreshStale picks stale rows only; ignores non-stale and missing', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl', 'de'],
      keys: baseKeys,
      translations: [
        { keyId: 'k1', languageCode: 'nl', value: 'Hallo', stale: true },
        { keyId: 'k1', languageCode: 'de', value: 'Hallo', stale: false },
        { keyId: 'k2', languageCode: 'nl', value: null, stale: false },
      ],
      modes: { fillMissing: false, refreshStale: true, suggestOnly: false },
      maxKeysPerJob: 500,
    });

    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      keyId: 'k1',
      languageCode: 'nl',
      reason: 'refresh_stale',
      sourceRevisionId: 'rev-1',
    });
  });

  it('both modes: fillMissing + refreshStale together', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl', 'de'],
      keys: [
        { keyId: 'k1', identifier: 'greeting', sourceValue: 'Hello', sourceRevisionId: 'rev-1' },
        { keyId: 'k2', identifier: 'farewell', sourceValue: 'Bye', sourceRevisionId: null },
      ],
      translations: [
        { keyId: 'k1', languageCode: 'nl', value: 'Hallo', stale: true },
        // k1 de missing → fill_missing
        // k2 nl missing → fill_missing
        // k2 de stale → refresh_stale
        { keyId: 'k2', languageCode: 'de', value: 'Tschüss (alt)', stale: true },
      ],
      modes: { fillMissing: true, refreshStale: true, suggestOnly: false },
      maxKeysPerJob: 500,
    });

    const byPair = new Map(out.map((c) => [`${c.keyId}/${c.languageCode}`, c]));
    expect(byPair.get('k1/nl')?.reason).toBe('refresh_stale');
    expect(byPair.get('k1/de')?.reason).toBe('fill_missing');
    expect(byPair.get('k2/nl')?.reason).toBe('fill_missing');
    expect(byPair.get('k2/de')?.reason).toBe('refresh_stale');
    expect(byPair.size).toBe(4);
  });

  it('caps output at maxKeysPerJob', () => {
    const keys = Array.from({ length: 50 }, (_, i) => ({
      keyId: `k${i}`,
      identifier: `k${i}`,
      sourceValue: `Hello ${i}`,
      sourceRevisionId: null,
    }));
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl'],
      keys,
      translations: [], // every (k, nl) is empty → fillMissing every time
      modes: { fillMissing: true, refreshStale: false, suggestOnly: false },
      maxKeysPerJob: 7,
    });
    expect(out).toHaveLength(7);
    // Output should be the first 7 keys in iteration order.
    expect(out.map((c) => c.keyId)).toEqual(['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6']);
  });

  it('skips keys with null sourceValue entirely (cannot translate)', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl'],
      keys: [
        { keyId: 'k-empty', identifier: 'empty', sourceValue: null, sourceRevisionId: null },
        { keyId: 'k-ok', identifier: 'ok', sourceValue: 'Hi', sourceRevisionId: 'r' },
      ],
      translations: [],
      modes: { fillMissing: true, refreshStale: false, suggestOnly: false },
      maxKeysPerJob: 500,
    });
    expect(out).toHaveLength(1);
    expect(out[0].keyId).toBe('k-ok');
  });

  it('skips reference language if it appears in targetLanguages list', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      // Reference accidentally included — selector must skip it.
      targetLanguages: ['en', 'nl', 'de'],
      keys: baseKeys,
      translations: [],
      modes: { fillMissing: true, refreshStale: false, suggestOnly: false },
      maxKeysPerJob: 500,
    });
    const languages = new Set(out.map((c) => c.languageCode));
    expect(languages.has('en')).toBe(false);
    expect(languages.has('nl')).toBe(true);
    expect(languages.has('de')).toBe(true);
    // k3 has no source value → only k1/k2 contribute.
    expect(out.every((c) => c.keyId === 'k1' || c.keyId === 'k2')).toBe(true);
  });

  it('returns [] when targetLanguages is empty', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: [],
      keys: baseKeys,
      translations: [],
      modes: { fillMissing: true, refreshStale: true, suggestOnly: true },
      maxKeysPerJob: 500,
    });
    expect(out).toEqual([]);
  });

  it('emits nothing when both modes are disabled even if rows are empty/stale', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl'],
      keys: [{ keyId: 'k1', identifier: 'a', sourceValue: 'Hi', sourceRevisionId: 'r' }],
      translations: [
        { keyId: 'k1', languageCode: 'nl', value: null, stale: false },
        { keyId: 'k1', languageCode: 'nl', value: 'old', stale: true },
      ],
      modes: { fillMissing: false, refreshStale: false, suggestOnly: false },
      maxKeysPerJob: 500,
    });
    expect(out).toEqual([]);
  });
});

describe('selectJobCandidates whitespace', () => {
  it('treats whitespace-only target as missing', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl'],
      keys: [{ keyId: 'k1', identifier: 'a', sourceValue: 'Hello', sourceRevisionId: null }],
      translations: [{ keyId: 'k1', languageCode: 'nl', value: '   ', stale: false }],
      modes: { fillMissing: true, refreshStale: false, suggestOnly: false },
      maxKeysPerJob: 50,
    });
    expect(out).toHaveLength(1);
    expect(out[0].reason).toBe('fill_missing');
  });

  it('skips empty source', () => {
    const out = selectJobCandidates({
      referenceLng: 'en',
      targetLanguages: ['nl'],
      keys: [{ keyId: 'k1', identifier: 'a', sourceValue: '  ', sourceRevisionId: null }],
      translations: [],
      modes: { fillMissing: true, refreshStale: false, suggestOnly: false },
      maxKeysPerJob: 50,
    });
    expect(out).toHaveLength(0);
  });
});
