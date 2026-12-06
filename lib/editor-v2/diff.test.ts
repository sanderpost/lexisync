import { describe, expect, it } from 'vitest';
import { hasChanges, wordDiff } from './diff';

describe('word diff (ED-16)', () => {
  it('marks exactly the changed words', () => {
    expect(wordDiff('Save your file now', 'Save all files now')).toEqual([
      { op: 'eq', text: 'Save ' },
      { op: 'del', text: 'your file' },
      { op: 'add', text: 'all files' },
      { op: 'eq', text: ' now' },
    ]);
  });

  it('pure additions and removals', () => {
    expect(wordDiff('', 'Hello')).toEqual([{ op: 'add', text: 'Hello' }]);
    expect(wordDiff('Hello', '')).toEqual([{ op: 'del', text: 'Hello' }]);
    expect(wordDiff('a b', 'a b c')).toEqual([
      { op: 'eq', text: 'a b ' },
      { op: 'add', text: 'c' },
    ]);
    expect(wordDiff('a b ', 'a b c')).toEqual([
      { op: 'eq', text: 'a b ' },
      { op: 'add', text: 'c' },
    ]);
    expect(wordDiff('Old text ', 'New text ')).toEqual([
      { op: 'del', text: 'Old' },
      { op: 'add', text: 'New' },
      { op: 'eq', text: ' text ' },
    ]);
    expect(wordDiff('one two ', 'three four ')).toEqual([
      { op: 'del', text: 'one two' },
      { op: 'add', text: 'three four' },
      { op: 'eq', text: ' ' },
    ]);
    expect(wordDiff('x a', 'a')).toEqual([
      { op: 'del', text: 'x ' },
      { op: 'eq', text: 'a' },
    ]);
  });

  it('unchanged text has no changes', () => {
    const d = wordDiff('Same  text', 'Same  text');
    expect(d).toEqual([{ op: 'eq', text: 'Same  text' }]);
    expect(hasChanges(d)).toBe(false);
    expect(hasChanges(wordDiff('a', 'b'))).toBe(true);
    expect(wordDiff('', '')).toEqual([]);
  });
});
