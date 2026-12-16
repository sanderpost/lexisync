import { describe, expect, it } from 'vitest';
import { hashTmSource, normalizeTmSource } from '@/lib/i18n-intelligence/tm';
import { planTmImport, type TmExisting } from './tm-plan';

const hello: TmExisting = {
  id: 'e1',
  sourceLanguage: 'en',
  targetLanguage: 'nl',
  sourceHash: hashTmSource('Hello'),
  targetText: 'Hallo',
};

const plan = (
  units: {
    sourceLanguage: string;
    targetLanguage: string;
    sourceText: string;
    targetText: string;
  }[],
  conflict: 'skip' | 'overwrite',
  existing: TmExisting[] = [hello],
) =>
  planTmImport({
    units,
    projectLanguages: ['en', 'nl'],
    existing,
    conflict,
  });

describe('planTmImport', () => {
  it('counts a new pair, a normalized duplicate and a conflict', () => {
    const result = plan(
      [
        { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Hello', targetText: 'Hallo' },
        { sourceLanguage: 'EN', targetLanguage: 'nl', sourceText: '  hello ', targetText: 'hallo' },
        { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Hello', targetText: 'Hoi' },
        { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Bye', targetText: 'Doei' },
        { sourceLanguage: 'en', targetLanguage: 'fr', sourceText: 'Only', targetText: 'Seul' },
      ],
      'skip',
    );
    expect(result.counts).toEqual({ new: 1, duplicate: 2, conflict: 1, unmapped: 1, invalid: 0 });
    expect(result.unmappedLanguages).toEqual(['fr']);
    expect(result.creates.map((row) => row.targetText)).toEqual(['Doei']);
    expect(result.updates).toEqual([]);
    expect(result.samples.conflict[0].existingTarget).toBe('Hallo');
    expect(normalizeTmSource(result.creates[0].sourceText)).toBe(
      result.creates[0].sourceNormalized,
    );
  });

  it('skips a stored conflict and overwrites it with the last target in the file', () => {
    const units = [
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Hello', targetText: 'Hoi' },
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Hello', targetText: 'Goedendag' },
    ];
    expect(plan(units, 'skip').updates).toEqual([]);
    expect(plan(units, 'skip').creates).toEqual([]);
    const overwritten = plan(units, 'overwrite');
    expect(overwritten.updates).toHaveLength(1);
    expect(overwritten.updates[0].id).toBe('e1');
    expect(overwritten.updates[0].targetText).toBe('Goedendag');
    expect(overwritten.creates).toEqual([]);
  });

  it('keeps the first target in a new slot when conflicts are skipped, and the last when they are overwritten', () => {
    const units = [
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Bye', targetText: 'Doei' },
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Bye', targetText: 'Doei' },
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Bye', targetText: 'Tot ziens' },
    ];
    expect(plan(units, 'skip', []).creates.map((row) => row.targetText)).toEqual(['Doei']);
    expect(plan(units, 'overwrite', []).creates.map((row) => row.targetText)).toEqual([
      'Tot ziens',
    ]);
    expect(plan(units, 'skip', []).counts).toEqual({
      new: 1,
      duplicate: 1,
      conflict: 1,
      unmapped: 0,
      invalid: 0,
    });
  });

  it('maps en_US onto the project code and leaves an empty segment out', () => {
    const result = planTmImport({
      units: [
        { sourceLanguage: 'en_US', targetLanguage: 'nl', sourceText: 'Hi', targetText: 'Hoi' },
        { sourceLanguage: 'en-US', targetLanguage: 'nl', sourceText: '   ', targetText: 'x' },
      ],
      projectLanguages: ['en-US', 'nl'],
      existing: [],
      conflict: 'skip',
    });
    expect(result.creates[0].sourceLanguage).toBe('en-US');
    expect(result.counts.invalid).toBe(1);
    expect(result.warnings.map((w) => w.code)).toEqual(['empty_segment']);
  });
});
