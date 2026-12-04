import { describe, expect, it } from 'vitest';
import { isPublishable } from './publish';

describe('isPublishable (ED-P1)', () => {
  it('skips drafts only', () => {
    expect(isPublishable({ contentStatus: 'draft' })).toBe(false);
    expect(isPublishable({ contentStatus: 'active' })).toBe(true);
    expect(isPublishable({ contentStatus: null })).toBe(true);
    expect(isPublishable({})).toBe(true);
  });
});
