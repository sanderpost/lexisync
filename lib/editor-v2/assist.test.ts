import { describe, expect, it } from 'vitest';
import { assistProvenance, numberSuggestions, parseAssistPick, tmScore, wordDiff } from './assist';

describe('wordDiff', () => {
  it('marks words only in the match (del) and only in this key (ins)', () => {
    expect(wordDiff('Save the file', 'Save this file now')).toEqual([
      { op: 'eq', text: 'Save ' },
      { op: 'del', text: 'the' },
      { op: 'ins', text: 'this' },
      { op: 'eq', text: ' file' },
      { op: 'ins', text: ' now' },
    ]);
    expect(wordDiff('a b', 'a b')).toEqual([{ op: 'eq', text: 'a b' }]);
    expect(wordDiff('x y z', 'x')).toEqual([
      { op: 'eq', text: 'x' },
      { op: 'del', text: ' y z' },
    ]);
    expect(wordDiff('', '')).toEqual([]);
  });
  it('falls back to replace-all for very long texts', () => {
    const long = Array.from({ length: 500 }, (_, i) => `w${i}`).join(' ');
    expect(wordDiff(long, `${long} x`)).toEqual([
      { op: 'del', text: long },
      { op: 'ins', text: `${long} x` },
    ]);
    expect(wordDiff(long + ' ' + long, '')).toEqual([{ op: 'del', text: long + ' ' + long }]);
  });
});

describe('numberSuggestions', () => {
  const s = (kind: any, text: string, score: number) => ({
    kind,
    text,
    score,
    label: kind,
    pick: { kind: 'glossary', termId: text } as any,
  });
  it('orders by kind then score, drops repeated texts and numbers nine', () => {
    const out = numberSuggestions([
      s('glossary', 'Opslaan', 0),
      s('duplicate', 'Bewaren', 0),
      s('tm', 'Opslaan', 82),
      s('tm', 'Bewaren', 100),
      s('ai', 'Opslaan', 0),
      ...Array.from({ length: 8 }, (_, i) => s('tm', `t${i}`, 70 - i)),
    ]);
    expect(out.map((x) => [x.n, x.kind, x.text])).toEqual([
      [1, 'tm', 'Bewaren'],
      [2, 'tm', 'Opslaan'],
      ...Array.from({ length: 7 }, (_, i) => [i + 3, 'tm', `t${i}`]),
      [null, 'tm', 't7'],
      [null, 'glossary', 'Opslaan'],
    ]);
  });
  it('keeps the same text from two providers and still drops an unlabelled duplicate', () => {
    const out = numberSuggestions([
      {
        kind: 'ai',
        text: 'Hallo',
        score: 0,
        pick: { kind: 'ai', model: 'd', provider: 'deepl' },
      },
      {
        kind: 'ai',
        text: 'Hallo',
        score: 0,
        pick: { kind: 'ai', model: 'g', provider: 'google' },
      },
      { kind: 'ai', text: 'Hallo', score: 0, pick: { kind: 'ai', model: 'm' } },
      {
        kind: 'tm',
        text: 'Hallo',
        score: 100,
        pick: { kind: 'tm', entryId: 'e', match: 'exact', score: 100 },
      },
    ]);
    expect(out.map((s) => [s.kind, s.pick.kind === 'ai' ? s.pick.provider : 'tm'])).toEqual([
      ['tm', 'tm'],
      ['ai', 'deepl'],
      ['ai', 'google'],
    ]);
  });
});

describe('tmScore / provenance / parse', () => {
  it('scores', () => {
    expect(tmScore('exact')).toBe(100);
    expect(tmScore('normalized')).toBe(99);
    expect(tmScore('fuzzy', 0.823)).toBe(82);
    expect(tmScore('fuzzy', 1)).toBe(98);
    expect(tmScore('fuzzy', -1)).toBe(0);
  });
  it('provenance per kind; edited text is human', () => {
    const tm = { kind: 'tm' as const, entryId: 'e1', match: 'fuzzy' as const, score: 82 };
    expect(assistProvenance(tm, false)).toEqual({
      origin: 'memory',
      provenance: {
        assist: 'tm',
        edited: false,
        provider: 'tm',
        memoryEntryId: 'e1',
        memoryMatch: 'fuzzy',
        score: 82,
      },
    });
    expect(assistProvenance(tm, true).origin).toBe('human');
    expect(
      assistProvenance({ kind: 'ai', model: 'm', provider: 'deepl' }, false).provenance.provider,
    ).toBe('deepl');
    expect(assistProvenance({ kind: 'ai', model: 'm' }, false)).toEqual({
      origin: 'ai',
      provenance: { assist: 'ai', edited: false, provider: 'ai-gateway', model: 'm' },
    });
    expect(assistProvenance({ kind: 'ai' }, true).origin).toBe('human');
    expect(assistProvenance({ kind: 'ai', model: null }, false).provenance.model).toBeUndefined();
    expect(assistProvenance({ kind: 'duplicate', keyId: 'k2' }, false)).toEqual({
      origin: 'human',
      provenance: { assist: 'duplicate', edited: false, propagatedFrom: 'k2' },
    });
    expect(assistProvenance({ kind: 'glossary', termId: 'g1' }, true).provenance).toEqual({
      assist: 'glossary',
      edited: true,
      glossaryTermId: 'g1',
    });
  });
  it('parses posted picks strictly', () => {
    expect(parseAssistPick({ kind: 'tm', entryId: 'e', match: 'exact', score: 100 })).toEqual({
      kind: 'tm',
      entryId: 'e',
      match: 'exact',
      score: 100,
    });
    expect(parseAssistPick({ kind: 'tm', entryId: '', match: 'exact', score: 1 })).toBeNull();
    expect(parseAssistPick({ kind: 'tm', entryId: 'e', match: 'x', score: 1 })).toBeNull();
    expect(parseAssistPick({ kind: 'tm', entryId: 'e', match: 'fuzzy', score: 101 })).toBeNull();
    expect(parseAssistPick({ kind: 'tm', entryId: 'e', match: 'fuzzy', score: '1' })).toBeNull();
    expect(parseAssistPick({ kind: 'ai', model: 'gpt' })).toEqual({ kind: 'ai', model: 'gpt' });
    expect(parseAssistPick({ kind: 'ai' })).toEqual({ kind: 'ai', model: null });
    expect(parseAssistPick({ kind: 'ai', provider: 'deepl' })).toEqual({
      kind: 'ai',
      model: null,
      provider: 'deepl',
    });
    expect(parseAssistPick({ kind: 'ai', provider: 'google', model: 'g' })).toEqual({
      kind: 'ai',
      model: 'g',
      provider: 'google',
    });
    expect(parseAssistPick({ kind: 'ai', provider: 'ai-gateway' })).toEqual({
      kind: 'ai',
      model: null,
      provider: 'ai-gateway',
    });
    expect(parseAssistPick({ kind: 'ai', provider: 'other' })).toEqual({ kind: 'ai', model: null });
    expect(parseAssistPick({ kind: 'duplicate', keyId: 'k' })).toEqual({
      kind: 'duplicate',
      keyId: 'k',
    });
    expect(parseAssistPick({ kind: 'duplicate' })).toBeNull();
    expect(parseAssistPick({ kind: 'glossary', termId: 'g' })).toEqual({
      kind: 'glossary',
      termId: 'g',
    });
    expect(parseAssistPick({ kind: 'glossary' })).toBeNull();
    expect(parseAssistPick({ kind: 'other' })).toBeNull();
    expect(parseAssistPick(null)).toBeNull();
    expect(parseAssistPick('x')).toBeNull();
  });
});
