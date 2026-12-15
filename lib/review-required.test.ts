import { describe, expect, it } from 'vitest';
import { reviewStatusOnWrite } from './review-required';

describe('reviewStatusOnWrite (P2-05)', () => {
  it('keeps an approved human edit when review is not required', () => {
    expect(
      reviewStatusOnWrite({
        reviewRequired: false,
        origin: 'human',
        existingStatus: 'approved',
        changed: true,
      }),
    ).toBe('approved');
  });

  it('stores a new or changed value as unreviewed when review is required', () => {
    expect(
      reviewStatusOnWrite({
        reviewRequired: true,
        origin: 'human',
        existingStatus: 'approved',
        changed: true,
      }),
    ).toBe('unreviewed');
    expect(
      reviewStatusOnWrite({
        reviewRequired: true,
        origin: 'human',
        existingStatus: null,
        changed: true,
      }),
    ).toBe('unreviewed');
  });

  it('does not clear a review when the value did not change', () => {
    expect(
      reviewStatusOnWrite({
        reviewRequired: true,
        origin: 'human',
        existingStatus: 'approved',
        changed: false,
      }),
    ).toBe('approved');
  });

  it('keeps an AI write unreviewed, with or without the setting', () => {
    for (const reviewRequired of [true, false]) {
      expect(
        reviewStatusOnWrite({
          reviewRequired,
          origin: 'ai',
          existingStatus: 'approved',
          changed: true,
        }),
      ).toBe('unreviewed');
    }
  });

  it('a first human write with review off is unreviewed, as before', () => {
    expect(
      reviewStatusOnWrite({
        reviewRequired: false,
        origin: 'human',
        existingStatus: null,
        changed: true,
      }),
    ).toBe('unreviewed');
  });
});
