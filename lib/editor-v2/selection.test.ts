import { describe, expect, it } from 'vitest';
import {
  SELECTION_MAX,
  addIds,
  checkState,
  pairId,
  parseBulkRequest,
  parsePairId,
  planApprove,
  pruneSelection,
  selectionSummary,
  toggleIds,
  visiblePairs,
  withTag,
} from './selection';

describe('pair ids', () => {
  it('round-trips', () => {
    expect(parsePairId(pairId('k1', 'pt-br'))).toEqual({ keyId: 'k1', lang: 'pt-br' });
  });
});

describe('toggle / add / state', () => {
  it('toggles a group: adds unless all are selected', () => {
    const a = toggleIds(new Set(), ['x', 'y']);
    expect([...a]).toEqual(['x', 'y']);
    expect(checkState(a, ['x', 'y', 'z'])).toBe('some');
    expect(checkState(a, ['x', 'y'])).toBe('all');
    expect(checkState(a, ['z'])).toBe('none');
    expect([...toggleIds(a, ['x', 'y'])]).toEqual([]);
    expect([...toggleIds(a, ['y', 'z'])].sort()).toEqual(['x', 'y', 'z']);
    expect(toggleIds(a, []).size).toBe(2);
    expect([...addIds(a, ['y', 'q'])]).toEqual(['x', 'y', 'q']);
  });
});

describe('visiblePairs', () => {
  it('visible targets plus empty hidden languages with showEmpty; never the source', () => {
    const keys = [
      { id: 'a', filled: ['en', 'nl', 'de'] },
      { id: 'b', filled: ['en'] },
    ];
    const opts = { source: 'en', visible: ['en', 'nl', 'fr'], hidden: ['de'], showEmpty: true };
    expect(visiblePairs(keys, opts)).toEqual(['a|nl', 'a|fr', 'b|nl', 'b|fr', 'b|de']);
    expect(visiblePairs(keys, { ...opts, showEmpty: false })).toEqual([
      'a|nl',
      'a|fr',
      'b|nl',
      'b|fr',
    ]);
  });
});

describe('pruneSelection', () => {
  it('keeps the same set when nothing changes; drops hidden languages', () => {
    const sel = new Set(['a|nl', 'a|de']);
    const same = pruneSelection(sel, { visible: ['nl'], hidden: ['de'], showEmpty: true });
    expect(same).toBe(sel);
    expect([...pruneSelection(sel, { visible: ['nl'], hidden: ['de'], showEmpty: false })]).toEqual(
      ['a|nl'],
    );
  });
});

describe('selectionSummary', () => {
  it('counts pairs and keys', () => {
    expect(selectionSummary(new Set(['a|nl', 'a|de', 'b|nl']))).toEqual({ pairs: 3, keys: 2 });
  });
});

describe('parseBulkRequest', () => {
  const pairs = [
    { keyId: 'a', lang: 'nl' },
    { keyId: 'a', lang: 'nl' },
    { keyId: 'b', lang: 'de' },
  ];
  it('accepts and dedupes', () => {
    expect(parseBulkRequest({ action: 'approve', pairs })).toEqual({
      ok: true,
      value: { action: 'approve', pairs: [pairs[0], pairs[2]] },
    });
  });
  it('validates', () => {
    expect(parseBulkRequest(null)).toEqual({ ok: false, error: 'unknown action' });
    expect(parseBulkRequest({ action: 'nuke', pairs })).toMatchObject({ ok: false });
    expect(parseBulkRequest({ action: 'clear', pairs: [] })).toEqual({
      ok: false,
      error: 'pairs required',
    });
    expect(parseBulkRequest({ action: 'clear', pairs: 'x' })).toMatchObject({ ok: false });
    expect(
      parseBulkRequest({
        action: 'clear',
        pairs: Array.from({ length: SELECTION_MAX + 1 }, (_, i) => ({
          keyId: `k${i}`,
          lang: 'nl',
        })),
      }),
    ).toEqual({ ok: false, error: `at most ${SELECTION_MAX} pairs` });
    expect(parseBulkRequest({ action: 'clear', pairs: [{ keyId: 'a' }] })).toEqual({
      ok: false,
      error: 'invalid pair',
    });
    expect(parseBulkRequest({ action: 'clear', pairs: [null] })).toMatchObject({ ok: false });
    expect(parseBulkRequest({ action: 'clear', pairs: [{ keyId: '', lang: 'nl' }] })).toMatchObject(
      { ok: false },
    );
  });
  it('tag: normalised, required, length-checked', () => {
    expect(parseBulkRequest({ action: 'tag', pairs, tag: ' Checkout ' })).toMatchObject({
      ok: true,
      value: { tag: 'checkout' },
    });
    expect(parseBulkRequest({ action: 'tag', pairs })).toEqual({
      ok: false,
      error: 'tags must be an array of strings',
    });
    expect(parseBulkRequest({ action: 'tag', pairs, tag: '  ' })).toEqual({
      ok: false,
      error: 'tag required',
    });
    expect(parseBulkRequest({ action: 'tag', pairs, tag: 'x'.repeat(41) })).toMatchObject({
      ok: false,
    });
  });
});

describe('withTag', () => {
  it('adds once, respects the cap', () => {
    expect(withTag(['a'], 'b')).toEqual(['a', 'b']);
    expect(withTag(['a'], 'a')).toBeNull();
    expect(
      withTag(
        Array.from({ length: 20 }, (_, i) => `t${i}`),
        'x',
      ),
    ).toBeNull();
  });
});

describe('planApprove', () => {
  it('skips error rows and reports them; empty rows are skipped separately, drafts are approved (BUG-04)', () => {
    const base = { contentStatus: 'active', source: 'Hi {{name}}', maxLength: null };
    const plan = planApprove([
      { ...base, keyId: 'a', lang: 'nl', value: 'Hoi {{name}}' },
      { ...base, keyId: 'b', lang: 'nl', value: 'Hoi' },
      { ...base, keyId: 'c', lang: 'nl', value: '' },
      { ...base, keyId: 'd', lang: 'nl', value: null },
      { ...base, keyId: 'e', lang: 'nl', value: 'Hoi {{name}}', contentStatus: 'draft' },
    ]);
    expect(plan.approve.map((r) => r.keyId)).toEqual(['a', 'e']);
    expect(plan.skippedErrors).toBe(1);
    expect(plan.skippedOther).toBe(2);
  });
});
