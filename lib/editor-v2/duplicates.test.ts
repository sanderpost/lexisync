import { describe, expect, it } from 'vitest';
import { duplicateGroups, planPropagation } from './duplicates';

describe('duplicateGroups', () => {
  it('groups by normalized source (case, spacing), across namespaces; ignores empty and singles', () => {
    const g = duplicateGroups([
      { keyId: 'a', value: 'Save file' },
      { keyId: 'b', value: '  save   FILE ' },
      { keyId: 'c', value: 'Open' },
      { keyId: 'd', value: '' },
      { keyId: 'e', value: null },
      { keyId: 'f', value: '' },
    ]);
    expect(g.get('a')).toEqual(['a', 'b']);
    expect(g.get('b')).toEqual(['a', 'b']);
    expect(g.has('c')).toBe(false);
    expect(g.has('d')).toBe(false);
  });
});

describe('planPropagation', () => {
  it('writes empty ones, keeps different ones unless chosen, leaves equal ones', () => {
    const targets = [
      { keyId: 'empty', current: '' },
      { keyId: 'none', current: null },
      { keyId: 'same', current: 'Opslaan' },
      { keyId: 'diff', current: 'Bewaren' },
      { keyId: 'diff2', current: 'Wegschrijven' },
    ];
    expect(planPropagation('Opslaan', targets)).toEqual({
      write: ['empty', 'none'],
      skippedDifferent: ['diff', 'diff2'],
      unchanged: ['same'],
    });
    expect(planPropagation('Opslaan', targets, new Set(['diff'])).write).toEqual([
      'empty',
      'none',
      'diff',
    ]);
  });
});
