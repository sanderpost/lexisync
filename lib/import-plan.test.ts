import { describe, expect, it } from 'vitest';
import {
  classifyImportValue,
  countStates,
  normalizeImportEntries,
  strategyApplies,
} from './import-plan';

describe('import plan (P2-04)', () => {
  it('classifies new, changed, equal and conflict', () => {
    expect(classifyImportValue(null, 'Hallo', false)).toBe('new');
    expect(classifyImportValue('', 'Hallo', false)).toBe('changed');
    expect(classifyImportValue('Hallo', 'Hallo', false)).toBe('equal');
    expect(classifyImportValue('', '', false)).toBe('equal');
    expect(classifyImportValue('Hoi', 'Hallo', false)).toBe('conflict');
    expect(classifyImportValue(null, 'Hallo', true)).toBe('conflict');
  });

  it('overwrite writes every difference, fill_empty skips conflicts, skip adds keys only', () => {
    expect(strategyApplies('overwrite', 'new')).toBe(true);
    expect(strategyApplies('overwrite', 'changed')).toBe(true);
    expect(strategyApplies('overwrite', 'conflict')).toBe(true);
    expect(strategyApplies('overwrite', 'equal')).toBe(false);
    expect(strategyApplies('fill_empty', 'changed')).toBe(true);
    expect(strategyApplies('fill_empty', 'conflict')).toBe(false);
    expect(strategyApplies('skip', 'new')).toBe(true);
    expect(strategyApplies('skip', 'changed')).toBe(false);
    expect(strategyApplies('skip', 'conflict')).toBe(false);
  });

  it('collapses duplicate values and flags a file that disagrees with itself', () => {
    const same = normalizeImportEntries(
      [
        { namespace: 'common', key: 'hello', language: 'nl', value: 'Hallo' },
        { namespace: 'common', key: 'hello', language: 'NL', value: 'Hallo' },
      ],
      { maxRows: 10 },
    );
    expect(same.ok && same.entries).toEqual([
      { namespace: 'common', key: 'hello', language: 'nl', value: 'Hallo', fileConflict: false },
    ]);

    const clash = normalizeImportEntries(
      [
        { key: 'hello', language: 'en', value: 'Hello' },
        { key: 'hello', language: 'en', value: 'Hi' },
      ],
      { maxRows: 10 },
    );
    expect(clash.ok && clash.entries[0]).toMatchObject({
      namespace: 'default',
      value: 'Hi',
      fileConflict: true,
    });
    expect(clash.ok && clash.warnings[0].code).toBe('duplicate_key');
  });

  it('uses the fallback language and refuses a row without one, or too many rows', () => {
    const filled = normalizeImportEntries([{ namespace: 'common', key: 'a', value: 'x' }], {
      fallbackLanguage: 'de',
      maxRows: 10,
    });
    expect(filled.ok && filled.entries[0].language).toBe('de');
    const missing = normalizeImportEntries([{ namespace: 'common', key: 'a', value: 'x' }], {
      maxRows: 10,
    });
    expect(missing.ok).toBe(false);
    const many = normalizeImportEntries(
      [{ namespace: 'common', key: 'a', language: 'en', value: 'x' }],
      {
        maxRows: 0,
      },
    );
    expect(many.ok).toBe(false);
    expect(countStates(['new', 'new', 'equal', 'conflict'])).toEqual({
      new: 2,
      changed: 0,
      equal: 1,
      conflict: 1,
    });
  });
});
