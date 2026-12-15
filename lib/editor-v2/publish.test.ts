import { describe, expect, it } from 'vitest';
import { approvedPublishValue, isPublishable } from './publish';

describe('isPublishable (ED-P1)', () => {
  it('skips drafts only', () => {
    expect(isPublishable({ contentStatus: 'draft' })).toBe(false);
    expect(isPublishable({ contentStatus: 'active' })).toBe(true);
    expect(isPublishable({ contentStatus: null })).toBe(true);
    expect(isPublishable({})).toBe(true);
  });
});

describe('approvedPublishValue (P2-05)', () => {
  const values = new Map([
    ['rev-old', 'Goedgekeurd'],
    ['rev-new', 'Nog niet'],
  ]);

  it('uses the approved revision, not the current text', () => {
    expect(approvedPublishValue('rev-old', values)).toEqual({
      value: 'Goedgekeurd',
      revisionId: 'rev-old',
    });
  });

  it('leaves out a translation that was never approved', () => {
    expect(approvedPublishValue(null, values)).toBeNull();
    expect(approvedPublishValue(undefined, values)).toBeNull();
  });

  it('leaves out a translation whose approved revision is missing', () => {
    expect(approvedPublishValue('rev-gone', values)).toBeNull();
  });

  it('publishes an approved empty string', () => {
    expect(approvedPublishValue('rev-empty', new Map([['rev-empty', '']]))).toEqual({
      value: '',
      revisionId: 'rev-empty',
    });
  });
});
