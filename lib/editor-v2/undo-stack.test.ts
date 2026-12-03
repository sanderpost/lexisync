import { describe, expect, it } from 'vitest';
import {
  UNDO_LIMIT,
  mergeText,
  parseConflict,
  popUndo,
  pushUndo,
  type UndoEntry,
} from './undo-stack';

const e = (n: number): UndoEntry => ({
  keyId: `k${n}`,
  lang: 'nl',
  namespace: 'common',
  identifier: `id${n}`,
  previous: `v${n}`,
  previousStatus: 'active',
  revisionId: `r${n}`,
});

describe('ED-8 undo stack', () => {
  it('keeps the last 50 entries and pops the newest', () => {
    let s: UndoEntry[] = [];
    for (let i = 0; i < 60; i++) s = pushUndo(s, e(i));
    expect(s).toHaveLength(UNDO_LIMIT);
    expect(s[0].keyId).toBe('k10');
    const p = popUndo(s)!;
    expect(p.entry.keyId).toBe('k59');
    expect(p.rest).toHaveLength(49);
    expect(popUndo([])).toBeNull();
  });
  it('parses 409 bodies', () => {
    expect(parseConflict({ current: { value: 'x', revisionId: 'r', authorEmail: 'a@b' } })).toEqual(
      { value: 'x', revisionId: 'r', authorEmail: 'a@b' },
    );
    expect(parseConflict({ current: { value: '' } })).toEqual({
      value: '',
      revisionId: null,
      authorEmail: null,
    });
    expect(parseConflict({})).toBeNull();
    expect(parseConflict(null)).toBeNull();
    expect(parseConflict({ current: { value: 1 } })).toBeNull();
  });
  it('merges both versions', () => {
    expect(mergeText('Mijn', 'Hun')).toBe('Mijn\nHun');
    expect(mergeText('Zelfde', 'Zelfde')).toBe('Zelfde');
    expect(mergeText('Mijn', '')).toBe('Mijn');
    expect(mergeText('', 'Hun')).toBe('Hun');
  });
});
