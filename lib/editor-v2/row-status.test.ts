import { afterEach, describe, expect, it, vi } from 'vitest';
import { graphemeLength, lengthState, rowFlags, rowStatus } from './row-status';

describe('rowStatus', () => {
  it('derives untranslated / draft / needs review / reviewed', () => {
    expect(rowStatus(undefined, undefined, false)).toBe('untranslated');
    expect(rowStatus('  ', undefined, true)).toBe('untranslated');
    expect(rowStatus('x', { contentStatus: 'draft' }, false)).toBe('draft');
    expect(rowStatus('x', {}, true)).toBe('reviewed');
    expect(rowStatus('x', { reviewStatus: 'approved' }, false)).toBe('reviewed');
    expect(rowStatus('x', { reviewStatus: 'pending' }, false)).toBe('needs_review');
    expect(rowStatus('x', undefined, false)).toBe('needs_review');
    expect(rowStatus('x', { reviewStatus: 'approved', stale: true }, false)).toBe('needs_review');
  });
});

describe('graphemeLength', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('counts user-perceived characters', () => {
    expect(graphemeLength('héllo')).toBe(5);
    expect(graphemeLength('👍🏽ok')).toBe(3);
    expect(graphemeLength('')).toBe(0);
  });

  it('falls back to code points without Intl.Segmenter', () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
    expect(graphemeLength('a😀')).toBe(2);
  });
});

describe('lengthState', () => {
  it('neutral, warning from 90%, danger above', () => {
    expect(lengthState(10, null)).toBe('none');
    expect(lengthState(10, 0)).toBe('none');
    expect(lengthState(50, 60)).toBe('ok');
    expect(lengthState(54, 60)).toBe('warn');
    expect(lengthState(60, 60)).toBe('warn');
    expect(lengthState(61, 60)).toBe('over');
  });
});

describe('rowFlags', () => {
  it('placeholder check only when the source has placeholders', () => {
    const ok = rowFlags({
      value: 'Hoi {{name}}',
      source: 'Hi {{name}}',
      meta: {},
      isSource: false,
    });
    expect(ok.placeholdersOk).toBe(true);
    expect(ok.issue).toBe(false);
    const bad = rowFlags({ value: 'Hoi', source: 'Hi {{name}}', meta: {}, isSource: false });
    expect(bad.placeholdersOk).toBe(false);
    expect(bad.issue).toBe(true);
    expect(
      rowFlags({ value: 'Hoi', source: 'Hi', meta: {}, isSource: false }).placeholdersOk,
    ).toBeNull();
    expect(
      rowFlags({ value: '', source: 'Hi {x}', meta: {}, isSource: false }).placeholdersOk,
    ).toBeNull();
    expect(
      rowFlags({ value: 'Hi {x}', source: 'Hi {x}', meta: {}, isSource: true }).placeholdersOk,
    ).toBeNull();
  });

  it('stale only on targets; length against maxLength; empty is not an issue', () => {
    const f = rowFlags({
      value: 'abcdefghij',
      source: undefined,
      meta: { stale: true },
      isSource: false,
      maxLength: 9,
    });
    expect(f).toMatchObject({ length: 10, lengthState: 'over', stale: true });
    expect(rowFlags({ value: 'x', source: 'x', meta: { stale: true }, isSource: true }).stale).toBe(
      false,
    );
    expect(rowFlags({ value: undefined, source: 'x', meta: undefined, isSource: false })).toEqual({
      length: 0,
      lengthState: 'none',
      stale: false,
      issue: false,
      placeholdersOk: null,
    });
    expect(rowFlags({ value: 'Hi {', source: '', meta: {}, isSource: true }).issue).toBe(true);
  });
});

describe('graphemeLength (ED-4)', () => {
  it('counts emoji sequences and combining characters as one', () => {
    expect(graphemeLength('👨‍👩‍👧‍👦')).toBe(1);
    expect(graphemeLength('🇳🇱')).toBe(1);
    expect(graphemeLength('e\u0301')).toBe(1);
    expect(graphemeLength('Ḁ̈x')).toBe(2);
  });
});
