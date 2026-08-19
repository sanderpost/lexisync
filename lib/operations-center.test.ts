import { describe, it, expect } from 'vitest';
import { groupRunsByUser, type RunWithUser } from './operations-center';

describe('groupRunsByUser', () => {
  it('returns an empty array for an empty input', () => {
    expect(groupRunsByUser([])).toEqual([]);
  });

  it('produces one bucket per user with counts and totals', () => {
    const runs: RunWithUser[] = [
      { userId: 'u1', keysTranslated: 10 },
      { userId: 'u1', keysTranslated: 5 },
      { userId: 'u2', keysTranslated: 3 },
    ];
    const out = groupRunsByUser(runs);
    expect(out).toHaveLength(2);
    // u1 has more runs → sorts first.
    expect(out[0]).toEqual({ userId: 'u1', runCount: 2, keysTranslated: 15 });
    expect(out[1]).toEqual({ userId: 'u2', runCount: 1, keysTranslated: 3 });
  });

  it('collapses null userIds into a single anonymous bucket', () => {
    const runs: RunWithUser[] = [
      { userId: null, keysTranslated: 4 },
      { userId: null, keysTranslated: 1 },
      { userId: null, keysTranslated: 0 },
    ];
    const out = groupRunsByUser(runs);
    expect(out).toEqual([{ userId: null, runCount: 3, keysTranslated: 5 }]);
  });

  it('sorts by runCount desc and breaks ties with userId asc (null last)', () => {
    const runs: RunWithUser[] = [
      { userId: 'bob', keysTranslated: 1 },
      { userId: 'alice', keysTranslated: 1 },
      { userId: 'cara', keysTranslated: 1 },
      { userId: 'bob', keysTranslated: 1 },
      { userId: null, keysTranslated: 1 },
      { userId: null, keysTranslated: 1 },
    ];
    const out = groupRunsByUser(runs);
    // bob (2) first, then alice & cara (1 each, asc by id), then null (2) last.
    expect(out.map((b) => b.userId)).toEqual(['bob', 'alice', 'cara', null]);
    expect(out.map((b) => b.runCount)).toEqual([2, 1, 1, 2]);
  });

  it('treats missing and null keysTranslated as zero', () => {
    const runs: RunWithUser[] = [
      { userId: 'u1' }, // missing
      { userId: 'u1', keysTranslated: null }, // explicit null
      { userId: 'u1', keysTranslated: 7 },
    ];
    const [bucket] = groupRunsByUser(runs);
    expect(bucket).toEqual({ userId: 'u1', runCount: 3, keysTranslated: 7 });
  });

  it('clamps negative keysTranslated to zero without throwing', () => {
    const runs: RunWithUser[] = [
      { userId: 'u1', keysTranslated: 5 },
      { userId: 'u1', keysTranslated: -2 }, // ignored
      { userId: 'u1', keysTranslated: -10 }, // ignored
      { userId: 'u2', keysTranslated: -1 }, // ignored
    ];
    const out = groupRunsByUser(runs);
    const u1 = out.find((b) => b.userId === 'u1')!;
    const u2 = out.find((b) => b.userId === 'u2')!;
    expect(u1.keysTranslated).toBe(5);
    expect(u2.keysTranslated).toBe(0);
    // u1 still has the higher runCount so it sorts first.
    expect(out[0].userId).toBe('u1');
  });

  it('does not mutate the input array', () => {
    const runs: RunWithUser[] = [
      { userId: 'u1', keysTranslated: 1 },
      { userId: 'u2', keysTranslated: 2 },
      { userId: 'u1', keysTranslated: 3 },
    ];
    const snapshot = JSON.parse(JSON.stringify(runs));
    groupRunsByUser(runs);
    expect(runs).toEqual(snapshot);
  });

  it('accepts readonly input and returns a fresh array each call', () => {
    const runs: readonly RunWithUser[] = Object.freeze([
      { userId: 'u1', keysTranslated: 1 },
      { userId: 'u2', keysTranslated: 2 },
    ]);
    const a = groupRunsByUser(runs);
    const b = groupRunsByUser(runs);
    expect(a).not.toBe(b); // new array
    expect(a).toEqual(b); // equal contents
  });

  it('breaks runCount ties by userId ascending (covers both string-compare directions)', () => {
    // All three users have the same runCount, so the comparator falls
    // through to the userId branch. The sort invokes the comparator both
    // ways, exercising both `-1` and `1` returns.
    const runs: RunWithUser[] = [
      { userId: 'charlie' },
      { userId: 'alpha' },
      { userId: 'bravo' },
      { userId: 'alpha' },
      { userId: 'bravo' },
      { userId: 'charlie' },
    ];
    const out = groupRunsByUser(runs);
    expect(out.map((b) => b.userId)).toEqual(['alpha', 'bravo', 'charlie']);
    expect(out.map((b) => b.runCount)).toEqual([2, 2, 2]);
  });

  it('handles a mixed batch with anonymous and authenticated users', () => {
    const runs: RunWithUser[] = [
      { userId: 'u1', keysTranslated: 4 },
      { userId: null, keysTranslated: 2 },
      { userId: 'u1', keysTranslated: 6 },
      { userId: 'u2', keysTranslated: 1 },
      { userId: null }, // counts as run, 0 keys
      { userId: 'u1' }, // counts as run, 0 keys
    ];
    const out = groupRunsByUser(runs);
    // Anonymous bucket always sorts last, regardless of runCount.
    expect(out).toEqual([
      { userId: 'u1', runCount: 3, keysTranslated: 10 },
      { userId: 'u2', runCount: 1, keysTranslated: 1 },
      { userId: null, runCount: 2, keysTranslated: 2 },
    ]);
  });
});
